#!/usr/bin/env bash
# ============================================================
#  k6 한 판 실행 + 서버 자원 표본 + 결과 저장.
#
#  사용법:  performance/run/k6.sh <script> <profile> <label> [k6 추가 인자...]
#  예:      performance/run/k6.sh api-load baseline before-baseline
#           performance/run/k6.sh websocket-load c50 before-ws-50 -e LAYOUT=dense
#  결과:    performance/results/<group>/<label>.summary.json   k6 지표 (조건 포함)
#           performance/results/<group>/<label>.resources.csv  서버 자원 2초 표본
#           performance/results/<group>/<label>.resources.json 자원 요약 (평균 · 최대)
#           performance/results/<group>/<label>.txt            k6 화면 출력
#  group 은 PERF_GROUP 으로 바꾼다 (기본: 스크립트 이름에서 정함).
# ============================================================
set -uo pipefail
SCRIPT=$1; PROFILE=$2; LABEL=$3; shift 3
HERE=$(cd "$(dirname "$0")" && pwd)
PERF=$(cd "$HERE/.." && pwd)
source "$HERE/env.sh"
case "$SCRIPT" in
  smoke) G=baseline ;;
  api-*) G=load ;;
  websocket-*) G=websocket ;;
  npc-*) G=ai ;;
  economy-*) G=economy ;;
  *) G=misc ;;
esac
GROUP=${PERF_GROUP:-$G}
OUT="$PERF/results/$GROUP"
mkdir -p "$OUT"

curl -sf "$BASE_URL/actuator/health" >/dev/null || { echo "측정 서버가 없습니다: $BASE_URL (run/start-server.sh 먼저)"; exit 1; }

rm -f "$OUT/$LABEL.resources.stop"
node "$HERE/sample.mjs" --base "$BASE_URL" --out "$OUT/$LABEL.resources" --db "${PERF_DB:-seoulisland_k6}" &
SAMPLER=$!
export TEST_PROFILE=$PROFILE TEST_LABEL=$LABEL
TEST_STARTED_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
export TEST_STARTED_AT
# RESULT_FILE 은 k6 가 실행 폴더 기준으로 쓴다
(cd "$PERF" && RESULT_FILE="results/$GROUP/$LABEL.summary.json" "$K6" run -q "$@" "scripts/$SCRIPT.js") >"$OUT/$LABEL.txt" 2>&1
CODE=$?
touch "$OUT/$LABEL.resources.stop"
for _ in $(seq 1 12); do
  kill -0 $SAMPLER 2>/dev/null || break
  sleep 0.5
done
kill $SAMPLER 2>/dev/null || true
rm -f "$OUT/$LABEL.resources.stop"
grep -v 'level=info' "$OUT/$LABEL.txt" | tail -n "${PERF_TAIL:-70}"
echo "k6 종료 코드: $CODE (99 = 기준 미달)  결과: results/$GROUP/$LABEL.*"
exit "$CODE"
