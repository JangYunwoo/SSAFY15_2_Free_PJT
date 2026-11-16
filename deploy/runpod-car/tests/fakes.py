"""start-all / stop-all 시험용 가짜 프로세스 (GPU · 운영 서버 없이).

  fakes.py ollama serve            가짜 Ollama (127.0.0.1:$FAKE_OLLAMA_PORT)
  fakes.py backend                 가짜 게임 서버 (seat-readiness 204, claim 204)
  fakes.py worker -m seoulisland_worker   가짜 차 worker (SIGTERM → 진행 중 작업 끝내고 종료)
"""
from __future__ import annotations

import json
import os
import signal
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def serve(port: int, handler: type[BaseHTTPRequestHandler]) -> None:
    ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()


def ollama() -> None:
    loaded = {"value": False}
    model = os.environ.get("SEAT_MODEL", "qwen3:8b")

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):  # noqa: ANN002
            pass

        def reply(self, body: dict) -> None:
            raw = json.dumps(body).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):  # noqa: N802
            if self.path == "/api/version":
                self.reply({"version": "fake"})
            elif self.path == "/api/tags":
                self.reply({"models": [{"name": model, "model": model}]})
            elif self.path == "/api/ps":
                self.reply({"models": [{"name": model, "model": model}] if loaded["value"] else []})
            else:
                self.send_error(404)

        def do_POST(self):  # noqa: N802
            self.rfile.read(int(self.headers.get("Content-Length") or 0))
            loaded["value"] = True
            if self.path == "/api/chat":
                self.reply({"message": {"role": "assistant", "content": "{}"}})
            else:
                self.reply({"done": True})

    serve(int(os.environ["FAKE_OLLAMA_PORT"]), Handler)


def backend() -> None:
    log = Path(os.environ["FAKE_BACKEND_LOG"])

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):  # noqa: ANN002
            pass

        def do_POST(self):  # noqa: N802
            body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
            ok = self.headers.get("X-Worker-Id") == os.environ["FAKE_WORKER_ID"] and \
                self.headers.get("X-Worker-Secret") == os.environ["FAKE_WORKER_SECRET"]
            with log.open("a", encoding="utf-8") as stream:
                stream.write(f"{self.path} auth={'ok' if ok else 'bad'} relay={self.headers.get('X-Relay-Id')} {body.decode()}\n")
            if not ok:
                self.send_response(401)
            elif self.path.endswith("/claim"):
                time.sleep(1)
                self.send_response(204)
            else:
                self.send_response(204)
            self.end_headers()

    serve(int(os.environ["FAKE_BACKEND_PORT"]), Handler)


def worker() -> None:
    mode = os.environ.get("FAKE_WORKER_MODE", "ok")
    if mode == "crash":
        print("worker load failed: fake", flush=True)
        sys.exit(1)
    stopping = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stopping.set())
    time.sleep(1)
    print("worker initialized: id=fake provider=fake protocol=3 readyModes=['GAME_DESIGN']", flush=True)
    stopping.wait()
    print("stop requested; finishing current job", flush=True)
    release = os.environ.get("FAKE_JOB_RELEASE")  # 이 파일이 생길 때까지 '작업 중'
    while release and not Path(release).exists():
        time.sleep(0.5)
    print("worker stopped", flush=True)


if __name__ == "__main__":
    {"ollama": ollama, "backend": backend, "worker": worker}[sys.argv[1]]()
