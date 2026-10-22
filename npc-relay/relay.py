"""NPC 릴레이: GPU 없는 게임 서버(EC2)의 NPC 대화 · 듣기 · 말하기를 이 PC 가 대신 해 준다.

    python npc-relay/relay.py                      (프로젝트 루트 .env 를 읽음)

게임 서버가 NPC_MODE=relay 로 떠 있으면, 이 스크립트가 /api/internal/v1/npc-llm/claim 으로 작업을 길게 기다렸다가 가져가
  chat → 로컬 Ollama(/api/chat) · stt → 로컬 npc-voice(/stt, 녹음 → 글) · tts → 로컬 npc-voice(/tts, 대사 → 목소리)
로 처리하고 돌려준다. 3D 차량 worker 와 같은 자격 증명(WORKER_CREDENTIALS)을 쓰고, 이 PC 의 Ollama · npc-voice 는
인터넷에 열지 않는다. 작업 줄을 여러 개(기본 3) 동시에 받아 목소리를 만드는 동안에도 대답이 밀리지 않게 한다.
표준 라이브러리만 쓴다 (따로 설치할 것 없음).

설정 (환경 변수가 .env 보다 우선):
  NPC_RELAY_SERVER     게임 서버 주소 (예: https://seoulisland.example.com) — 필수
  WORKER_CREDENTIALS   id:secret (여러 개면 첫 번째) — 필수
  NPC_RELAY_OLLAMA     로컬 Ollama 주소 (기본 http://127.0.0.1:11434)
  NPC_RELAY_VOICE      로컬 npc-voice 주소 (기본 http://127.0.0.1:8790)
  NPC_RELAY_WORKERS    동시에 받을 작업 수 (기본 3)
"""
from __future__ import annotations

import base64
import json
import logging
import os
import pathlib
import threading
import time
import urllib.error
import urllib.request

log = logging.getLogger("npc-relay")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

ROOT = pathlib.Path(__file__).resolve().parent.parent
CLAIM_TIMEOUT = 35     # 서버는 20초 기다렸다 204 를 준다
ANSWER_TIMEOUT = 120   # 모델을 처음 GPU 에 올릴 때는 오래 걸림
VOICE_TIMEOUT = 60
RETRY_SECONDS = 5
KEYS = ("NPC_RELAY_SERVER", "WORKER_CREDENTIALS", "NPC_RELAY_OLLAMA", "NPC_RELAY_VOICE", "NPC_RELAY_WORKERS")


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    path = ROOT / ".env"
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    env.update({k: v for k, v in os.environ.items() if k in KEYS})
    return env


