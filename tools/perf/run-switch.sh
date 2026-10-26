#!/usr/bin/env bash
# ============================================================
#  E 접속 폭주 + 배포 전환 흉내 한 판 (서버 다듬기 S12): 같은 jar 를 두 포트(18080 · 18081)에 띄운다.
#  같은 측정 DB(세션 공유) · 같은 ISLAND_RESUME_SECRET. 부하 도구가 --switch-at 초에 첫 서버만 정상 종료(/actuator/shutdown,
#  측정에서만 연다)하면 섬이 모두에게 {t:reconnect,in} 을 보내고, 봇은 in ms 뒤 둘째 서버로 resume:true 로 다시 붙는다.
#
#  개발 DB(seoulisland) · 개발 서버(8080) 는 건드리지 않는다.
#  사용법:  tools/perf/run-switch.sh <jar> <label> <users> <duration초> <결과 디렉터리> [loadtest 추가 옵션...]
#  예:      tools/perf/run-switch.sh /tmp/s12.jar S12-E-100 100 180 docs/perf/results/s12 --burst 30 --switch-at 100 --proto v2 --spread clusters
# ============================================================
set -euo pipefail

JAR=$1; LABEL=$2; USERS=$3; DURATION=$4; OUT_DIR=$5; shift 5
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PORT=${PERF_PORT:-18080}
PORT2=${PERF_PORT2:-18081}
PG=${PERF_PG_CONTAINER:-seoulisland-postgres}
PERF_DB=seoulisland_perf
BUCKET=seoulisland-perf

ENV_FILE=${PERF_ENV_FILE:-$ROOT/.env}
DB_PASSWORD=$(grep '^DB_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)
STORAGE_ACCESS_KEY=$(grep '^STORAGE_ACCESS_KEY=' "$ENV_FILE" | cut -d= -f2- || true)
STORAGE_SECRET_KEY=$(grep '^STORAGE_SECRET_KEY=' "$ENV_FILE" | cut -d= -f2- || true)
SECRET=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")

for P in $PORT $PORT2; do
  if curl -sf "http://localhost:$P/actuator/health" >/dev/null 2>&1; then
    echo "포트 $P 에 이미 서버가 있습니다"; exit 1
  fi
done

mkdir -p "$OUT_DIR"
docker exec "$PG" psql -q -U seoulisland -d postgres -c "DROP DATABASE IF EXISTS $PERF_DB WITH (FORCE)" >/dev/null
docker exec "$PG" psql -q -U seoulisland -d postgres -c "CREATE DATABASE $PERF_DB" >/dev/null
curl -sS -o /dev/null -X PUT "http://localhost:9000/$BUCKET" || true

start() { # <port> <log> <extra env...>
  local port=$1 log=$2; shift 2
  env DB_URL="jdbc:postgresql://localhost:5432/$PERF_DB" DB_USERNAME=seoulisland DB_PASSWORD="$DB_PASSWORD" \
    STORAGE_BUCKET=$BUCKET STORAGE_ACCESS_KEY="$STORAGE_ACCESS_KEY" STORAGE_SECRET_KEY="$STORAGE_SECRET_KEY" \
    WORKER_CREDENTIALS="perf-worker:$SECRET" SERVER_PORT=$port ANALYTICS_ACTOR_SECRET="perf-analytics-$SECRET" ISLAND_RESUME_SECRET="perf-island-$SECRET" \
    ISLAND_MAX_PLAYERS=${PERF_ISLAND_MAX:-200} SPRING_PROFILES_ACTIVE=prod RATE_LIMIT_MAX_REQUESTS=${PERF_RATE_LIMIT:-1000} "$@" \
    java -Xmx1g -jar "$JAR" >"$log" 2>&1 &
}
wait_up() { # <port> <pid> <log>
  for _ in $(seq 1 120); do
    curl -sf "http://localhost:$1/actuator/health" >/dev/null 2>&1 && return 0
    kill -0 "$2" 2>/dev/null || { echo "백엔드가 기동 중 멈췄습니다: $3"; exit 1; }
    sleep 1
  done
  echo "백엔드가 뜨지 않았습니다: $3"; exit 1
}

LOG1="$OUT_DIR/$LABEL.server1.log"; LOG2="$OUT_DIR/$LABEL.server2.log"
# 첫 서버가 Flyway 를 끝낸 뒤 둘째를 띄운다 (같은 DB 에 마이그레이션이 겹치지 않게)
start $PORT "$LOG1" MANAGEMENT_ENDPOINTS_WEB_EXPOSURE_INCLUDE=health,metrics,info,shutdown MANAGEMENT_ENDPOINT_SHUTDOWN_ACCESS=unrestricted
PID1=$!
trap 'kill $PID1 ${PID2:-} 2>/dev/null; wait $PID1 ${PID2:-} 2>/dev/null || true' EXIT
wait_up $PORT $PID1 "$LOG1"
start $PORT2 "$LOG2"
PID2=$!
wait_up $PORT2 $PID2 "$LOG2"

node "$ROOT/tools/perf/loadtest.mjs" --base "http://localhost:$PORT" --base2 "http://localhost:$PORT2" --scenario E --users "$USERS" --duration "$DURATION" \
  --label "$LABEL" --out "$OUT_DIR/$LABEL.json" "$@" >"$OUT_DIR/$LABEL.stdout" 2>&1
echo "server1_exited=$(kill -0 $PID1 2>/dev/null && echo no || echo yes)" >"$OUT_DIR/$LABEL.noise"
grep -E '섬 종료|Graceful|정상 종료' "$LOG1" | tail -n 5 >>"$OUT_DIR/$LABEL.noise" || true
tail -n 3 "$OUT_DIR/$LABEL.stdout"
