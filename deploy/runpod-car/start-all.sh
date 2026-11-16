#!/usr/bin/env bash
# Pod Start 뒤 한 번: 인증 파일 → OS 라이브러리 → Python · Ollama 복원 → worker → Ollama(qwen3:8b) → seat 전용 relay.
# 다시 실행해도 이미 떠 있는 worker · relay · Ollama 는 새로 띄우지 않는다.
# 실패하면 어느 단계인지와 남아 있는 관리 대상 프로세스를 보여 주고 0 이 아닌 값으로 끝난다.
set -Eeuo pipefail
. "$(dirname "$0")/lib.sh"

START_TIMEOUT="${START_TIMEOUT:-600}"   # 복원 + 모델 로딩 포함 10분
STEP="준비"
STARTED=$SECONDS
mkdir -p "$REPORTS"
exec 9>"$REPORTS/start-stop.lock"
flock -n 9 || { echo '다른 start-all/stop-all 이 실행 중입니다.' >&2; exit 2; }

on_error() {
  local code=$?
  fail_step "단계 '$STEP' 에서 멈춤 (exit $code, ${SECONDS}s 경과)"
  echo '남아 있는 관리 대상 프로세스:' >&2
  process_report >&2
  echo '되돌리려면: bash '"$DEPLOY"'/stop-all.sh' >&2
  exit "$code"
}
trap on_error ERR

remaining() { echo $((START_TIMEOUT - (SECONDS - STARTED))); }
step() { STEP="$1"; say "== $1"; }

# 1. 인증 파일 (Pod env WORKER_SECRET → 컨테이너 전용 mode 600, 값은 출력 안 함)
step "인증 파일 복원"
if [ "${SKIP_SECRET:-0}" != 1 ]; then
  "$RELAY_PYTHON" "$DEPLOY/provision_secret.py"
fi
test -f "$SECRET_ENV" && test "$(stat -c %a "$SECRET_ENV")" = 600
test -f "$PUBLIC_ENV"

# 2. 컨테이너 환경 복원
if [ "${SKIP_RESTORE:-0}" != 1 ]; then
  step "OS 라이브러리 복원";  bash "$DEPLOY/restore-runtime.sh" os
  step "Python 환경 복원";    bash "$DEPLOY/restore-runtime.sh" python
  step "Ollama 복원";         bash "$DEPLOY/restore-runtime.sh" ollama
fi

# 3. worker (모델 로딩이 오래 걸리므로 먼저 띄우고 Ollama 와 겹쳐서 기다린다)
step "worker 시작"
if [ "$(count_of "$WORKER_PATTERN")" -gt 0 ]; then
  say "worker 이미 실행 중 (pid $(pids_of "$WORKER_PATTERN" | tr '\n' ' ')) — 새로 띄우지 않음"
else
  printf '[start-all] worker launch %s\n' "$(date -u +%FT%TZ)" >> "$WORKER_LOG"
  if [ -n "${WORKER_LAUNCH:-}" ]; then read -ra launch <<< "$WORKER_LAUNCH"; else launch=(bash "$DEPLOY/worker-run.sh"); fi
  nohup setsid "${launch[@]}" >> "$WORKER_LOG" 2>&1 < /dev/null 9>&- &
  printf '%s\n' "$!" > "$WORKER_PID_FILE"
  say "worker 띄움 (pid $!) — 모델 로딩 중"
fi

# 4. Ollama + qwen3:8b (모델은 Volume 의 OLLAMA_MODELS 에 있다)
step "Ollama 시작"
if http_ok "$OLLAMA_URL/api/version"; then
  say "Ollama 이미 응답 중 — 새로 띄우지 않음"
elif [ "$(count_of "$OLLAMA_PATTERN")" -gt 0 ]; then
  say "Ollama 프로세스가 있으나 응답 전 — 기다림"
