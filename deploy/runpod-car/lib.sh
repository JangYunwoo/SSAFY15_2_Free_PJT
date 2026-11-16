#!/usr/bin/env bash
# RunPod 차 생성 Pod 공용 함수. start-all.sh · stop-all.sh · status-all.sh 가 source 한다.
# 비밀값(WORKER_SECRET)은 출력하지 않는다. 로그 꼬리를 보여 줄 때도 secret/credential/token 줄은 뺀다.

ROOT="${SEOULISLAND_CAR_ROOT:-/workspace/seoulisland-car-20261113}"   # Volume 디스크 (Stop 해도 남음)
RT="${SEOULISLAND_CAR_RT:-/root/rt}"                                  # 컨테이너 디스크 (Stop 하면 사라짐)
SECRET_DIR="${SEOULISLAND_SECRET_DIR:-/root/.config/seoulisland-worker}"
SECRET_ENV="$SECRET_DIR/worker.env"
PUBLIC_ENV="${SEOULISLAND_PUBLIC_ENV:-$ROOT/config/worker-public.env}"
REPORTS="$ROOT/reports"
DEPLOY="${SEOULISLAND_DEPLOY_DIR:-$ROOT/deploy}"

WORKER_PID_FILE="$REPORTS/worker.pid"          # workerctl.sh 와 같은 파일 (status 호환)
WORKER_LOG="$REPORTS/worker.log"
OLLAMA_PID_FILE="$REPORTS/ollama.pid"
OLLAMA_LOG="$REPORTS/ollama.log"
RELAY_PID_FILE="$REPORTS/relay.pid"
RELAY_LOG="$REPORTS/relay.log"
RELAY_STATE="$RT/relay/seat-ready"             # relay_launch.py 가 "<epoch> <true|false>" 로 쓴다

OLLAMA_HOST_ADDR="${OLLAMA_HOST_ADDR:-127.0.0.1:11434}"
OLLAMA_URL="http://$OLLAMA_HOST_ADDR"
OLLAMA_BIN="${OLLAMA_BIN:-$RT/ollama/bin/ollama}"
SEAT_MODEL="${SEAT_MODEL:-qwen3:8b}"
RELAY_PYTHON="${RELAY_PYTHON:-python3}"

# 관리 대상 프로세스를 cmdline 으로 찾는 패턴 (pgrep -f). 다른 프로세스와 겹치지 않게 좁게 잡는다.
WORKER_PATTERN="${WORKER_PATTERN:--m seoulisland_worker}"
OLLAMA_PATTERN="${OLLAMA_PATTERN:-ollama (serve|runner)}"
RELAY_PATTERN="${RELAY_PATTERN:-relay_launch.py}"

say() { printf '[%s] %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
fail_step() { printf '[%s] 실패: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; }

# 비밀값처럼 보이는 줄은 빼고 로그 꼬리를 보여 준다.
safe_tail() {
  local file="$1" n="${2:-20}"
  [ -f "$file" ] || { echo "  (로그 없음: $file)"; return 0; }
  tail -n 200 "$file" | grep -viE 'secret|credential|token|authorization|password' | tail -n "$n" | sed 's/^/  | /'
}

pids_of() { pgrep -f -- "$1" 2>/dev/null | grep -vx "$$" || true; }
count_of() { local p; p=$(pids_of "$1"); [ -z "$p" ] && echo 0 || echo "$p" | wc -l | tr -d ' '; }

http_ok() { curl -fsS -m "${2:-3}" -o /dev/null "$1" 2>/dev/null; }

# 모든 관리 대상 프로세스 상태 (start 실패 · stop 결과 보고에 쓴다)
process_report() {
  printf '  worker  %s개 %s\n' "$(count_of "$WORKER_PATTERN")" "$(pids_of "$WORKER_PATTERN" | tr '\n' ' ')"
  printf '  relay   %s개 %s\n' "$(count_of "$RELAY_PATTERN")" "$(pids_of "$RELAY_PATTERN" | tr '\n' ' ')"
  printf '  ollama  %s개 %s\n' "$(count_of "$OLLAMA_PATTERN")" "$(pids_of "$OLLAMA_PATTERN" | tr '\n' ' ')"
}

# worker 로그에서 마지막 launch 표시 뒤에 'worker initialized ... protocol=3' 이 있으면 0
worker_initialized() {
  [ -f "$WORKER_LOG" ] || return 1
  awk '/^\[start-all\] worker launch/ {ok=0} /worker initialized: .*protocol=3/ {ok=1; line=$0} END {exit ok?0:1}' "$WORKER_LOG"
}

worker_initialized_line() {
  awk '/^\[start-all\] worker launch/ {line=""} /worker initialized: .*protocol=3/ {line=$0} END {print line}' "$WORKER_LOG" 2>/dev/null \
    | grep -viE 'secret|credential|token' || true
}

# relay 가 최근 35초 안에 seat-readiness true 를 서버에 보냈으면 0 (서버는 30초 지나면 잊는다)
relay_seat_ready() {
  [ -f "$RELAY_STATE" ] || return 1
  local at ready now
  read -r at ready < "$RELAY_STATE" || return 1
  now=$(date +%s)
  [[ "$at" =~ ^[0-9]+$ ]] && [ "$ready" = true ] && [ $((now - at)) -le 35 ]
}

ollama_has_loaded() { curl -fsS -m 3 "$OLLAMA_URL/api/ps" 2>/dev/null | grep -q "\"$SEAT_MODEL\""; }
ollama_has_model() { curl -fsS -m 3 "$OLLAMA_URL/api/tags" 2>/dev/null | grep -q "\"$SEAT_MODEL\""; }

gpu_memory_line() {
  command -v nvidia-smi >/dev/null 2>&1 || { echo "nvidia-smi 없음"; return 0; }
  nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader 2>/dev/null | head -n 1
}
