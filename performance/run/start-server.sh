#!/usr/bin/env bash
# ============================================================
#  k6 측정용 백엔드 한 대 띄우기 (로컬 전용).
#
#  개발 DB(seoulisland) · 개발 서버(8080) · 운영 서버는 건드리지 않는다.
#  측정 전용 DB(seoulisland_k6) · 버킷(seoulisland-k6) · 포트 18080 만 쓴다.
#  (tools/perf/run-realtime.sh 와 같은 격리 방식 — DB 이름만 따로 쓴다)
#
#  사용법:  performance/run/start-server.sh <jar> [label]
#           PERF_FRESH_DB=0 이면 DB 를 새로 만들지 않고 이어 쓴다 (기본 1 = 새로 만든다)
#  전제:    docker compose 의 postgres · objectstorage 가 떠 있고, 루트 .env 에 DB_PASSWORD 가 있다.
#  끄기:    performance/run/stop-server.sh
# ============================================================
set -euo pipefail

JAR=$1; LABEL=${2:-server}
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
PORT=${PERF_PORT:-18080}
PG=${PERF_PG_CONTAINER:-seoulisland-postgres}
PERF_DB=${PERF_DB:-seoulisland_k6}
BUCKET=seoulisland-k6
STATE="$HERE/.state"; mkdir -p "$STATE"
LOG_DIR=${PERF_LOG_DIR:-$ROOT/performance/results/_server}; mkdir -p "$LOG_DIR"

case "$PERF_DB" in seoulisland_k6*) ;; *) echo "측정 DB 이름은 seoulisland_k6 로 시작해야 합니다 (개발 DB 보호)"; exit 1;; esac
if curl -sf "http://localhost:$PORT/actuator/health" >/dev/null 2>&1; then
  echo "포트 $PORT 에 이미 서버가 있습니다. stop-server.sh 로 내리거나 PERF_PORT 를 바꾸세요"; exit 1
fi

# .env 는 비밀값이 있어 화면에 찍지 않는다
ENV_FILE=${PERF_ENV_FILE:-$ROOT/.env}
DB_PASSWORD=$(grep '^DB_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)
STORAGE_ACCESS_KEY=$(grep '^STORAGE_ACCESS_KEY=' "$ENV_FILE" | cut -d= -f2- || true)
STORAGE_SECRET_KEY=$(grep '^STORAGE_SECRET_KEY=' "$ENV_FILE" | cut -d= -f2- || true)
SECRET=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")

if [ "${PERF_FRESH_DB:-1}" = "1" ]; then
  docker exec "$PG" psql -q -U seoulisland -d postgres -c "DROP DATABASE IF EXISTS $PERF_DB WITH (FORCE)" >/dev/null
  docker exec "$PG" psql -q -U seoulisland -d postgres -c "CREATE DATABASE $PERF_DB" >/dev/null
fi
curl -sS -o /dev/null -X PUT "http://localhost:9000/$BUCKET" || true

LOG="$LOG_DIR/$LABEL.server.log"
# RATE_LIMIT_MAX_REQUESTS: 가상 사용자가 모두 127.0.0.1 이라 로그인 전 가입·로그인이 IP 하나의 쓰기 상한(분당 60)에 걸린다.
#   실제 사용자는 IP 가 다르므로 측정에서만 올린다. 전·후 측정에 같은 값을 쓴다.
# NPC_MODE: 기본 off(LLM 호출 없음). AI 측정 때만 PERF_NPC_MODE 로 바꾼다.
DB_URL="jdbc:postgresql://localhost:5432/$PERF_DB" DB_USERNAME=seoulisland DB_PASSWORD="$DB_PASSWORD" \
STORAGE_BUCKET=$BUCKET STORAGE_ACCESS_KEY="$STORAGE_ACCESS_KEY" STORAGE_SECRET_KEY="$STORAGE_SECRET_KEY" \
WORKER_CREDENTIALS="perf-worker:$SECRET" SERVER_PORT=$PORT \
ANALYTICS_ACTOR_SECRET="perf-analytics-$SECRET" ISLAND_RESUME_SECRET="perf-island-$SECRET" \
ISLAND_MAX_PLAYERS=${PERF_ISLAND_MAX:-200} SPRING_PROFILES_ACTIVE=prod \
RATE_LIMIT_MAX_REQUESTS=${PERF_RATE_LIMIT:-5000} \
  nohup java ${PERF_HEAP:--Xmx1g} ${PERF_JAVA_OPTS:-} -jar "$JAR" >"$LOG" 2>&1 &
PID=$!
echo "$PID" >"$STATE/server.pid"

for _ in $(seq 1 150); do
  curl -sf "http://localhost:$PORT/actuator/health" >/dev/null 2>&1 && break
  kill -0 $PID 2>/dev/null || { echo "백엔드가 기동 중 멈췄습니다: $LOG"; exit 1; }
  sleep 1
done
curl -sf "http://localhost:$PORT/actuator/health" >/dev/null || { echo "백엔드가 뜨지 않았습니다: $LOG"; exit 1; }
echo "측정 서버 준비: http://localhost:$PORT (pid $PID, db $PERF_DB, log $LOG)"
