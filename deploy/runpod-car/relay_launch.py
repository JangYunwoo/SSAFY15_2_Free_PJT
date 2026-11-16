"""npc-relay/relay.py 를 seat 전용으로 띄우는 Pod 용 실행기.

- relay.py 는 고치지 않고 그대로 import 한다 (운영과 같은 소스).
- 인증은 차 생성 worker 와 같은 전용 credential 을 쓴다: worker-public.env 의 WORKER_ID +
  컨테이너 전용 worker.env 의 WORKER_SECRET. 값은 명령줄 · 로그에 남기지 않는다.
- seat-readiness 를 보낼 때마다 "<epoch> <true|false>" 를 상태 파일에 써서
  start-all.sh / status-all.sh 가 서버에 실제로 준비 완료를 알렸는지 볼 수 있게 한다.
"""
from __future__ import annotations

import argparse
import importlib.util
import logging
import os
import sys
import time
from pathlib import Path
from types import ModuleType

log = logging.getLogger("relay-launch")


def read_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.is_file():
        return values
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def server_from_backend_url(url: str) -> str:
    """worker 의 BACKEND_URL(https://host/api) → relay 의 NPC_RELAY_SERVER(https://host). relay 가 /api 를 붙인다"""
    url = url.strip().rstrip("/")
    if url.endswith("/api"):
        url = url[: -len("/api")]
    if not url.startswith(("https://", "http://")):
        raise ValueError("BACKEND_URL 이 http(s) 주소가 아닙니다")
    return url


def relay_env(public: dict[str, str], secret: dict[str, str], extra: dict[str, str]) -> dict[str, str]:
    worker_id = public.get("WORKER_ID", "").strip()
    value = secret.get("WORKER_SECRET", "").strip()
    if not worker_id or not value:
        raise ValueError("WORKER_ID(worker-public.env) 또는 WORKER_SECRET(worker.env) 이 없습니다")
    env = {
        "NPC_RELAY_SERVER": server_from_backend_url(public.get("BACKEND_URL", "")),
        "WORKER_CREDENTIALS": f"{worker_id}:{value}",
        "NPC_RELAY_SEAT_ONLY": "true",
        "NPC_RELAY_NAME": extra.get("NPC_RELAY_NAME", "runpod-car"),
        "NPC_RELAY_OLLAMA": extra.get("NPC_RELAY_OLLAMA", "http://127.0.0.1:11434"),
    }
    if extra.get("NPC_RELAY_LOCK_PORT"):
        env["NPC_RELAY_LOCK_PORT"] = extra["NPC_RELAY_LOCK_PORT"]
    return env


def load_relay(path: Path) -> ModuleType:
    spec = importlib.util.spec_from_file_location("npc_relay", path)
    if spec is None or spec.loader is None:
        raise ValueError(f"relay.py 를 불러올 수 없습니다: {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def record_readiness(relay_cls: type, state: Path) -> None:
    """Relay.seat_readiness 를 감싸서 서버가 204 로 받은 결과만 상태 파일에 남긴다 (바뀔 때 로그)"""
    original = relay_cls.seat_readiness
    last: dict[str, bool | None] = {"value": None}

    def seat_readiness(self, ready: bool) -> bool:  # noqa: ANN001
        accepted = original(self, ready)
        current = bool(ready and accepted)
        try:
            state.parent.mkdir(parents=True, exist_ok=True)
            tmp = state.with_suffix(".tmp")
            tmp.write_text(f"{int(time.time())} {'true' if current else 'false'}\n", encoding="utf-8")
            os.replace(tmp, state)
        except OSError as error:
            log.warning("seat-readiness 상태 파일 쓰기 실패: %s", type(error).__name__)
        if last["value"] != current:
            log.info("seat-readiness %s (서버 응답 %s)", "준비됨" if current else "준비 안 됨", "204" if accepted else "실패")
            last["value"] = current
        return accepted

    relay_cls.seat_readiness = seat_readiness


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--relay", type=Path, required=True)
    parser.add_argument("--public-env", type=Path, required=True)
    parser.add_argument("--secret-env", type=Path, required=True)
    parser.add_argument("--state", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        env = relay_env(read_env_file(args.public_env), read_env_file(args.secret_env), dict(os.environ))
        relay = load_relay(args.relay)
    except (ValueError, OSError) as error:
        print(f"relay 시작 실패: {error}", file=sys.stderr)
        return 2
    lock = relay.single_instance(int(env.get("NPC_RELAY_LOCK_PORT", relay.LOCK_PORT)))
    if lock is None:
        log.warning("이 Pod 에 relay 가 이미 켜져 있습니다. 새로 켠 것은 끝냅니다")
        return 0
    record_readiness(relay.Relay, args.state)
    relay.Relay(env).run()
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    sys.exit(main())
