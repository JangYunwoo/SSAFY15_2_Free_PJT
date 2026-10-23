"""GPU sharing with the NPC relay: the busy marker and the Ollama unload."""

from __future__ import annotations

import json
import os
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

import conftest  # noqa: F401  (puts the worker package on sys.path)

from seoulisland_worker import gpu_share


class FakeOllama:
    """Answers /api/ps with the given models and records every /api/generate body"""

    def __init__(self, models):
        self.unloaded = []
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                body = json.dumps({"models": [{"name": m} for m in models]}).encode()
                self.send_response(200)
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self):
                outer.unloaded.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b"{}")

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


class MarkerTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.marker = Path(self.dir.name) / "seoulisland-gpu-busy"
        # no Ollama on this port: unload is a no-op
        self.env = mock.patch.dict(os.environ, {"NPC_RELAY_OLLAMA": "http://127.0.0.1:9", "GPU_SHARE": "true"})
        self.env.start()

    def tearDown(self):
        self.env.stop()
        self.dir.cleanup()

    def test_marker_exists_only_while_generating(self):
        with gpu_share.busy(self.marker):
            self.assertTrue(self.marker.exists())
            self.assertEqual(json.loads(self.marker.read_text())["pid"], os.getpid())
        self.assertFalse(self.marker.exists())

    def test_marker_is_removed_when_generation_fails(self):
        with self.assertRaises(RuntimeError):
            with gpu_share.busy(self.marker):
                raise RuntimeError("OOM")
        self.assertFalse(self.marker.exists())

    def test_disabled_leaves_no_marker(self):
        with mock.patch.dict(os.environ, {"GPU_SHARE": "false"}):
            with gpu_share.busy(self.marker):
                self.assertFalse(self.marker.exists())

    def test_unwritable_marker_does_not_fail_the_job(self):
        missing = Path(self.dir.name) / "no-such-dir" / "marker"
        with gpu_share.busy(missing):
            pass


class UnloadTests(unittest.TestCase):
    def test_every_loaded_model_is_dropped(self):
        ollama = FakeOllama(["qwen3:8b", "qwen3:4b"])
        try:
            self.assertEqual(gpu_share.unload_ollama(ollama.url), ["qwen3:8b", "qwen3:4b"])
            self.assertEqual(ollama.unloaded, [{"model": "qwen3:8b", "keep_alive": 0},
                                               {"model": "qwen3:4b", "keep_alive": 0}])
        finally:
            ollama.close()

    def test_no_ollama_is_fine(self):
        self.assertEqual(gpu_share.unload_ollama("http://127.0.0.1:9"), [])


if __name__ == "__main__":
    unittest.main()
