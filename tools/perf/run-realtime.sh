#!/usr/bin/env bash
# ============================================================
#  실시간 시나리오 한 판 (서버 다듬기 S0): 빈 측정 DB 로 백엔드 jar 를 띄우고 loadtest.mjs --scenario 를 돌린 뒤 내린다.
#
#  개발 DB(seoulisland) · 개발 서버(8080) 는 건드리지 않는다. 측정용 DB(seoulisland_perf) · 포트 18080 만 쓴다.
#
#  사용법:  tools/perf/run-realtime.sh <jar> <label> <scenario A|C|D|F> <users> <duration초> <결과 디렉터리> [loadtest 추가 옵션...]
#  예:      tools/perf/run-realtime.sh /tmp/s0.jar S0-A-100 A 100 150 docs/perf/results --moving 1
#  전제:    docker compose 의 postgres · objectstorage 가 떠 있고, 루트 .env 에 DB_PASSWORD 가 있다.
#  섬 정원:  PERF_ISLAND_MAX (기본 200 — 측정에서만. 운영 기본값은 100)
# ============================================================
set -euo pipefail

JAR=$1; LABEL=$2; SCEN=$3; USERS=$4; DURATION=$5; OUT_DIR=$6; shift 6
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PORT=${PERF_PORT:-18080}
PG=${PERF_PG_CONTAINER:-seoulisland-postgres}
PERF_DB=seoulisland_perf
BUCKET=seoulisland-perf

ENV_FILE=${PERF_ENV_FILE:-$ROOT/.env}
DB_PASSWORD=$(grep '^DB_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)
STORAGE_ACCESS_KEY=$(grep '^STORAGE_ACCESS_KEY=' "$ENV_FILE" | cut -d= -f2- || true)
STORAGE_SECRET_KEY=$(grep '^STORAGE_SECRET_KEY=' "$ENV_FILE" | cut -d= -f2- || true)
WORKER_SECRET=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")

if curl -sf "http://localhost:$PORT/actuator/health" >/dev/null 2>&1; then
  echo "포트 $PORT 에 이미 서버가 있습니다. 측정용 포트를 비우거나 PERF_PORT 를 바꾸세요"; exit 1
fi

mkdir -p "$OUT_DIR"
docker exec "$PG" psql -q -U seoulisland -d postgres -c "DROP DATABASE IF EXISTS $PERF_DB WITH (FORCE)" >/dev/null
docker exec "$PG" psql -q -U seoulisland -d postgres -c "CREATE DATABASE $PERF_DB" >/dev/null
curl -sS -o /dev/null -X PUT "http://localhost:9000/$BUCKET" || true

LOG="$OUT_DIR/$LABEL.server.log"
DB_URL="jdbc:postgresql://localhost:5432/$PERF_DB" DB_USERNAME=seoulisland DB_PASSWORD="$DB_PASSWORD" \
STORAGE_BUCKET=$BUCKET STORAGE_ACCESS_KEY="$STORAGE_ACCESS_KEY" STORAGE_SECRET_KEY="$STORAGE_SECRET_KEY" \
WORKER_CREDENTIALS="perf-worker:$WORKER_SECRET" SERVER_PORT=$PORT ANALYTICS_ACTOR_SECRET="perf-analytics-$WORKER_SECRET" ISLAND_RESUME_SECRET="perf-island-$WORKER_SECRET" \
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

OTHER_BEFORE=$(docker ps -q | wc -l)
node "$ROOT/tools/perf/loadtest.mjs" --base "http://localhost:$PORT" --scenario "$SCEN" --users "$USERS" --duration "$DURATION" \
  --label "$LABEL" --out "$OUT_DIR/$LABEL.json" --md "$OUT_DIR/realtime-rows.md" "$@" >"$OUT_DIR/$LABEL.stdout" 2>&1
OTHER_AFTER=$(docker ps -q | wc -l)
echo "containers_before=$OTHER_BEFORE containers_after=$OTHER_AFTER" >"$OUT_DIR/$LABEL.noise"
tail -n 3 "$OUT_DIR/$LABEL.stdout"
