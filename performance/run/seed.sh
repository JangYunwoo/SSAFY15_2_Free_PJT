#!/usr/bin/env bash
# 테스트 전용 계정 N개 + 코인 넣기 (측정 DB seoulisland_k6 에서만).
#   사용법: performance/run/seed.sh <명수> [코인=1000000]
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
N=${1:-100}; COINS=${2:-1000000}
PG=${PERF_PG_CONTAINER:-seoulisland-postgres}; PERF_DB=${PERF_DB:-seoulisland_k6}
case "$PERF_DB" in seoulisland_k6*) ;; *) echo "측정 DB 이름은 seoulisland_k6 로 시작해야 합니다"; exit 1;; esac
source "$HERE/env.sh"
"$K6" run -q -e USERS="$N" "$HERE/../scripts/seed.js"
docker exec "$PG" psql -q -U seoulisland -d "$PERF_DB" -c \
  "UPDATE players SET coin_balance = $COINS WHERE account_id IN (SELECT account_id FROM auth_identities WHERE provider_subject LIKE '${TEST_USER_PREFIX}%')"
docker exec "$PG" psql -Atq -U seoulisland -d "$PERF_DB" -c \
  "SELECT 'k6 계정 ' || count(*) || '개, 코인 합계 ' || sum(coin_balance) FROM players WHERE account_id IN (SELECT account_id FROM auth_identities WHERE provider_subject LIKE '${TEST_USER_PREFIX}%')"