def request(url: str, data: bytes, headers: dict[str, str], timeout: float) -> tuple[int, bytes]:
    req = urllib.request.Request(url, data=data, method="POST", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.status, res.read()
    except urllib.error.HTTPError as e:
        return e.code, b""


def post(url: str, body: dict | None, headers: dict[str, str], timeout: float) -> tuple[int, dict | None]:
    status, raw = request(url, json.dumps(body or {}).encode("utf-8"), {"Content-Type": "application/json", **headers}, timeout)
    return status, json.loads(raw) if raw else None


class Relay:
    def __init__(self, env: dict[str, str]):
        self.server = env.get("NPC_RELAY_SERVER", "").rstrip("/")
        creds = env.get("WORKER_CREDENTIALS", "").split(",")[0]
        if not self.server or ":" not in creds:
            raise SystemExit("NPC_RELAY_SERVER 와 WORKER_CREDENTIALS(id:secret) 를 .env 나 환경 변수에 넣어 주세요")
        worker_id, secret = creds.split(":", 1)
        self.auth = {"X-Worker-Id": worker_id, "X-Worker-Secret": secret}
        # 운영 nginx 는 /api/ 만 백엔드로 넘기므로 /api 쪽으로 붙는다 (/internal/v1/npc-llm 도 같은 API)
        self.base = f"{self.server}/api/internal/v1/npc-llm"
        self.ollama = env.get("NPC_RELAY_OLLAMA", "http://127.0.0.1:11434").rstrip("/")
        self.voice = env.get("NPC_RELAY_VOICE", "http://127.0.0.1:8790").rstrip("/")
        self.workers = max(1, int(env.get("NPC_RELAY_WORKERS", "3")))
        log.info("NPC 릴레이 시작: 서버=%s worker=%s*** ollama=%s voice=%s 동시=%d",
                 self.server, worker_id[:3], self.ollama, self.voice, self.workers)

    # ---------- 작업 ----------
    def chat(self, job: dict) -> dict:
        """서버가 준 그대로 Ollama /api/chat 을 부른다 (생각 모드 끔 · JSON 모양 강제)"""
        body = {"model": job["model"], "stream": False, "think": False, "keep_alive": job.get("keepAlive", "24h"),
                "format": job["format"], "options": job["options"], "messages": job["messages"]}
        status, res = post(f"{self.ollama}/api/chat", body, {}, ANSWER_TIMEOUT)
        if status != 200 or not res:
            raise RuntimeError(f"Ollama 응답 코드 {status}")
        return {"content": res["message"]["content"]}

    def stt(self, job: dict) -> dict:
        audio = base64.b64decode(job["audio"])
        status, raw = request(f"{self.voice}/stt", audio, {"Content-Type": job.get("contentType", "application/octet-stream")}, VOICE_TIMEOUT)
        if status != 200:
            raise RuntimeError(f"npc-voice /stt 응답 코드 {status}")
        return {"text": json.loads(raw).get("text", "")}

    def tts(self, job: dict) -> dict:
        body = {"text": job["text"], "speed": job.get("speed", 1.2), "pitch": job.get("pitch", 1.0)}
        status, raw = request(f"{self.voice}/tts", json.dumps(body).encode("utf-8"), {"Content-Type": "application/json"}, VOICE_TIMEOUT)
        if status == 503:
            return {"unavailable": True}  # TTS 가 없으면 게임은 브라우저 목소리로 읽는다
        if status != 200:
            raise RuntimeError(f"npc-voice /tts 응답 코드 {status}")
        return {"audio": base64.b64encode(raw).decode("ascii")}

    # ---------- 줄 ----------
    def loop(self, n: int) -> None:
        handlers = {"chat": self.chat, "stt": self.stt, "tts": self.tts}
        while True:
            try:
                status, job = post(f"{self.base}/claim", None, self.auth, CLAIM_TIMEOUT)
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                log.warning("[%d] 게임 서버에 연결 못 함 (%s), %d초 뒤 다시", n, type(e).__name__, RETRY_SECONDS)
                time.sleep(RETRY_SECONDS)
                continue
            if status == 204:
                continue
            if status == 401:
                log.error("worker 자격 증명이 틀렸어요 (WORKER_CREDENTIALS)")
                os._exit(1)
            if status == 404:
                log.warning("[%d] 서버가 relay 모드가 아니에요 (NPC_MODE=relay 필요), %d초 뒤 다시", n, RETRY_SECONDS * 6)
                time.sleep(RETRY_SECONDS * 6)
                continue
            if status != 200 or not job:
                log.warning("[%d] claim 응답 코드 %s, %d초 뒤 다시", n, status, RETRY_SECONDS)
                time.sleep(RETRY_SECONDS)
                continue
            kind = job.get("kind", "chat")  # kind 가 없으면 예전 서버 (대화만)
            started = time.time()
            try:
                result = handlers[kind](job)
                post(f"{self.base}/{job['jobId']}/complete", result, self.auth, 30)
                log.info("[%d] %s 보냄 (%.1fs)", n, kind, time.time() - started)  # 대사 · 녹음 내용은 남기지 않음
            except Exception as e:  # noqa: BLE001 — 실패를 알려야 서버가 바로 고정 대사 · 브라우저 목소리로 대신한다
                log.warning("[%d] %s 실패: %s", n, kind, e)
                try:
                    post(f"{self.base}/{job['jobId']}/fail", {"error": type(e).__name__}, self.auth, 15)
                except Exception:  # noqa: BLE001
                    pass

    def run(self) -> None:
        for n in range(1, self.workers):
            threading.Thread(target=self.loop, args=(n,), daemon=True, name=f"relay-{n}").start()
        self.loop(0)


if __name__ == "__main__":
    Relay(load_env()).run()