else
  OLLAMA_MODELS="$ROOT/ollama-models" OLLAMA_HOST="$OLLAMA_HOST_ADDR" OLLAMA_NUM_PARALLEL=1 OLLAMA_MAX_LOADED_MODELS=1 \
    nohup setsid "$OLLAMA_BIN" serve >> "$OLLAMA_LOG" 2>&1 < /dev/null 9>&- &
  printf '%s\n' "$!" > "$OLLAMA_PID_FILE"
fi
for _ in $(seq 1 60); do http_ok "$OLLAMA_URL/api/version" && break; sleep 1; done
http_ok "$OLLAMA_URL/api/version" || { safe_tail "$OLLAMA_LOG"; false; }

step "qwen3:8b 로드"
ollama_has_model || { fail_step "$SEAT_MODEL 이 $ROOT/ollama-models 에 없음 (install-persistent.sh)"; false; }
if ! ollama_has_loaded; then
  curl -fsS -m 180 -o /dev/null "$OLLAMA_URL/api/generate" \
    -H 'Content-Type: application/json' -d "{\"model\":\"$SEAT_MODEL\",\"keep_alive\":\"5m\"}"
fi
ollama_has_loaded || { fail_step "$SEAT_MODEL 이 GPU 에 올라가지 않음"; safe_tail "$OLLAMA_LOG"; false; }
say "$SEAT_MODEL 로드됨"

# 5. seat 전용 relay (NPC 대화 · 목소리 작업은 받지 않음)
step "relay 시작 (seat 전용)"
if [ "$(count_of "$RELAY_PATTERN")" -gt 0 ]; then
  say "relay 이미 실행 중 (pid $(pids_of "$RELAY_PATTERN" | tr '\n' ' ')) — 새로 띄우지 않음"
else
  NPC_RELAY_OLLAMA="$OLLAMA_URL" NPC_RELAY_NAME=runpod-car \
    nohup setsid "$RELAY_PYTHON" -u "$DEPLOY/relay_launch.py" --relay "$ROOT/relay/npc-relay/relay.py" \
      --public-env "$PUBLIC_ENV" --secret-env "$SECRET_ENV" --state "$RELAY_STATE" \
      >> "$RELAY_LOG" 2>&1 < /dev/null 9>&- &
  printf '%s\n' "$!" > "$RELAY_PID_FILE"
fi

# 6. 준비 완료 기다리기
step "worker 준비 (protocol=3) · relay seat-readiness 기다림"
while [ "$(remaining)" -gt 0 ]; do
  [ "$(count_of "$WORKER_PATTERN")" -gt 0 ] || { fail_step "worker 프로세스가 끝남"; safe_tail "$WORKER_LOG"; false; }
  [ "$(count_of "$RELAY_PATTERN")" -gt 0 ] || { fail_step "relay 프로세스가 끝남"; safe_tail "$RELAY_LOG"; false; }
  if worker_initialized && relay_seat_ready; then break; fi
  sleep 3
done
worker_initialized || { fail_step "worker 가 ${START_TIMEOUT}s 안에 준비되지 않음"; safe_tail "$WORKER_LOG"; false; }
relay_seat_ready || { fail_step "relay 가 ${START_TIMEOUT}s 안에 seat-readiness 를 보내지 못함"; safe_tail "$RELAY_LOG"; false; }

trap - ERR
STEP="완료"
echo
echo "===== start-all 요약 (${SECONDS}s) ====="
echo "worker : $(worker_initialized_line | sed 's/^.*\(worker initialized\)/\1/')"
echo "relay  : seat-readiness true ($(cut -d ' ' -f 1 "$RELAY_STATE" | xargs -I{} date -u -d @{} +%H:%M:%SZ 2>/dev/null || true) 서버 204)"
echo "ollama : $SEAT_MODEL 로드됨"
echo "GPU    : $(gpu_memory_line)"
echo "프로세스:"
process_report
echo "운영 서버 로그 확인: 'NPC 릴레이 연결됨: runpod-car-.... kind=seat' · worker presence"
