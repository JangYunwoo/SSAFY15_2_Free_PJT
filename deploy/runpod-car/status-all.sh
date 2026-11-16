#!/usr/bin/env bash
# 읽기 전용 상태 보기. 아무것도 시작 · 종료하지 않는다.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
echo "프로세스:"
process_report
if worker_initialized; then echo "worker : 준비됨 — $(worker_initialized_line | sed 's/^.*\(worker initialized\)/\1/')"; else echo "worker : 준비 안 됨"; fi
if relay_seat_ready; then echo "relay  : seat-readiness true (35초 안)"; else echo "relay  : seat-readiness 없음"; fi
if ollama_has_loaded; then echo "ollama : $SEAT_MODEL GPU 에 있음"; elif http_ok "$OLLAMA_URL/api/version"; then echo "ollama : 응답 중, $SEAT_MODEL 내려가 있음 (다음 채팅 때 relay 가 다시 올림)"; else echo "ollama : 응답 없음"; fi
echo "GPU    : $(gpu_memory_line)"
