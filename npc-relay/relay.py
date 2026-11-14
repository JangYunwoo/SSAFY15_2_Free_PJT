"""NPC 릴레이: GPU 없는 게임 서버(EC2)의 NPC 대화 · 듣기 · 말하기를 이 PC 가 대신 해 준다.

    python npc-relay/relay.py                      (프로젝트 루트 .env 를 읽음)

게임 서버가 NPC_MODE=relay 로 떠 있으면, 이 스크립트가 /api/internal/v1/npc-llm/claim 으로 작업을 길게 기다렸다가 가져가
  chat → 로컬 Ollama(/api/chat) · stt → 로컬 npc-voice(/stt, 녹음 → 글) · tts → 로컬 npc-voice(/tts, 대사 → 목소리)
로 처리하고 돌려준다. 3D 차량 worker 와 같은 자격 증명(WORKER_CREDENTIALS)을 쓰고, 이 PC 의 Ollama · npc-voice 는
인터넷에 열지 않는다. 표준 라이브러리만 쓴다 (따로 설치할 것 없음).

여러 PC 에서 같이 켜도 된다 (보험 · 나눠 일하기):
  - 말 벡터(embed, bge-m3 · CPU)도 만든다: 서버가 이 말과 비슷한 모범 대답을 고를 때 쓴다.
  - 대답(chat)은 PC 마다 한 번에 하나만 가져간다. GPU 하나는 어차피 차례로 만들므로, 바쁘면 다른 PC 가 받는다.
  - 할 수 있는 일만 가져간다. Ollama 가 꺼져 있으면 chat 을, npc-voice 가 없으면 stt · tts 를 안 가져간다 (30초마다 다시 봄).
  - 느린 PC(노트북)는 NPC_RELAY_BACKUP=true 로 보조로 붙인다 → 다른 PC 가 0.5초 안에 안 가져간 작업만 맡는다.
  - 이 PC 가 실패하면 서버가 그 작업을 다른 PC 에 한 번 더 맡긴다.
  - 같은 PC 에서 3D worker(ai-worker)가 차를 만드는 동안은 대답을 쉰다 (GPU 를 양보). 이미 가져온 대답은 돌려줘서
    다른 PC 가 하게 한다. 표시는 임시 폴더의 seoulisland-gpu-busy 파일 (ai-worker/seoulisland_worker/gpu_share.py).

설정 (환경 변수가 .env 보다 우선):
  NPC_RELAY_SERVER     게임 서버 주소 (예: https://seoulisland.example.com) — 필수
  WORKER_CREDENTIALS   id:secret (여러 개면 첫 번째) — 필수
  NPC_RELAY_OLLAMA     로컬 Ollama 주소 (기본 http://127.0.0.1:11434)
  NPC_RELAY_VOICE      로컬 npc-voice 주소 (기본 http://127.0.0.1:8790)
  NPC_RELAY_CHAT_WORKERS   대답을 동시에 몇 개 받을지 (기본 1)
  NPC_RELAY_VOICE_WORKERS  목소리(stt · tts)를 동시에 몇 개 받을지 (기본 1)
  NPC_RELAY_EMBED_WORKERS  말 벡터(embed)를 동시에 몇 개 받을지 (기본 1, 0 이면 안 받음)
  NPC_RELAY_BACKUP         true 면 보조 PC (다른 PC 가 NPC_RELAY_BACKUP_DELAY_MS 안에 안 가져간 작업만, 기본 500)
  NPC_RELAY_NAME           서버 로그에 보일 이 PC 이름 (기본 컴퓨터 이름)
  NPC_RELAY_SLOTS          이 PC 가 감당하는 동시 대화 수 (부하 테스트로 정함, tools/npc-load-test.py · 기본 4, 데스크탑 RTX 4060 도 4)
  NPC_RELAY_VOICE_SLOTS    서버 목소리를 붙일 동시 대화 수 (CPU 목소리는 2, 넘으면 브라우저 목소리)
  NPC_RELAY_LOCK_PORT      한 PC 에 릴레이 하나만 (이 로컬 포트를 잡는다, 기본 8792). 이미 켜져 있으면 새로 켠 것은 바로 끝난다
  NPC_RELAY_PLAN_ONLY      true 면 AI 시민 판단(plan) 전용 PC: plan 작업만 가져가고 NPC 대화 · 말 벡터 · 목소리는 받지 않는다
                           (서버도 이 PC 를 NPC 대화 PC 로 세지 않음, docs/agents/ai-citizen-local-qwen-connection.md). 아니면 plan 을 안 가져간다
  NPC_RELAY_PLAN_WORKERS   판단 전용일 때 동시에 몇 개 (기본 1)
  NPC_RELAY_MODEL          이 PC 의 Ollama 에서 부를 대화 모델 (같은 계열의 다른 판, 예: 노트북 6GB 는 작은 양자화 판).
                           비어 있으면 서버가 준 이름. 서버가 보낸 모델 계열(modelFamily)과 다르면 무시한다 (docs/ops/npc-quant-2026-10-25.md)

claim 할 때마다 이 PC 상태(GPU · 메모리 · 자리 · 최근 처리 시간 · 메모리 부족)를 같이 보낸다 → 서버가 자리 수를 정하고
버거우면(느림 · 메모리 부족) 이 PC 에 새 대화를 안 준다. 관리자 화면 GET /api/v1/admin/npc/relays 에서 보인다.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import pathlib
import re
import socket
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid

log = logging.getLogger("npc-relay")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

ROOT = pathlib.Path(__file__).resolve().parent.parent
CLAIM_TIMEOUT = 35     # 서버는 20초 기다렸다 204 를 준다
ANSWER_TIMEOUT = 120   # 모델을 처음 GPU 에 올릴 때는 오래 걸림
VOICE_TIMEOUT = 60
RETRY_SECONDS = 5
RETRY_MAX_SECONDS = 60  # 게임 서버가 오래 꺼져 있으면 5 → 10 → 20 → 40 → 60초 간격으로 (복구되면 바로 5초로)
LOCK_PORT = 8792
CHECK_SECONDS = 30     # Ollama · npc-voice 가 살아 있는지 다시 보는 간격
GPU_BUSY = pathlib.Path(tempfile.gettempdir()) / "seoulisland-gpu-busy"  # ai-worker gpu_share.py 와 같은 이름
GPU_BUSY_STALE = 60    # ai-worker 는 10초마다 갱신한다. 이보다 오래됐으면 꺼진 worker 가 남긴 것
GPU_WAIT_SECONDS = 2
KEYS = ("NPC_RELAY_SERVER", "WORKER_CREDENTIALS", "NPC_RELAY_OLLAMA", "NPC_RELAY_VOICE", "NPC_RELAY_TTS", "NPC_RELAY_CHAT_WORKERS",
        "NPC_RELAY_VOICE_WORKERS", "NPC_RELAY_EMBED_WORKERS", "NPC_RELAY_SLOTS", "NPC_RELAY_VOICE_SLOTS", "NPC_RELAY_BACKUP", "NPC_RELAY_BACKUP_DELAY_MS", "NPC_RELAY_NAME",
        "NPC_RELAY_MODEL", "NPC_RELAY_LOCK_PORT", "NPC_RELAY_PLAN_ONLY", "NPC_RELAY_PLAN_WORKERS", "NPC_RELAY_SEAT_ONLY")


def planner(job: dict) -> bool:
    """AI 시민 Planner 작업인가 (서버 NpcRelay.plan 이 purpose 를 붙인다, docs/agents/ai-citizen-local-qwen-connection.md)"""
    return job.get("purpose") == "ai_citizen_planner"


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


def request(url: str, data: bytes, headers: dict[str, str], timeout: float, expected_header: tuple[str, str] | None = None) -> tuple[int, bytes]:
    req = urllib.request.Request(url, data=data, method="POST", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            if expected_header and res.status == 200 and res.headers.get(expected_header[0]) != expected_header[1]:
                return 503, b""
            return res.status, res.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read() or b""  # 오류 본문도 돌려준다 (Ollama 메모리 부족은 500 + {"error": "...out of memory..."})


def post(url: str, body: dict | None, headers: dict[str, str], timeout: float) -> tuple[int, dict | None]:
    status, raw = request(url, json.dumps(body or {}).encode("utf-8"), {"Content-Type": "application/json", **headers}, timeout)
    return status, json.loads(raw) if raw else None


class Backoff:
    """연결 실패가 이어지면 기다리는 시간을 두 배씩 (상한 RETRY_MAX_SECONDS). 성공하면 처음으로"""

    def __init__(self, base: float = RETRY_SECONDS, cap: float = RETRY_MAX_SECONDS):
        self.base, self.cap, self.fails = base, cap, 0

    def next(self) -> float:
        delay = min(self.cap, self.base * (2 ** self.fails))
        self.fails += 1
        return delay

    def reset(self) -> None:
        self.fails = 0


def single_instance(port: int) -> socket.socket | None:
    """이 PC 에서 처음 켠 릴레이만 로컬 포트를 잡는다. 이미 잡혀 있으면 None (같은 PC 에 릴레이가 둘이면 같은 GPU 를 두 번 센다)"""
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("127.0.0.1", port))
        s.listen(1)
        return s
    except OSError:
        s.close()
        return None


def gpu_busy() -> bool:
    """같은 PC 의 3D worker 가 지금 GPU 로 차를 만드는 중인지"""
    try:
        return time.time() - GPU_BUSY.stat().st_mtime < GPU_BUSY_STALE
    except OSError:
        return False


def get_json(url: str, timeout: float = 3) -> dict | None:
    """로컬 서비스 상태 확인. 안 닿으면 None"""
    try:
        with urllib.request.urlopen(url, timeout=timeout) as res:
            return json.loads(res.read() or b"{}") if res.status == 200 else None
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return None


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
        self.tts_url = (env.get("NPC_RELAY_TTS") or self.voice).rstrip("/")
        self.chat_workers = max(0, int(env.get("NPC_RELAY_CHAT_WORKERS", "1")))
        self.voice_workers = max(0, int(env.get("NPC_RELAY_VOICE_WORKERS", "1")))
        self.embed_workers = max(0, int(env.get("NPC_RELAY_EMBED_WORKERS", "1")))
        # 판단 전용: plan 줄만 돈다 (대답 · 목소리 · 말 벡터 줄 0). 판단 전용이 아니면 plan 줄이 없다 → 두 일이 한 PC 에서 섞이지 않는다
        self.seat_only = env.get("NPC_RELAY_SEAT_ONLY", "").strip().lower() in ("1", "true", "yes")
        self.seat_workers = 1 if self.seat_only else 0
        self.seat_model = env.get("NPC_RELAY_SEAT_MODEL", "qwen3:8b").strip()
        if not re.fullmatch(r"[A-Za-z0-9._:/-]{1,100}", self.seat_model):
            raise SystemExit("NPC_RELAY_SEAT_MODEL 이름이 올바르지 않습니다")
        self.plan_only = env.get("NPC_RELAY_PLAN_ONLY", "").strip().lower() in ("1", "true", "yes")
        self.plan_workers = max(1, int(env.get("NPC_RELAY_PLAN_WORKERS", "1"))) if self.plan_only else 0
        if self.seat_only:
            self.plan_workers = 0
        if self.plan_only or self.seat_only:
            self.chat_workers = self.voice_workers = self.embed_workers = 0
        backup = env.get("NPC_RELAY_BACKUP", "").strip().lower() in ("1", "true", "yes")
        self.min_age_ms = max(0, int(env.get("NPC_RELAY_BACKUP_DELAY_MS", "500"))) if backup else 0
        # PC 마다 다른 이름: 서버가 실패한 작업을 이 PC 에 다시 안 주고, 로그에 어느 PC 인지 남긴다 (헤더라 ASCII 만)
        name = re.sub(r"[^A-Za-z0-9._-]", "", env.get("NPC_RELAY_NAME") or socket.gethostname())[:40] or "relay"
        self.relay_id = f"{name}-{uuid.uuid4().hex[:4]}"
        self.headers = {**self.auth, "X-Relay-Id": self.relay_id}
        self.ready: dict[str, tuple[float, list[str]]] = {}  # lane → (확인한 때, 할 수 있는 kinds)
        self.slots = max(0, int(env.get("NPC_RELAY_SLOTS", "4")))
        self.voice_slots = max(0, int(env.get("NPC_RELAY_VOICE_SLOTS", "2")))
        self.took: dict[str, float] = {}  # 작업 종류 → 최근 처리 시간 (지수 평균, 초)
        self.took_at: dict[str, float] = {}  # 작업 종류 → 마지막으로 처리한 때
        self.oom_at = 0.0
        self.gpu: tuple[float, dict] = (0.0, {})
        self.lock = threading.Lock()
        self.yielding = False  # 3D 에 GPU 를 양보하는 중 (로그를 바뀔 때만 남기려고)
        self.model_override = env.get("NPC_RELAY_MODEL", "").strip()
        self.model_used = ""  # 마지막으로 부른 대화 모델 (서버에 알려서 관리자 NPC 탭에 보임)
        log.info("NPC 릴레이 시작: 이름=%s 서버=%s worker=%s*** ollama=%s voice=%s 대답 %d · 목소리 %d · 말 벡터 %d%s",
                 self.relay_id, self.server, worker_id[:3], self.ollama, self.voice, self.chat_workers, self.voice_workers, self.embed_workers,
                 f" · 보조(+{self.min_age_ms}ms)" if backup else "")
        if self.plan_only:
            log.info("AI 시민 판단(plan) 전용: 판단 %d · NPC 대화 · 말 벡터 · 목소리는 받지 않음", self.plan_workers)
        if self.model_override:
            log.info("대화 모델: %s (NPC_RELAY_MODEL, 서버 모델과 같은 계열일 때)", self.model_override)

    # ---------- 작업 ----------
    def pick_model(self, job: dict) -> str:
        """NPC_RELAY_MODEL 이 있고 서버가 보낸 모델 계열과 맞으면 그 판, 아니면 서버가 준 이름 (계열이 없는 예전 서버면 그대로 씀)"""
        if planner(job) or job.get("kind") in ("plan", "seat"):  # AI 시민 Planner: 서버가 정한 모델(qwen3:8b) 그대로. NPC 대화 판(model_used · 관리자 표시)은 바꾸지 않는다
            return job["model"]
        family = str(job.get("modelFamily") or "").lower()
        override = self.model_override
        model = override if override and (not family or family in override.lower()) else job["model"]
        if model != self.model_used:
            if override and model != override:
                log.warning("NPC_RELAY_MODEL(%s) 이 서버 모델 계열(%s)과 달라 서버 이름을 씀: %s", override, family, model)
            self.model_used = model
        return model

    def chat(self, job: dict) -> dict:  # noqa: C901
        """서버가 준 대로 Ollama /api/chat 을 부른다 (생각 모드 끔 · JSON 모양 강제). 모델만 이 PC 의 판으로 바꿀 수 있다"""
        body = {"model": self.pick_model(job), "stream": False, "think": False, "keep_alive": job.get("keepAlive", "24h"),
                "options": job["options"], "messages": job["messages"]}
        if job.get("format"):  # 형식을 강제하지 못하는 모델(Kanana)은 서버가 format 을 안 보낸다
            body["format"] = job["format"]
        status, res = post(f"{self.ollama}/api/chat", body, {}, 15 if job.get("kind") == "seat" else ANSWER_TIMEOUT)
        if status != 200 or not res or "message" not in res:
            raise RuntimeError(f"Ollama 응답 코드 {status}: {(res or {}).get('error', '')}")
        return {"content": res["message"]["content"]}

    def embed(self, job: dict) -> dict:
        """말 벡터: CPU 로 (GPU 의 대화 모델을 밀어내지 않게) — 서버가 비슷한 모범 대답을 고른다"""
        body = {"model": job.get("model", "bge-m3"), "input": [job["text"]], "keep_alive": "24h", "options": {"num_gpu": 0}}
        status, res = post(f"{self.ollama}/api/embed", body, {}, VOICE_TIMEOUT)
        if status != 200 or not res or not res.get("embeddings"):
            raise RuntimeError(f"Ollama embed 응답 코드 {status}")
        return {"vector": res["embeddings"][0]}

    def stt(self, job: dict) -> dict:
        audio = base64.b64decode(job["audio"])
        status, raw = request(f"{self.voice}/stt", audio, {"Content-Type": job.get("contentType", "application/octet-stream")}, VOICE_TIMEOUT)
        if status != 200:
            raise RuntimeError(f"npc-voice /stt 응답 코드 {status}")
        return {"text": json.loads(raw).get("text", "")}

    def tts(self, job: dict) -> dict:
        body = {"npcCode": job.get("npcCode"), "text": job["text"], "speed": job.get("speed", 1.2), "pitch": job.get("pitch", 1.0)}
        if "voiceDesign" in job and "voiceReference" in job:
            return {"unavailable": True}
        if "voiceReference" in job:
            body["voiceReference"] = job["voiceReference"]
            status, raw = request(f"{self.tts_url}/tts", json.dumps(body).encode("utf-8"), {"Content-Type": "application/json"}, VOICE_TIMEOUT,
                                  expected_header=("X-NPC-Voice-Reference-Applied", "true"))
        elif "voiceDesign" in job:
            body["voiceDesign"] = job["voiceDesign"]
            status, raw = request(f"{self.tts_url}/tts", json.dumps(body).encode("utf-8"), {"Content-Type": "application/json"}, VOICE_TIMEOUT,
                                  expected_header=("X-NPC-Voice-Design-Applied", "true"))
        else:
            status, raw = request(f"{self.tts_url}/tts", json.dumps(body).encode("utf-8"), {"Content-Type": "application/json"}, VOICE_TIMEOUT)
        if status == 503 or (status == 400 and "voiceReference" in job):
            return {"unavailable": True}  # TTS 가 없으면 게임은 브라우저 목소리로 읽는다
        if status != 200:
            raise RuntimeError(f"npc-voice /tts 응답 코드 {status}")
        if len(raw) < 12 or raw[:4] != b"RIFF" or raw[8:12] != b"WAVE":
            raise RuntimeError("npc-voice /tts 응답이 WAV가 아님")
        result = {"audio": base64.b64encode(raw).decode("ascii")}
        if "voiceDesign" in job:
            result["voiceDesignApplied"] = True
        if "voiceReference" in job:
            result["voiceReferenceApplied"] = True
        return result

    # ---------- 상태 (서버에 claim 때마다) ----------
    def gpu_info(self) -> dict:
        """nvidia-smi 로 GPU 이름 · 메모리 (30초마다). 못 읽으면 빈 값"""
        with self.lock:
            if time.time() - self.gpu[0] < CHECK_SECONDS:
                return self.gpu[1]
            info = {}
            try:
                out = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total,memory.used", "--format=csv,noheader,nounits"],
                                     capture_output=True, text=True, timeout=5).stdout.strip().splitlines()[0]
                name, total, used = (x.strip() for x in out.split(","))
                info = {"gpu": name, "vramTotalMb": int(float(total)), "vramUsedMb": int(float(used))}
            except Exception:  # noqa: BLE001 — GPU 정보가 없어도 대답은 한다
                pass
            self.gpu = (time.time(), info)
            return info

    def status(self) -> dict:
        s = dict(self.gpu_info())
        # 판단 전용 PC 는 NPC 대화 · 목소리 자리를 알리지 않는다 (서버도 plan 만 하는 PC 를 NPC 자리로 세지 않지만 한 번 더 막음)
        s["slots"] = 0 if self.plan_only or self.seat_only else self.slots
        s["voiceSlots"] = 0 if self.plan_only or self.seat_only else self.voice_slots
        # 1분 넘게 일이 없었으면 예전 느린 값은 안 보낸다 (안 그러면 '느림'으로 새 대화를 못 받아서 영영 안 풀림)
        fresh = lambda k: k in self.took and time.time() - self.took_at.get(k, 0) < 60  # noqa: E731
        if fresh("chat"):
            s["chatMs"] = int(self.took["chat"] * 1000)
        if fresh("tts"):
            s["voiceMs"] = int(self.took["tts"] * 1000)
        s["oom"] = time.time() - self.oom_at < 60
        model = self.model_used or self.model_override  # 아직 대답을 안 했으면 쓸 예정인 판
        if model:
            s["model"] = model
        return s

    def record(self, kind: str, seconds: float) -> None:
        kind = "tts" if kind == "tts-omnivoice" else kind
        with self.lock:
            before = self.took.get(kind)
            self.took[kind] = seconds if before is None else before * 0.7 + seconds * 0.3
            self.took_at[kind] = time.time()

    # ---------- 할 수 있는 일 ----------
    def seat_readiness(self, ready: bool) -> bool:
        """Authenticated readiness only; never downloads or installs a model."""
        try:
            status, _ = post(f"{self.base}/seat-readiness", {
                "protocolVersion": 1, "model": self.seat_model, "ready": ready,
            }, self.headers, 5)
            return status == 204
        except (urllib.error.URLError, TimeoutError, OSError, ValueError):
            return False

    def seat_prepared(self) -> bool:
        """Warm an installed model before accepting an interactive seat request.

        Check /api/ps every claim, including after idle keep_alive expiry. A
        failed warm-up never advertises ready, and does not change NPC lanes.
        """
        def present(info: dict | None) -> bool:
            return isinstance(info, dict) and isinstance(info.get("models"), list) and any(
                isinstance(m, dict) and (m.get("name") == self.seat_model or m.get("model") == self.seat_model)
                for m in info["models"])
        try:
            if gpu_busy():
                self.seat_readiness(False)
                return False
            if not present(get_json(f"{self.ollama}/api/ps")):
                if not self.seat_readiness(False):
                    return False
                if not present(get_json(f"{self.ollama}/api/tags")):
                    return False
                if gpu_busy():
                    return False
                status, result = post(f"{self.ollama}/api/chat", {
                    "model": self.seat_model, "messages": [], "stream": False,
                    "think": False, "keep_alive": "5m",
                }, {}, 30)
                if status != 200 or not isinstance(result, dict) or result.get("error"):
                    return False
                if not present(get_json(f"{self.ollama}/api/ps")):
                    return False
            if gpu_busy():
                self.seat_readiness(False)
                return False
            return self.seat_readiness(True)
        except (urllib.error.URLError, TimeoutError, OSError, ValueError, TypeError):
            self.seat_readiness(False)
            return False

    def kinds(self, lane: str) -> list[str]:
        """이 PC 가 지금 할 수 있는 작업 종류 (CHECK_SECONDS 동안 기억). 바뀌면 로그"""
        if lane == "seat":
            return ["seat"] if self.seat_prepared() else []
        with self.lock:
            checked = self.ready.get(lane)
            if checked and time.time() - checked[0] < CHECK_SECONDS:
                return checked[1]
            if lane in ("chat", "embed", "plan", "seat"):
                now = [lane] if get_json(f"{self.ollama}/api/tags") is not None else []
            else:
                health = get_json(f"{self.voice}/health") or {}
                tts_health = health if self.tts_url == self.voice else (get_json(f"{self.tts_url}/health") or {})
                tts_kind = "tts-omnivoice" if tts_health.get("backend") == "omnivoice" else "tts"
                now = (["stt"] if health.get("stt") else []) + ([tts_kind] if tts_health.get("tts") else [])
            if checked is None or checked[1] != now:
                if now:
                    log.info("%s 받을 수 있음: %s", lane, ", ".join(now))
                else:
                    log.warning("%s 안 받음: %s 가 꺼져 있어요 (%d초마다 다시 봄)", lane,
                                "npc-voice" if lane == "voice" else "Ollama", CHECK_SECONDS)
            self.ready[lane] = (time.time(), now)
            return now

    def yield_gpu(self, lane: str) -> bool:
        """대답 줄이고 3D 가 GPU 를 쓰는 중이면 True (바뀔 때 로그). 목소리는 CPU 라 계속 받는다"""
        busy = lane in ("chat", "plan", "seat") and gpu_busy()
        if lane in ("chat", "plan", "seat") and busy != self.yielding:
            self.yielding = busy
            log.info("3D 생성 중 → 대답은 다른 PC 에 맡김" if busy else "3D 생성 끝 → 대답 다시 받음")
        return busy

    # ---------- 줄 ----------
    def loop(self, lane: str, n: int) -> None:
        handlers = {"chat": self.chat, "plan": self.chat, "seat": self.chat, "embed": self.embed, "stt": self.stt, "tts": self.tts, "tts-omnivoice": self.tts}
        tag = f"{lane}{n}"
        backoff = Backoff()
        while True:
            kinds = self.kinds(lane)
            if not kinds:
                time.sleep(CHECK_SECONDS)
                continue
            if lane == "voice" and ("tts-omnivoice" in kinds or self.tts_url != self.voice) and gpu_busy():
                kinds = [k for k in kinds if k not in ("tts", "tts-omnivoice")]
                if not kinds:
                    time.sleep(GPU_WAIT_SECONDS)
                    continue
            if self.yield_gpu(lane):
                if lane == "seat":
                    self.seat_readiness(False)
                time.sleep(GPU_WAIT_SECONDS)
                continue
            try:
                status, job = post(f"{self.base}/claim", {"kinds": kinds, "minAgeMs": self.min_age_ms, "status": self.status()},
                                   self.headers, CLAIM_TIMEOUT)
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as e:
                wait = backoff.next()
                log.warning("[%s] 게임 서버에 연결 못 함 (%s), %d초 뒤 다시", tag, type(e).__name__, wait)
                time.sleep(wait)
                continue
            if backoff.fails:
                log.info("[%s] 게임 서버 다시 연결됨", tag)
            backoff.reset()
            if status == 204:
                continue
            if status == 401:
                log.error("worker 자격 증명이 틀렸어요 (WORKER_CREDENTIALS)")
                os._exit(1)
            if status == 404:
                log.warning("[%s] 서버가 relay 모드가 아니에요 (NPC_MODE=relay 필요), %d초 뒤 다시", tag, RETRY_SECONDS * 6)
                time.sleep(RETRY_SECONDS * 6)
                continue
            if status != 200 or not job:
                log.warning("[%s] claim 응답 코드 %s, %d초 뒤 다시", tag, status, RETRY_SECONDS)
                time.sleep(RETRY_SECONDS)
                continue
            kind = job.get("kind", "chat")  # kind 가 없으면 예전 서버 (대화만)
            started = time.time()
            if (kind in ("chat", "plan", "seat") and self.yield_gpu(lane)) or ((kind == "tts-omnivoice" or (kind == "tts" and self.tts_url != self.voice)) and gpu_busy()):
                # 기다리는 동안 3D 가 시작됐다 → 바로 돌려줘서 서버가 다른 PC 에 맡기게
                try:
                    post(f"{self.base}/{job['jobId']}/fail", {"error": "GpuBusy"}, self.headers, 15)
                except Exception:  # noqa: BLE001
                    pass
                continue
            try:
                result = handlers[kind](job)
                post(f"{self.base}/{job['jobId']}/complete", result, self.headers, 30)
                # AI 시민 Planner 는 따로 잰다: 느린 Planner(약 10초)가 NPC 대화 속도(chatMs)에 섞이면 서버가 이 PC 를 '느림'으로 보고 NPC 대화를 안 준다
                self.record("plan" if planner(job) or kind == "plan" else kind, time.time() - started)
                log.info("[%s] %s 보냄 (%.1fs)", tag, kind, time.time() - started)  # 대사 · 녹음 내용은 남기지 않음
            except Exception as e:  # noqa: BLE001 — 실패를 알려야 서버가 다른 PC 에 맡기거나 고정 대사 · 브라우저 목소리로 대신한다
                if lane == "seat":
                    self.seat_readiness(False)
                log.warning("[%s] %s 실패: %s", tag, kind, e)
                if "memory" in str(e).lower() or "cuda" in str(e).lower():
                    self.oom_at = time.time()  # GPU 메모리 부족 → 1분 동안 서버가 이 PC 에 새 대화를 안 준다
                with self.lock:
                    self.ready.pop(lane, None)  # 꺼졌을 수 있으니 다음 claim 전에 다시 본다
                try:
                    post(f"{self.base}/{job['jobId']}/fail", {"error": type(e).__name__}, self.headers, 15)
                except Exception:  # noqa: BLE001
                    pass

    def run(self) -> None:
        lanes = ([("chat", n) for n in range(self.chat_workers)] + [("voice", n) for n in range(self.voice_workers)]
                 + [("embed", n) for n in range(self.embed_workers)] + [("plan", n) for n in range(self.plan_workers)] + [("seat", n) for n in range(self.seat_workers)])
        if not lanes:
            raise SystemExit("NPC_RELAY_CHAT_WORKERS · VOICE_WORKERS · EMBED_WORKERS 가 모두 0 이에요")
        for lane, n in lanes[1:]:
            threading.Thread(target=self.loop, args=(lane, n), daemon=True, name=f"relay-{lane}{n}").start()
        self.loop(*lanes[0])


if __name__ == "__main__":
    env = load_env()
    lock = single_instance(int(env.get("NPC_RELAY_LOCK_PORT", LOCK_PORT)))
    if lock is None:
        log.warning("이 PC 에 릴레이가 이미 켜져 있어요 (127.0.0.1:%s). 새로 켠 것은 끝냅니다", env.get("NPC_RELAY_LOCK_PORT", LOCK_PORT))
        raise SystemExit(0)
    Relay(env).run()
