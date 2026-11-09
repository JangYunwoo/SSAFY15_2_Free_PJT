#!/usr/bin/env bash
# ============================================================
#  150명 측정 · 서버 안정성 실험 매트릭스 (문종빈/1108/4). 새 부하 발생기가 아니라 run-realtime.sh 를 조건별로 반복한다.
#
#  사용법:  tools/perf/run-society.sh <jar> <결과 디렉터리> [dry|normal|start ...]
#    dry     1명 60초 · 10명 300초 (계측이 채워지는지)
#    normal  일반 부하 S1 10명 · S2 30명 · S3 75명 · S4 150명 × 반복 (시나리오 A, 기본 시간 10 · 15 · 20 · 30분)
#    start   150명 폭주 시작(burst) · 분산 시작(stagger) × 반복, 번갈아 실행 (시나리오 E, 서버 종료 옵션은 쓰지 않음)
#  환경변수:
#    SOCIETY_REPEATS (3) · SOCIETY_STEPS ("s1:10:600 s2:30:900 s3:75:1200 s4:150:1800" = 이름:인원:초)
#    SOCIETY_START_USERS (150) · SOCIETY_BURST_S (5) · SOCIETY_STAGGER_S (150) · SOCIETY_START_DURATION (600)
#    SOCIETY_WARMUP (60) · SOCIETY_EXTRA (기본 "--spread clusters --moving 0.5 --api-every 30")
#  중단: 판마다 realtime.mjs --guard 가 중단 기준을 보고, 끝난 판도 agent-society.mjs check 로 다시 본다.
#        걸리면 즉시 멈추고 그 판의 서버 로그 전체를 system/ 에 남긴 뒤 STOPPED.txt 에 이유를 적는다.
#  로컬 전용: run-realtime.sh 와 같이 측정 DB(seoulisland_perf) · 포트 18080 만 쓴다. 운영 서버에 쓰지 않는다.
# ============================================================
set -euo pipefail

JAR=$1; DIR=$2; shift 2
PHASES=${*:-normal start}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
REPEATS=${SOCIETY_REPEATS:-3}
STEPS=${SOCIETY_STEPS:-"s1:10:600 s2:30:900 s3:75:1200 s4:150:1800"}
START_USERS=${SOCIETY_START_USERS:-150}
BURST_S=${SOCIETY_BURST_S:-5}
STAGGER_S=${SOCIETY_STAGGER_S:-150}
START_DURATION=${SOCIETY_START_DURATION:-600}
WARMUP=${SOCIETY_WARMUP:-60}
SEED=${SOCIETY_SEED:-20261109}
EXTRA=${SOCIETY_EXTRA:-"--spread clusters --moving 0.5 --api-every 30"}
LOG_DIR=${SOCIETY_LOG_DIR:-${TMPDIR:-/tmp}/agent-society-logs}

mkdir -p "$DIR/runs" "$DIR/system" "$LOG_DIR"
[ -f "$DIR/STOPPED.txt" ] && { echo "이전 실험이 중단됐습니다: $(cat "$DIR/STOPPED.txt") — 원인을 확인하고 파일을 지운 뒤 다시 실행하세요"; exit 1; }

node "$ROOT/tools/perf/agent-society.mjs" config "$DIR" \
  seed="$SEED" phases="$PHASES" repeats="$REPEATS" steps="$STEPS" startUsers="$START_USERS" burstS="$BURST_S" staggerS="$STAGGER_S" \
  startDurationS="$START_DURATION" warmupS="$WARMUP" extra="$EXTRA" jvm="-Xmx1g ${PERF_JAVA_OPTS:-}" \
  dbPoolMax="${DB_POOL_MAX:-20 (기본)}" islandMax="${PERF_ISLAND_MAX:-200}" rateLimit="${PERF_RATE_LIMIT:-1000}" \
  jarSha256="$(sha256sum "$JAR" | cut -c1-16)" server="localhost:18080 (같은 PC)" db="docker seoulisland-postgres / seoulisland_perf (판마다 새로)" >/dev/null

