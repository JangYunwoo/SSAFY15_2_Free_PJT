#!/usr/bin/env bash
# k6 측정용 백엔드 내리기. start-server.sh 가 남긴 pid 만 끈다.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
PID_FILE="$HERE/.state/server.pid"
[ -f "$PID_FILE" ] || { echo "켜 둔 측정 서버가 없습니다"; exit 0; }
PID=$(cat "$PID_FILE")
kill "$PID" 2>/dev/null || true
for _ in $(seq 1 30); do kill -0 "$PID" 2>/dev/null || break; sleep 1; done
kill -9 "$PID" 2>/dev/null || true
rm -f "$PID_FILE"
echo "측정 서버 종료 (pid $PID)"
