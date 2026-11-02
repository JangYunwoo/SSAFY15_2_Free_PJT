#!/usr/bin/env bash
# ============================================================
#  섬 동기화 확인: 측정용 백엔드 jar 를 띄우고 sync-probe.mjs 를 돌린 뒤 내린다. 개발 DB · 8080 · 개발 서버는 안 건드림.
#
#  사용법:  tools/perf/run-sync-probe.sh <jar> <결과 디렉터리> [sync-probe 추가 옵션...]
#
#  PERF_SCENARIO=basic (기본, 1025 TODO 15번): v3 · v2 · v1 로 한 번씩 basic 확인
#  PERF_SCENARIO=netem (14번 T7): netem-proxy.mjs 를 앞에 두고 v4 로 (PERF_PROTO=v3 면 순번 없이, 14번 T4 전과 비교)
#     clean = 중계만(지연 · 손실 없음) → 속도 CV 기준값
#     netem = --delay 80 --jitter 40 --loss 0.02 --reorder 0.05 --dup 0.02 --burst-drop 3000@20s (PERF_NETEM 으로 바꿈)
#     loss  = netem 에서 역전 · 중복만 뺌 (WebSocket 은 TCP 라 실제 망에서는 프레임 순서가 안 바뀜 → 역전 · 중복 몫을 따로 보기)
#     PERF_PROFILES 로 고름 (기본 "clean netem loss", clean 이 먼저여야 CV 기준값이 생김)
#     시나리오 ride · resume · seat-race · swap(14번 T2: 운전 바꾸기 · 차 두 대 · 0대). 결과 <디렉터리>/sync-netem-<프로필>.json · raw/*.csv
#     PERF_SEED(기본 1) 로 손실 · 역전 · 중복 위치 재현
#
#  DB · 저장소
#   기본: 개발 postgres 컨테이너(PERF_PG_CONTAINER, 기본 seoulisland-postgres) 안에 따로 만든 seoulisland_perf DB · 포트 18080
#   PERF_ISOLATED=1: 이 스크립트만 쓰는 postgres:16 · s3mock 컨테이너를 빈 포트로 새로 띄우고 끝나면 지움 (.env 필요 없음)
#
#  예:  tools/perf/run-sync-probe.sh /tmp/s13.jar docs/perf/results/sync --seconds 20
#       PERF_ISOLATED=1 PERF_SCENARIO=netem tools/perf/run-sync-probe.sh backend/build/libs/app.jar /tmp/sync-netem
# ============================================================
set -euo pipefail

JAR=$1; OUT_DIR=$2; shift 2; LABEL=sync-probe
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PORT=${PERF_PORT:-18080}
PROXY_PORT=${PERF_PROXY_PORT:-18081}
SCENARIO=${PERF_SCENARIO:-basic}
PERF_DB=seoulisland_perf
BUCKET=seoulisland-perf
WORKER_SECRET=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")
CLEANUP=()
cleanup() { local c; for c in "${CLEANUP[@]}"; do eval "$c" || true; done; }
trap cleanup EXIT

if curl -sf "http://localhost:$PORT/actuator/health" >/dev/null 2>&1; then
  echo "포트 $PORT 에 이미 서버가 있습니다. 측정용 포트를 비우거나 PERF_PORT 를 바꾸세요"; exit 1
fi
mkdir -p "$OUT_DIR"

if [ "${PERF_ISOLATED:-0}" = 1 ]; then
  NAME=sync-probe-$$
  DB_USER=seoulisland; DB_PASSWORD=$WORKER_SECRET; STORAGE_ACCESS_KEY=perf; STORAGE_SECRET_KEY=perf
  docker run -d --rm --name "$NAME-pg" -e POSTGRES_DB=$PERF_DB -e POSTGRES_USER=$DB_USER -e POSTGRES_PASSWORD="$DB_PASSWORD" -p 127.0.0.1::5432 postgres:16 >/dev/null
  CLEANUP+=("docker rm -f $NAME-pg >/dev/null 2>&1")
  docker run -d --rm --name "$NAME-s3" -e root=/data -p 127.0.0.1::9090 adobe/s3mock:5.2.3 >/dev/null
  CLEANUP+=("docker rm -f $NAME-s3 >/dev/null 2>&1")
  PG_PORT=$(docker port "$NAME-pg" 5432/tcp | head -1 | sed 's/.*://')
  S3_PORT=$(docker port "$NAME-s3" 9090/tcp | head -1 | sed 's/.*://')
  for _ in $(seq 1 60); do docker exec "$NAME-pg" pg_isready -h 127.0.0.1 -U $DB_USER -d $PERF_DB >/dev/null 2>&1 && break; sleep 1; done
  for _ in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$S3_PORT/" && break; sleep 1; done
  STORAGE_ENDPOINT="http://127.0.0.1:$S3_PORT"