# 한 판: 실행 → 로그 정리 → 중단 판정. 걸리면 종료 코드 3
one() {
  local label=$1 scen=$2 users=$3 dur=$4; shift 4
  [ -f "$DIR/runs/$label.json" ] && { echo "[$label] 이미 있음 — 건너뜀"; return 0; }
  echo "[$(date +%H:%M:%S)] $label 시작 (시나리오 $scen · $users명 · ${dur}초)"
  local load_before; load_before=$(powershell -NoProfile -c "(Get-CimInstance Win32_Processor).LoadPercentage" 2>/dev/null | tr -d '\r' || echo '?')
  local rc=0
  # shellcheck disable=SC2086
  bash "$ROOT/tools/perf/run-realtime.sh" "$JAR" "$label" "$scen" "$users" "$dur" "$DIR/runs" --guard --warmup "$WARMUP" --seed "$SEED" $EXTRA "$@" || rc=$?
  local log="$DIR/runs/$label.server.log"
  if [ -f "$log" ]; then
    { echo "pc_load_before_pct=$load_before"; echo "log_lines=$(wc -l <"$log")";
      echo "errors=$(grep -c ' ERROR ' "$log" || true)"; echo "warns=$(grep -c ' WARN ' "$log" || true)";
      echo "hikari_timeout_lines=$(grep -ci 'Connection is not available' "$log" || true)";
      echo "oom_lines=$(grep -c 'OutOfMemoryError' "$log" || true)";
      echo '--- 처음 ERROR 20줄 ---'; grep ' ERROR ' "$log" | head -20 || true; } >"$DIR/system/$label.log-summary.txt"
    mv "$log" "$LOG_DIR/$label.server.log"
  fi
  [ -f "$DIR/runs/$label.noise" ] && mv "$DIR/runs/$label.noise" "$DIR/system/$label.noise"
  [ -f "$DIR/runs/$label.stdout" ] && mv "$DIR/runs/$label.stdout" "$DIR/system/$label.stdout"
  if [ $rc -ne 0 ] || [ ! -f "$DIR/runs/$label.json" ]; then
    echo "$label: 실행 실패 (종료 코드 $rc, 결과 JSON 없음)" >"$DIR/STOPPED.txt"
    cp "$LOG_DIR/$label.server.log" "$DIR/system/" 2>/dev/null || true
    return 3
  fi
  if ! node "$ROOT/tools/perf/agent-society.mjs" check "$DIR/runs/$label.json"; then
    echo "$label: 중단 기준 — $(node "$ROOT/tools/perf/agent-society.mjs" check "$DIR/runs/$label.json" || true)" >"$DIR/STOPPED.txt"
    cp "$LOG_DIR/$label.server.log" "$DIR/system/" 2>/dev/null || true
    return 3
  fi
  sleep 20 # 앞 판 연결 · DB 정리 시간
}

for phase in $PHASES; do
  case $phase in
    dry)
      SOCIETY_WARMUP_SAVED=$WARMUP; WARMUP=10; one dry-1-r1 A 1 60; WARMUP=$SOCIETY_WARMUP_SAVED
      one dry-10-r1 A 10 300 ;;
    normal)
      for step in $STEPS; do
        IFS=: read -r name users dur <<<"$step"
        for r in $(seq 1 "$REPEATS"); do one "$name-$users-r$r" A "$users" "$dur"; done
      done ;;
    start)
      # 폭주 · 분산을 번갈아 (시간대 차이가 한쪽에만 쏠리지 않게). 같은 인원 · 시간 · 설정, --burst 만 다름
      for r in $(seq 1 "$REPEATS"); do
        one "burst-$START_USERS-r$r" E "$START_USERS" "$START_DURATION" --burst "$BURST_S"
        one "stagger-$START_USERS-r$r" E "$START_USERS" "$START_DURATION" --burst "$STAGGER_S"
      done ;;
    *) echo "모르는 단계: $phase"; exit 2 ;;
  esac
done
node "$ROOT/tools/perf/agent-society.mjs" summarize "$DIR"
