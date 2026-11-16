#!/usr/bin/env bash
# start-all.sh / stop-all.sh 시험 (Linux, GPU · 운영 서버 없이 가짜 프로세스로).
#   bash deploy/runpod-car/tests/test-start-stop.sh
# 확인: 정상 기동 요약 · 재실행 중복 없음 · 정상 종료 · worker 기동 실패 단계 표시 · 종료 시간 초과는 실패 · 인증 없음 실패
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DEPLOY="$(cd "$HERE/.." && pwd)"
REPO="$(cd "$DEPLOY/../.." && pwd)"
FAKES="$HERE/fakes.py"
T=$(mktemp -d)
pass=0; failed=0
ok() { echo "ok   - $1"; pass=$((pass + 1)); }
bad() { echo "FAIL - $1"; failed=$((failed + 1)); }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }

free_port() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])'; }
export FAKE_OLLAMA_PORT=$(free_port) FAKE_BACKEND_PORT=$(free_port) NPC_RELAY_LOCK_PORT=$(free_port)
export FAKE_BACKEND_LOG="$T/backend.log" FAKE_WORKER_ID=test-car-worker
export FAKE_WORKER_SECRET=TESTsecretVALUE0123456789abcdefghijklmnopqrstuvwxyz_-AB
export SEOULISLAND_CAR_ROOT="$T/root" SEOULISLAND_CAR_RT="$T/rt" SEOULISLAND_SECRET_DIR="$T/secret"
export SEOULISLAND_DEPLOY_DIR="$DEPLOY" SEOULISLAND_RP_ENVIRONMENT="$T/no-rp-environment"
export OLLAMA_HOST_ADDR="127.0.0.1:$FAKE_OLLAMA_PORT" OLLAMA_BIN="$T/bin/ollama" SKIP_RESTORE=1
export WORKER_LAUNCH="python3 $FAKES worker -m seoulisland_worker" FAKE_JOB_RELEASE="$T/job-done"
export WORKER_PATTERN="worker -m seoulisland_worker" OLLAMA_PATTERN="$FAKES ollama (serve|runner)"
export START_TIMEOUT=60 WORKER_STOP_TIMEOUT=20 OTHER_STOP_TIMEOUT=10

mkdir -p "$T/root/config" "$T/root/relay/npc-relay" "$T/bin"
cp "$REPO/npc-relay/relay.py" "$T/root/relay/npc-relay/relay.py"
printf 'BACKEND_URL=http://127.0.0.1:%s/api\nWORKER_ID=%s\n' "$FAKE_BACKEND_PORT" "$FAKE_WORKER_ID" > "$T/root/config/worker-public.env"
printf '#!/bin/sh\nexec python3 %s ollama "$@"\n' "$FAKES" > "$T/bin/ollama"; chmod +x "$T/bin/ollama"
python3 "$FAKES" backend & BACKEND=$!

cleanup() {
  touch "$FAKE_JOB_RELEASE"
  WORKER_STOP_TIMEOUT=10 bash "$DEPLOY/stop-all.sh" >/dev/null 2>&1
  kill "$BACKEND" 2>/dev/null
  pkill -f -- "$FAKES" 2>/dev/null
  rm -rf "$T"
}
trap cleanup EXIT
count() { pgrep -f -- "$1" | wc -l | tr -d ' '; }

# 1. 정상 기동
out=$(WORKER_SECRET="$FAKE_WORKER_SECRET" bash "$DEPLOY/start-all.sh" 2>&1); code=$?
check "start-all 성공" '[ $code -eq 0 ]'
check "요약에 worker protocol=3" 'grep -q "worker initialized: .*protocol=3" <<<"$out"'
check "요약에 relay seat-readiness" 'grep -q "seat-readiness true" <<<"$out"'
check "비밀값이 출력에 없음" '! grep -qF "$FAKE_WORKER_SECRET" <<<"$out"'
check "worker.env mode 600" '[ "$(stat -c %a "$T/secret/worker.env")" = 600 ]'
check "relay 가 전용 credential 로 seat-readiness 보냄" 'grep -q "seat-readiness auth=ok relay=runpod-car-.*\"ready\": true" "$FAKE_BACKEND_LOG"'
check "relay 는 seat 만 claim" 'grep "/claim auth=ok" "$FAKE_BACKEND_LOG" | grep -q "\"kinds\": \[\"seat\"\]" && ! grep "/claim" "$FAKE_BACKEND_LOG" | grep -qE "\"(chat|stt|tts|embed|plan)\""'
check "프로세스 1/1/1" '[ "$(count "$WORKER_PATTERN")" = 1 ] && [ "$(count relay_launch.py)" = 1 ] && [ "$(count "$FAKES ollama serve")" = 1 ]'