else
  PG=${PERF_PG_CONTAINER:-seoulisland-postgres}
  ENV_FILE=${PERF_ENV_FILE:-$ROOT/.env}
  DB_USER=seoulisland; PG_PORT=5432
  DB_PASSWORD=$(grep '^DB_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)
  STORAGE_ACCESS_KEY=$(grep '^STORAGE_ACCESS_KEY=' "$ENV_FILE" | cut -d= -f2- || true)
  STORAGE_SECRET_KEY=$(grep '^STORAGE_SECRET_KEY=' "$ENV_FILE" | cut -d= -f2- || true)
  docker exec "$PG" psql -q -U seoulisland -d postgres -c "DROP DATABASE IF EXISTS $PERF_DB WITH (FORCE)" >/dev/null
  docker exec "$PG" psql -q -U seoulisland -d postgres -c "CREATE DATABASE $PERF_DB" >/dev/null
  STORAGE_ENDPOINT=http://localhost:9000
fi
curl -sS -o /dev/null -X PUT "$STORAGE_ENDPOINT/$BUCKET" || true

LOG="$OUT_DIR/$LABEL.server.log"
DB_URL="jdbc:postgresql://localhost:$PG_PORT/$PERF_DB" DB_USERNAME=$DB_USER DB_PASSWORD="$DB_PASSWORD" \
STORAGE_ENDPOINT="$STORAGE_ENDPOINT" STORAGE_PUBLIC_ENDPOINT="$STORAGE_ENDPOINT" \
STORAGE_BUCKET=$BUCKET STORAGE_ACCESS_KEY="$STORAGE_ACCESS_KEY" STORAGE_SECRET_KEY="$STORAGE_SECRET_KEY" \
WORKER_CREDENTIALS="perf-worker:$WORKER_SECRET" SERVER_PORT=$PORT ANALYTICS_ACTOR_SECRET="perf-analytics-$WORKER_SECRET" ISLAND_RESUME_SECRET="perf-island-$WORKER_SECRET" \
ISLAND_MAX_PLAYERS=${PERF_ISLAND_MAX:-200} SPRING_PROFILES_ACTIVE=prod RATE_LIMIT_MAX_REQUESTS=${PERF_RATE_LIMIT:-1000}   java -Xmx1g -jar "$JAR" >"$LOG" 2>&1 &
PID=$!
CLEANUP=("kill $PID 2>/dev/null; wait $PID 2>/dev/null" "${CLEANUP[@]}")

for _ in $(seq 1 180); do
  curl -sf "http://localhost:$PORT/actuator/health" >/dev/null 2>&1 && break
  kill -0 $PID 2>/dev/null || { echo "백엔드가 기동 중 멈췄습니다: $LOG"; exit 1; }
  sleep 1
done
curl -sf "http://localhost:$PORT/actuator/health" >/dev/null || { echo "백엔드가 뜨지 않았습니다: $LOG"; exit 1; }

summary() {
  node -e "const r=require(process.argv[1]);console.log(r.pass?'통과':'실패', r.judge ? r.judge.rows.map(x=>x.name+'='+x.value+(x.ok===false?' ✗':x.ok?' ✓':'')).join(' · ') : Object.entries(r.checks).map(([k,v])=>k+(v.ok?' ✓':' ✗')).join(' · '))" "$1"
}

RC=0
if [ "$SCENARIO" = netem ]; then
  SEED=${PERF_SEED:-1}
  NETEM=${PERF_NETEM:---delay 80 --jitter 40 --loss 0.02 --reorder 0.05 --dup 0.02 --burst-drop 3000@20s}
  BASE_CV=""
  LOSS_ONLY=${PERF_NETEM_LOSS:---delay 80 --jitter 40 --loss 0.02 --burst-drop 3000@20s}
  for PROFILE in ${PERF_PROFILES:-clean netem loss}; do
    case $PROFILE in clean) FAULTS="" ;; netem) FAULTS=$NETEM ;; loss) FAULTS=$LOSS_ONLY ;; *) echo "모르는 프로필: $PROFILE"; exit 2 ;; esac
    # shellcheck disable=SC2086
    node "$ROOT/tools/perf/netem-proxy.mjs" --target "ws://localhost:$PORT" --port "$PROXY_PORT" --seed "$SEED" $FAULTS >"$OUT_DIR/proxy-$PROFILE.log" 2>&1 &
    PROXY_PID=$!
    sleep 1
    EXTRA=()
    [ -n "$BASE_CV" ] && EXTRA=(--baseline-cv "$BASE_CV")
    node "$ROOT/tools/perf/sync-probe.mjs" --base "http://localhost:$PORT" --ws "http://localhost:$PROXY_PORT" --proto "${PERF_PROTO:-v4}" --scenario netem \
      --label "$PROFILE" --raw "$OUT_DIR/raw" --proxy-stats "http://localhost:$PROXY_PORT/stats" --no-fail \
      --out "$OUT_DIR/sync-netem-$PROFILE.json" "${EXTRA[@]}" "$@" >"$OUT_DIR/sync-netem-$PROFILE.stdout" 2>&1 || RC=1
    kill $PROXY_PID 2>/dev/null || true; wait $PROXY_PID 2>/dev/null || true
    echo "$PROFILE: $(summary "$OUT_DIR/sync-netem-$PROFILE.json")"
    [ $PROFILE = clean ] && BASE_CV=$(node -e "const r=require(process.argv[1]);console.log(r.metrics?.rider?.cv ?? '')" "$OUT_DIR/sync-netem-$PROFILE.json")
  done
else
  for P in ${PERF_PROTOS:-v3 v2 v1}; do
    node "$ROOT/tools/perf/sync-probe.mjs" --base "http://localhost:$PORT" --proto $P --out "$OUT_DIR/sync-$P.json" "$@" >"$OUT_DIR/sync-$P.stdout" 2>&1 || RC=1
    echo "$P: $(summary "$OUT_DIR/sync-$P.json")"
  done
fi
exit $RC
