"""RunPod 관리형 Secret(Pod env WORKER_SECRET)을 컨테이너 전용 mode-600 파일로 복원한다.

Volume 디스크는 chmod 600 을 보장하지 않으므로 비밀값을 Volume 에 두지 않는다.
값은 출력하지 않는다. SEOULISLAND_SECRET_DIR / SEOULISLAND_RP_ENVIRONMENT 는 시험용.
"""
from __future__ import annotations

import os
import re
import sys
import tempfile
from pathlib import Path

SECRET_RE = re.compile(r"[A-Za-z0-9_-]{48,100}")
EXPORT_RE = re.compile(r'export WORKER_SECRET="([A-Za-z0-9_-]{48,100})"\s*')


def choose_secret(environment: dict[str, str], exported_lines: list[str]) -> str:
    value = environment.get("WORKER_SECRET")
    if not value:
        matches = [EXPORT_RE.fullmatch(line) for line in exported_lines if line.startswith("export WORKER_SECRET=")]
        if len(matches) != 1 or matches[0] is None:
            raise ValueError("Pod env WORKER_SECRET(RunPod 관리형 Secret)이 없거나 형식이 틀립니다")
        value = matches[0].group(1)
    if not SECRET_RE.fullmatch(value):
        raise ValueError("WORKER_SECRET 형식이 틀립니다 (값은 출력하지 않음)")
    return value


def exported_secret_lines(path: Path) -> list[str]:
    """RunPod 는 Pod env 를 /etc/rp_environment 에도 export 로 남긴다 (SSH 셸에는 env 가 없을 때)"""
    if not path.is_file():
        return []
    if path.stat().st_uid != os.getuid():
        raise ValueError("다른 사용자 소유의 환경 export 파일은 읽지 않습니다")
    os.chmod(path, 0o600)
    with path.open(encoding="utf-8") as stream:
        return [line for line in stream if line.startswith("export WORKER_SECRET=")]


def write_secret(directory: Path, secret: str) -> Path:
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(directory, 0o700)
    descriptor, temporary = tempfile.mkstemp(dir=directory, prefix=".credential-")
    try:
        os.fchmod(descriptor, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
            stream.write("WORKER_SECRET=" + secret + "\n")
            stream.flush()
            os.fsync(stream.fileno())
        target = directory / "worker.env"
        os.replace(temporary, target)
        return target
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def main() -> int:
    directory = Path(os.environ.get("SEOULISLAND_SECRET_DIR", "/root/.config/seoulisland-worker"))
    exported = Path(os.environ.get("SEOULISLAND_RP_ENVIRONMENT", "/etc/rp_environment"))
    try:
        lines = [] if os.environ.get("WORKER_SECRET") else exported_secret_lines(exported)
        write_secret(directory, choose_secret(dict(os.environ), lines))
    except ValueError as error:
        print(f"인증 파일 복원 실패: {error}", file=sys.stderr)
        return 2
    print("worker.env 복원 (컨테이너 전용, mode 600, 값 생략)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
