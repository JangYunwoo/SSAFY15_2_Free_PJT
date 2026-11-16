#!/usr/bin/env bash
# 정상 종료: worker 새 작업 수신 중단(SIGTERM) → 진행 중 작업이 끝날 때까지 기다림 → relay → Ollama.
# 시간 초과 · 남은 프로세스가 있으면 성공으로 표시하지 않는다 (exit 3). 강제 종료(SIGKILL)는 하지 않는다.
set -euo pipefail
. "$(dirname "$0")/lib.sh"

WORKER_STOP_TIMEOUT="${WORKER_STOP_TIMEOUT:-1200}"   # 생성 1건 + 업로드가 끝날 시간
OTHER_STOP_TIMEOUT="${OTHER_STOP_TIMEOUT:-30}"
mkdir -p "$REPORTS"
exec 9>"$REPORTS/start-stop.lock"
flock -w 30 9 || { echo '다른 start-all/stop-all 이 실행 중입니다.' >&2; exit 2; }

wait_gone() {  # <pattern> <seconds>
  local deadline=$((SECONDS + $2))
  while [ "$(count_of "$1")" -gt 0 ] && [ "$SECONDS" -lt "$deadline" ]; do sleep 2; done
  [ "$(count_of "$1")" -eq 0 ]
}

# 1. worker: SIGTERM 은 새 claim 을 멈추고 지금 작업을 끝까지 보고한 뒤 readiness 를 거둔다 (loop.py)
pids=$(pids_of "$WORKER_PATTERN")
if [ -n "$pids" ]; then
  say "worker 새 작업 수신 중단 (SIGTERM → pid $(echo "$pids" | tr '\n' ' '))"
  # shellcheck disable=SC2086
  kill -TERM $pids
  say "진행 중 작업이 끝날 때까지 기다림 (최대 ${WORKER_STOP_TIMEOUT}s)"
  if ! wait_gone "$WORKER_PATTERN" "$WORKER_STOP_TIMEOUT"; then
    fail_step "worker 가 ${WORKER_STOP_TIMEOUT}s 안에 끝나지 않음 — 진행 중 작업의 lease 를 확인하세요. Pod 를 Stop 하지 마세요."
    safe_tail "$WORKER_LOG" 10 >&2
    process_report >&2
    exit 3
  fi
  say "worker 정상 종료"
else
  say "worker 없음"
fi
rm -f "$WORKER_PID_FILE"

# 2. relay (seat 작업은 15초 안에 끝난다. 서버는 30초 지나면 준비 상태를 잊는다)
pids=$(pids_of "$RELAY_PATTERN")
if [ -n "$pids" ]; then
  # shellcheck disable=SC2086
  kill -TERM $pids
  wait_gone "$RELAY_PATTERN" "$OTHER_STOP_TIMEOUT" || { fail_step "relay 가 끝나지 않음"; process_report >&2; exit 3; }
  say "relay 종료"
fi
rm -f "$RELAY_PID_FILE" "$RELAY_STATE"

# 3. Ollama (serve 가 runner 를 정리한다)
pids=$(pids_of "$OLLAMA_PATTERN")
if [ -n "$pids" ]; then
  # shellcheck disable=SC2046,SC2086
  kill -TERM $(pgrep -f -- 'ollama serve' || echo "$pids")
  wait_gone "$OLLAMA_PATTERN" "$OTHER_STOP_TIMEOUT" || { fail_step "Ollama 가 끝나지 않음"; process_report >&2; exit 3; }
  say "Ollama 종료"
fi
rm -f "$OLLAMA_PID_FILE"

echo
echo "===== stop-all 요약 ====="
process_report
echo "GPU    : $(gpu_memory_line)"
echo "관리 대상 프로세스 0. 운영 서버에서 live lease 0 을 확인한 뒤 RunPod 에서 Pod 를 Stop 하세요."
