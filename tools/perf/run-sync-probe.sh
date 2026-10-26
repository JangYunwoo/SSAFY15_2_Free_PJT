#!/usr/bin/env bash
# ============================================================
#  섬 동기화 확인 (1025 TODO 15번): 빈 측정 DB 로 백엔드 jar 를 띄우고 sync-probe.mjs 를 v3 · v2 · v1 로 한 번씩 돌린 뒤 내린다.
#  run-realtime.sh 와 같은 준비 (측정용 DB seoulisland_perf · 포트 18080, 개발 DB · 8080 은 안 건드림).
#
#  사용법:  tools/perf/run-sync-probe.sh <jar> <결과 디렉터리> [sync-probe 추가 옵션...]
#  예:      tools/perf/run-sync-probe.sh /tmp/s13.jar docs/perf/results/sync --seconds 20
# ============================================================
set -euo pipefail

JAR=$1; OUT_DIR=$2; shift 2; LABEL=sync-probe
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
ISLAND_MAX_PLAYERS=${PERF_ISLAND_MAX:-200} SPRING_PROFILES_ACTIVE=prod RATE_LIMIT_MAX_REQUESTS=${PERF_RATE_LIMIT:-1000}   java -Xmx1g -jar "$JAR" >"$LOG" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null; wait $PID 2>/dev/null || true' EXIT

for _ in $(seq 1 120); do
  curl -sf "http://localhost:$PORT/actuator/health" >/dev/null 2>&1 && break
  kill -0 $PID 2>/dev/null || { echo "백엔드가 기동 중 멈췄습니다: $LOG"; exit 1; }
  sleep 1
done
curl -sf "http://localhost:$PORT/actuator/health" >/dev/null || { echo "백엔드가 뜨지 않았습니다: $LOG"; exit 1; }

RC=0
for P in ${PERF_PROTOS:-v3 v2 v1}; do
  node "$ROOT/tools/perf/sync-probe.mjs" --base "http://localhost:$PORT" --proto $P --out "$OUT_DIR/sync-$P.json" "$@" >"$OUT_DIR/sync-$P.stdout" 2>&1 || RC=1
  echo "$P: $(node -e "const r=require(process.argv[1]);console.log(r.pass?'통과':'실패', Object.entries(r.checks).map(([k,v])=>k+(v.ok?' ✓':' ✗')).join(' · '))" "$OUT_DIR/sync-$P.json")"
done
exit $RC
