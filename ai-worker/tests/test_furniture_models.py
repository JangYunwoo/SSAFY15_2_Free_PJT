import hashlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from seoulisland_worker.furniture_models import prepare_models


class ModelDownloadTests(unittest.TestCase):
    def test_only_required_files_are_downloaded_and_verified_cache_is_reused(self):
        config, weights = b"model: test\n", b"test safetensors bytes"
        sha = hashlib.sha256(weights).hexdigest()
        calls = []
        def fetch(url, timeout):
            calls.append(url)
            if "/api/models/" in url:
                data = json.dumps([
                    {"path": "folder/config.yaml", "size": len(config)},
                    {"path": "folder/model.fp16.safetensors", "size": len(weights), "lfs": {"oid": sha}},
                ]).encode()
            else:
                data = config if url.endswith("config.yaml") else weights
            return io.BytesIO(data)
        with tempfile.TemporaryDirectory() as root, patch("seoulisland_worker.furniture_models.urlopen", fetch):
            prepare_models(root)
            self.assertEqual(len(list(Path(root).rglob("*.safetensors"))), 2)
            self.assertFalse(any("ckpt" in url for url in calls))
            calls.clear()
            prepare_models(root)
            self.assertEqual(len(calls), 2)  # manifests only, no duplicate weights

    def test_checksum_failure_never_publishes_a_model(self):
        data = b"wrong weights"
        def fetch(url, timeout):
            if "/api/models/" in url:
                return io.BytesIO(json.dumps([
                    {"path": "config.yaml", "size": 1},
                    {"path": "model.fp16.safetensors", "size": len(data), "lfs": {"oid": "a" * 64}},
                ]).encode())
            return io.BytesIO(b"x" if url.endswith("config.yaml") else data)
        with tempfile.TemporaryDirectory() as root, patch("seoulisland_worker.furniture_models.urlopen", fetch):
            with self.assertRaisesRegex(RuntimeError, "검증"):
                prepare_models(root)
            self.assertEqual(list(Path(root).rglob("*.safetensors")), [])


if __name__ == "__main__":
    unittest.main()
