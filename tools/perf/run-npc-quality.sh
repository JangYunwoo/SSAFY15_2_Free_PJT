#!/usr/bin/env bash
# ============================================================
#  NPC 행동 품질 한 판 (문종빈/1108/4 중단계 4-2): 빈 측정 DB 로 백엔드 jar 를 띄우고 npc-quality.mjs 를 돌린 뒤 내린다.
#  서버 기동 방식은 run-realtime.sh 와 같다 (측정 DB seoulisland_perf · 포트 18080 · 개발 DB 안 건드림).
#
#  사용법:  tools/perf/run-npc-quality.sh <jar> <label> <에이전트 수> <워밍업초> <측정초> <결과 디렉터리>
#  예:      tools/perf/run-npc-quality.sh /tmp/s.jar npc-30-r1 30 300 900 docs/perf/results/agent-society-2026-11-08/agent-eval
# ============================================================
set -euo pipefail

JAR=$1; LABEL=$2; AGENTS=$3; WARMUP=$4; DURATION=$5; OUT_DIR=$6
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
SEED=${SOCIETY_SEED:-20261109}
PORT=${PERF_PORT:-18080}
PG=${PERF_PG_CONTAINER:-seoulisland-postgres}
PERF_DB=seoulisland_perf
BUCKET=seoulisland-perf
ENV_FILE=${PERF_ENV_FILE:-$ROOT/.env}
DB_PASSWORD=$(grep '^DB_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)
STORAGE_ACCESS_KEY=$(grep '^STORAGE_ACCESS_KEY=' "$ENV_FILE" | cut -d= -f2- || true)
STORAGE_SECRET_KEY=$(grep '^STORAGE_SECRET_KEY=' "$ENV_FILE" | cut -d= -f2- || true)
SECRET=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")

if curl -sf "http://localhost:$PORT/actuator/health" >/dev/null 2>&1; then
  echo "포트 $PORT 에 이미 서버가 있습니다"; exit 1
fi
mkdir -p "$OUT_DIR"
docker exec "$PG" psql -q -U seoulisland -d postgres -c "DROP DATABASE IF EXISTS $PERF_DB WITH (FORCE)" >/dev/null
docker exec "$PG" psql -q -U seoulisland -d postgres -c "CREATE DATABASE $PERF_DB" >/dev/null
curl -sS -o /dev/null -X PUT "http://localhost:9000/$BUCKET" || true

LOG=${SOCIETY_LOG_DIR:-$OUT_DIR}/$LABEL.server.log
mkdir -p "$(dirname "$LOG")"
DB_URL="jdbc:postgresql://localhost:5432/$PERF_DB" DB_USERNAME=seoulisland DB_PASSWORD="$DB_PASSWORD" \
STORAGE_BUCKET=$BUCKET STORAGE_ACCESS_KEY="$STORAGE_ACCESS_KEY" STORAGE_SECRET_KEY="$STORAGE_SECRET_KEY" \
WORKER_CREDENTIALS="perf-worker:$SECRET" SERVER_PORT=$PORT ANALYTICS_ACTOR_SECRET="perf-analytics-$SECRET" ISLAND_RESUME_SECRET="perf-island-$SECRET" \
ISLAND_MAX_PLAYERS=${PERF_ISLAND_MAX:-200} SPRING_PROFILES_ACTIVE=prod RATE_LIMIT_MAX_REQUESTS=${PERF_RATE_LIMIT:-1000} \
  java -Xmx1g ${PERF_JAVA_OPTS:-} -jar "$JAR" >"$LOG" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null; wait $PID 2>/dev/null || true' EXIT

for _ in $(seq 1 120); do
  curl -sf "http://localhost:$PORT/actuator/health" >/dev/null 2>&1 && break
  kill -0 $PID 2>/dev/null || { echo "백엔드가 기동 중 멈췄습니다: $LOG"; exit 1; }
  sleep 1
done
curl -sf "http://localhost:$PORT/actuator/health" >/dev/null || { echo "백엔드가 뜨지 않았습니다: $LOG"; exit 1; }

node "$ROOT/tools/perf/npc-quality.mjs" --base "http://localhost:$PORT" --agents "$AGENTS" --seed "$SEED" --warmup "$WARMUP" --duration "$DURATION" \
  --out "$OUT_DIR/$LABEL.json" --runner-log "${SOCIETY_LOG_DIR:-$OUT_DIR}/$LABEL.runner.log" | tail -n 40
