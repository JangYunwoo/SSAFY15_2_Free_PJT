"""NPC 릴레이: GPU 없는 게임 서버(EC2)의 NPC 질문을 이 PC 의 Ollama 로 답해 준다.

    python npc-relay/relay.py                      (프로젝트 루트 .env 를 읽음)

게임 서버가 NPC_MODE=relay 로 떠 있으면, 이 스크립트가 /internal/v1/npc-llm/claim 으로 질문을 길게 기다렸다가
가져가서 로컬 Ollama(/api/chat)로 답하고 돌려준다. 3D 차량 worker 와 같은 자격 증명(WORKER_CREDENTIALS)을 쓰고,
이 PC 의 Ollama 는 인터넷에 열지 않는다. 표준 라이브러리만 쓴다 (따로 설치할 것 없음).

설정 (환경 변수가 .env 보다 우선):
  NPC_RELAY_SERVER     게임 서버 주소 (예: https://seoulisland.example.com) — 필수
  WORKER_CREDENTIALS   id:secret (여러 개면 첫 번째) — 필수
  NPC_RELAY_OLLAMA     로컬 Ollama 주소 (기본 http://127.0.0.1:11434)
"""
from __future__ import annotations

import json
import logging
import os
import pathlib
import time
import urllib.error
import urllib.request

log = logging.getLogger("npc-relay")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

ROOT = pathlib.Path(__file__).resolve().parent.parent
CLAIM_TIMEOUT = 35     # 서버는 20초 기다렸다 204 를 준다
ANSWER_TIMEOUT = 120   # 모델을 처음 GPU 에 올릴 때는 오래 걸림
RETRY_SECONDS = 5


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    path = ROOT / ".env"
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    env.update({k: v for k, v in os.environ.items() if k in ("NPC_RELAY_SERVER", "WORKER_CREDENTIALS", "NPC_RELAY_OLLAMA")})
    return env


def post(url: str, body: dict | None, headers: dict[str, str], timeout: float) -> tuple[int, dict | None]:
    data = json.dumps(body or {}).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST", headers={"Content-Type": "application/json", **headers})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            raw = res.read()
            return res.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        return e.code, None


def answer(ollama: str, job: dict) -> str:
    """서버가 준 그대로 Ollama /api/chat 을 부른다 (생각 모드 끔 · JSON 모양 강제)"""
    body = {"model": job["model"], "stream": False, "think": False, "keep_alive": job.get("keepAlive", "24h"),
            "format": job["format"], "options": job["options"], "messages": job["messages"]}
    status, res = post(f"{ollama}/api/chat", body, {}, ANSWER_TIMEOUT)
    if status != 200 or not res:
        raise RuntimeError(f"Ollama 응답 코드 {status}")
    return res["message"]["content"]


def main() -> None:
    env = load_env()
    server = env.get("NPC_RELAY_SERVER", "").rstrip("/")
    creds = env.get("WORKER_CREDENTIALS", "").split(",")[0]
    ollama = env.get("NPC_RELAY_OLLAMA", "http://127.0.0.1:11434").rstrip("/")
    if not server or ":" not in creds:
        raise SystemExit("NPC_RELAY_SERVER 와 WORKER_CREDENTIALS(id:secret) 를 .env 나 환경 변수에 넣어 주세요")
    worker_id, secret = creds.split(":", 1)
    auth = {"X-Worker-Id": worker_id, "X-Worker-Secret": secret}
    base = f"{server}/internal/v1/npc-llm"
    log.info("NPC 릴레이 시작: 서버=%s worker=%s*** ollama=%s", server, worker_id[:3], ollama)

    while True:
        try:
            status, job = post(f"{base}/claim", None, auth, CLAIM_TIMEOUT)
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            log.warning("게임 서버에 연결 못 함 (%s), %d초 뒤 다시", type(e).__name__, RETRY_SECONDS)
            time.sleep(RETRY_SECONDS)
            continue
        if status == 204:
            continue
        if status == 401:
            raise SystemExit("worker 자격 증명이 틀렸어요 (WORKER_CREDENTIALS)")
        if status == 404:
            log.warning("서버가 relay 모드가 아니에요 (NPC_MODE=relay 필요), %d초 뒤 다시", RETRY_SECONDS * 6)
            time.sleep(RETRY_SECONDS * 6)
            continue
        if status != 200 or not job:
            log.warning("claim 응답 코드 %s, %d초 뒤 다시", status, RETRY_SECONDS)
            time.sleep(RETRY_SECONDS)
            continue
        started = time.time()
        try:
            content = answer(ollama, job)
            post(f"{base}/{job['jobId']}/complete", {"content": content}, auth, 15)
            log.info("NPC 대답 보냄 (%.1fs)", time.time() - started)  # 대사 내용은 남기지 않음
        except Exception as e:  # noqa: BLE001 — 실패를 알려야 서버가 바로 고정 대사로 대답한다
            log.warning("NPC 대답 실패: %s", e)
            try:
                post(f"{base}/{job['jobId']}/fail", {"error": type(e).__name__}, auth, 15)
            except Exception:  # noqa: BLE001
                pass


if __name__ == "__main__":
    main()
