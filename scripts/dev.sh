#!/usr/bin/env bash
# ============================================================
#  로컬 개발 서버 한 번에 켜기: 인프라(Docker) + 백엔드 + AI Worker
#    ./scripts/dev.sh
#  Ctrl+C 하면 백엔드와 Worker 를 같이 끈다 (Docker 는 그대로 둠).
#
#  - 설정은 프로젝트 루트 .env 하나에서 읽는다 (백엔드도 Worker 도 .env 를 직접 안 읽음)
#  - Worker 인증은 WORKER_CREDENTIALS 의 첫 번째 "id:secret" 을 쓴다
#  - HUNYUAN_REPO 가 있으면 진짜 모델(hunyuan), 없으면 GPU 없이 도는 fake 로 켠다
#  - ai-worker/.venv 가 없으면 Worker 는 건너뛴다 (만드는 법은 ai-worker/README.md)
# ============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [ ! -f .env ]; then
  echo ".env 가 없어요. cp .env.example .env 로 만들고 값을 채워 주세요." >&2
  exit 1
fi
set -a
# shellcheck disable=SC1091
. ./.env
set +a

docker compose up -d

pids=()
stop() {
  # Windows(Git Bash)에서는 kill 이 자식 java 까지 닿지 않아 8080 을 쥔 채 남는다. 트리째 끈다.
  if [ -r "/proc/$1/winpid" ] && command -v taskkill >/dev/null; then
    taskkill //F //T //PID "$(cat "/proc/$1/winpid")" >/dev/null 2>&1 || true
  fi
  kill "$1" 2>/dev/null || true
}
cleanup() {
  trap - INT TERM EXIT
  for pid in "${pids[@]}"; do stop "$pid"; done
  wait 2>/dev/null || true
}
trap cleanup INT TERM EXIT

# --no-daemon: 앱 JVM 이 이 스크립트의 자식으로 남아야 끌 때 같이 꺼진다
(cd backend && exec ./gradlew --no-daemon bootRun) &
pids+=($!)

PYTHON=""
for candidate in ai-worker/.venv/Scripts/python.exe ai-worker/.venv/bin/python; do
  if [ -x "$candidate" ]; then PYTHON="$ROOT/$candidate"; break; fi
done

if [ -z "$PYTHON" ]; then
  echo "[dev] ai-worker/.venv 가 없어 AI Worker 는 켜지 않아요 (그림 → 차 생성은 대기 상태로 남음)." >&2
elif [ -z "${WORKER_CREDENTIALS:-}" ]; then
  echo "[dev] .env 에 WORKER_CREDENTIALS 가 없어 AI Worker 는 켜지 않아요." >&2
else
  credential="${WORKER_CREDENTIALS%%,*}"
  export WORKER_ID="${credential%%:*}"
  export WORKER_SECRET="${credential#*:}"
  export BACKEND_URL="${BACKEND_URL:-http://localhost:${SERVER_PORT:-8080}}"
  if [ -n "${HUNYUAN_REPO:-}" ]; then
    export GENERATION_PROVIDER="${GENERATION_PROVIDER:-hunyuan}"
  else
    export GENERATION_PROVIDER="${GENERATION_PROVIDER:-fake}"
  fi
  # requirements 주석의 한글을 Windows 기본 코드페이지(cp949)로 읽다가 깨지지 않게
  export PYTHONUTF8=1
  echo "[dev] AI Worker 를 켜요: provider=$GENERATION_PROVIDER id=$WORKER_ID"
  # Worker 는 백엔드가 아직 안 떴으면 스스로 기다렸다가 다시 붙는다
  (cd ai-worker && exec "$PYTHON" -m seoulisland_worker) &
  pids+=($!)
fi

wait