# 2. 재실행 → 중복 없음
out=$(WORKER_SECRET="$FAKE_WORKER_SECRET" bash "$DEPLOY/start-all.sh" 2>&1); code=$?
check "재실행 성공" '[ $code -eq 0 ]'
check "재실행은 새로 띄우지 않음" 'grep -q "worker 이미 실행 중" <<<"$out" && grep -q "relay 이미 실행 중" <<<"$out" && grep -q "Ollama 이미 응답 중" <<<"$out"'
check "재실행 뒤에도 1/1/1" '[ "$(count "$WORKER_PATTERN")" = 1 ] && [ "$(count relay_launch.py)" = 1 ] && [ "$(count "$FAKES ollama serve")" = 1 ]'

# 3. 진행 중 작업이 안 끝나면 stop-all 은 실패(3)이고 relay · Ollama 를 건드리지 않는다
rm -f "$FAKE_JOB_RELEASE"
out=$(WORKER_STOP_TIMEOUT=3 bash "$DEPLOY/stop-all.sh" 2>&1); code=$?
check "종료 시간 초과는 exit 3" '[ $code -eq 3 ]'
check "시간 초과 안내" 'grep -q "Pod 를 Stop 하지 마세요" <<<"$out"'
check "시간 초과 때 worker 강제 종료 안 함" '[ "$(count "$WORKER_PATTERN")" = 1 ]'
check "시간 초과 때 relay · Ollama 유지" '[ "$(count relay_launch.py)" = 1 ] && [ "$(count "$FAKES ollama serve")" = 1 ]'

# 4. 작업이 끝나면 정상 종료
touch "$FAKE_JOB_RELEASE"
out=$(bash "$DEPLOY/stop-all.sh" 2>&1); code=$?
check "stop-all 성공" '[ $code -eq 0 ]'
check "worker 가 진행 중 작업을 끝내고 종료" 'grep -q "worker stopped" "$T/root/reports/worker.log"'
check "관리 대상 프로세스 0" '[ "$(count "$WORKER_PATTERN")" = 0 ] && [ "$(count relay_launch.py)" = 0 ] && [ "$(count "$FAKES ollama")" = 0 ]'
out=$(bash "$DEPLOY/stop-all.sh" 2>&1); code=$?
check "이미 꺼진 상태의 stop-all 도 성공" '[ $code -eq 0 ] && grep -q "worker 없음" <<<"$out"'

# 5. worker 기동 실패 → 단계 · 남은 프로세스 표시
out=$(WORKER_SECRET="$FAKE_WORKER_SECRET" FAKE_WORKER_MODE=crash bash "$DEPLOY/start-all.sh" 2>&1); code=$?
check "worker 실패 시 start-all 실패" '[ $code -ne 0 ]'
check "실패 단계 표시" 'grep -q "실패: worker 프로세스가 끝남" <<<"$out" && grep -q "단계 .worker 준비" <<<"$out"'
check "남은 프로세스 표시" 'grep -q "남아 있는 관리 대상 프로세스" <<<"$out" && grep -q "worker load failed" <<<"$out"'
bash "$DEPLOY/stop-all.sh" >/dev/null 2>&1

# 6. Pod env 에 Secret 이 없으면 인증 단계에서 멈춘다
rm -rf "$T/secret"
out=$(env -u WORKER_SECRET bash "$DEPLOY/start-all.sh" 2>&1); code=$?
check "Secret 없음 → 실패" '[ $code -ne 0 ] && grep -q "단계 .인증 파일 복원" <<<"$out"'
check "Secret 없음 → 아무것도 안 띄움" '[ "$(count "$WORKER_PATTERN")" = 0 ] && [ "$(count relay_launch.py)" = 0 ]'

echo "passed=$pass failed=$failed"
[ "$failed" -eq 0 ]
