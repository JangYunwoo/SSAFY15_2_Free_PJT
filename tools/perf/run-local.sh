#!/usr/bin/env bash
# ============================================================
#  로컬 부하 테스트 한 판: 빈 DB로 백엔드 jar 를 띄우고 loadtest.mjs 를 돌린 뒤 내린다.
#
#  같은 환경에서 전·후를 비교하려고 매번 DB 를 새로 만든다 (앞 판의 데이터가 뒤 판을 느리게 하지 않게).
#  개발 DB(seoulisland)는 건드리지 않는다. 측정용 DB(seoulisland_perf)와 버킷(seoulisland-perf)만 쓴다.
#
#  사용법:  tools/perf/run-local.sh <jar> <label> <users> <duration초> <poll:fixed|adaptive> [결과 디렉터리]
#  전제:    docker compose 의 postgres · objectstorage 가 떠 있고, 루트 .env 에 DB_PASSWORD 가 있다.
# ============================================================
set -euo pipefail

JAR=$1; LABEL=$2; USERS=$3; DURATION=$4; POLL=${5:-fixed}; OUT_DIR=${6:-tools/perf/results}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PORT=${PERF_PORT:-18080}
PG=${PERF_PG_CONTAINER:-seoulisland-postgres}
PERF_DB=seoulisland_perf
BUCKET=seoulisland-perf
WORKERS=${PERF_WORKERS:-4}
# 가상 사용자가 모두 같은 IP(127.0.0.1)라 로그인 전 가입·로그인이 IP 하나의 쓰기 상한(분당 60)에 걸린다.
# 실제 사용자는 IP 가 다르므로 측정에서는 쓰기 상한을 올린다. 전·후 측정에 같은 값을 쓴다.

# .env 는 비밀값이 있어 화면에 찍지 않는다
ENV_FILE=${PERF_ENV_FILE:-$ROOT/.env}
DB_PASSWORD=$(grep '^DB_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)
STORAGE_ACCESS_KEY=$(grep '^STORAGE_ACCESS_KEY=' "$ENV_FILE" | cut -d= -f2- || true)
STORAGE_SECRET_KEY=$(grep '^STORAGE_SECRET_KEY=' "$ENV_FILE" | cut -d= -f2- || true)
WORKER_SECRET=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")

mkdir -p "$OUT_DIR"
docker exec "$PG" psql -q -U seoulisland -d postgres -c "DROP DATABASE IF EXISTS $PERF_DB WITH (FORCE)" >/dev/null
docker exec "$PG" psql -q -U seoulisland -d postgres -c "CREATE DATABASE $PERF_DB" >/dev/null
curl -sS -o /dev/null -X PUT "http://localhost:9000/$BUCKET" || true

LOG="$OUT_DIR/$LABEL.server.log"
DB_URL="jdbc:postgresql://localhost:5432/$PERF_DB" DB_USERNAME=seoulisland DB_PASSWORD="$DB_PASSWORD" \
STORAGE_BUCKET=$BUCKET STORAGE_ACCESS_KEY="$STORAGE_ACCESS_KEY" STORAGE_SECRET_KEY="$STORAGE_SECRET_KEY" \
WORKER_CREDENTIALS="perf-worker:$WORKER_SECRET" SERVER_PORT=$PORT \
ISLAND_MAX_PLAYERS=200 SPRING_PROFILES_ACTIVE=prod RATE_LIMIT_MAX_REQUESTS=${PERF_RATE_LIMIT:-1000} \
  java -Xmx1g -jar "$JAR" >"$LOG" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null; wait $PID 2>/dev/null || true' EXIT

for _ in $(seq 1 90); do
  curl -sf "http://localhost:$PORT/actuator/health" >/dev/null 2>&1 && break
  sleep 1
done
curl -sf "http://localhost:$PORT/actuator/health" >/dev/null || { echo "백엔드가 뜨지 않았습니다: $LOG"; exit 1; }

# 같은 기계에서 다른 일(다른 테스트 컨테이너 등)이 돌면 숫자가 흔들린다. 측정 전·후 컨테이너 수를 남긴다.
OTHER_BEFORE=$(docker ps -q | wc -l)
node "$ROOT/tools/perf/loadtest.mjs" --base "http://localhost:$PORT" --users "$USERS" --duration "$DURATION" \
  --workers "$WORKERS" --glb-cache "${PERF_GLB_CACHE:-off}" --worker-id perf-worker --worker-secret "$WORKER_SECRET" --poll "$POLL" \
  --pg-container "$PG" --pg-db $PERF_DB --label "$LABEL" --out "$OUT_DIR/$LABEL.json" >"$OUT_DIR/$LABEL.stdout" 2>&1
OTHER_AFTER=$(docker ps -q | wc -l)
echo "containers_before=$OTHER_BEFORE containers_after=$OTHER_AFTER" >"$OUT_DIR/$LABEL.noise"
tail -n 5 "$OUT_DIR/$LABEL.stdout"
