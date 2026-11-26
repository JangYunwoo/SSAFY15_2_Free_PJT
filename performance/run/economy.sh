#!/usr/bin/env bash
# ============================================================
#  경제 동시성 · 정합성 한 판 + DB 직접 확인 (측정 DB seoulisland_k6 에서만).
#
#  사용법:  performance/run/economy.sh <label> [구매자 수=30] [동시 요청 수=20]
#  하는 일: 1) 잔액 부족 계정(구매자+3번)의 잔액을 100 으로 맞춘다
#           2) scripts/economy-concurrency.js 를 돌린다 (HTTP 응답 · 지갑 잔액 확인)
#           3) DB 를 직접 본다: 매물 소유자 수 · 원장 합계와 잔액 · 음수 잔액 · 끝나지 않은 작업
# ============================================================
set -uo pipefail
LABEL=$1; BUYERS=${2:-30}; BURST=${3:-20}
HERE=$(cd "$(dirname "$0")" && pwd)
PG=${PERF_PG_CONTAINER:-seoulisland-postgres}; PERF_DB=${PERF_DB:-seoulisland_k6}
case "$PERF_DB" in seoulisland_k6*) ;; *) echo "측정 DB 이름은 seoulisland_k6 로 시작해야 합니다"; exit 1 ;; esac
source "$HERE/env.sh"
sql() { docker exec "$PG" psql -Atq -U seoulisland -d "$PERF_DB" -c "$1"; }
K6_USERS="SELECT p.id FROM players p JOIN auth_identities a ON a.account_id = p.account_id WHERE a.provider_subject LIKE '${TEST_USER_PREFIX}%'"

POOR=$(printf '%s%04d' "$TEST_USER_PREFIX" $((BUYERS + 3)))
sql "UPDATE players SET coin_balance = 100 WHERE account_id = (SELECT account_id FROM auth_identities WHERE provider_subject = '$POOR')" >/dev/null

bash "$HERE/k6.sh" economy-concurrency once "$LABEL" -e BUYERS="$BUYERS" -e BURST="$BURST"
CODE=$?

OUT="$HERE/../results/economy/$LABEL.db-check.txt"
{
  echo "== DB 직접 확인 ($LABEL) =="
  echo "한 매물에 소유자가 둘 이상인 매물 수 (기대 0): $(sql "SELECT count(*) FROM (SELECT parcel_id FROM property_instances WHERE released_at IS NULL GROUP BY parcel_id HAVING count(*) > 1) x")"
  echo "음수 잔액 계정 수 (기대 0): $(sql "SELECT count(*) FROM players WHERE coin_balance < 0")"
  echo "끝나지 않은(STARTED) 작업 수 (기대 0): $(sql "SELECT count(*) FROM business_operations WHERE status <> 'COMMITTED' AND actor_player_id IN ($K6_USERS)")"
  echo "같은 (사람 · 종류 · 멱등 키)가 두 번 기록된 수 (기대 0): $(sql "SELECT count(*) FROM (SELECT 1 FROM business_operations GROUP BY actor_player_id, operation_type, idempotency_key HAVING count(*) > 1) x")"
  # created_at 은 트랜잭션 시작 시각이라 동시에 들어온 거래는 기록 순서와 다를 수 있다 → 시각으로 "마지막"을 고르지 않고 사슬의 끝(다른 거래의 직전 잔액이 아닌 balance_after)을 찾는다
  echo "원장 사슬의 끝(balance_after)과 실제 잔액이 다른 계정 수 (기대 0): $(sql "SELECT count(*) FROM players p WHERE p.id IN ($K6_USERS) AND EXISTS (SELECT 1 FROM coin_transactions t WHERE t.player_id = p.id) AND NOT EXISTS (SELECT 1 FROM coin_transactions t WHERE t.player_id = p.id AND t.balance_after = p.coin_balance AND NOT EXISTS (SELECT 1 FROM coin_transactions n WHERE n.player_id = p.id AND n.id <> t.id AND n.balance_after - n.amount = t.balance_after))")"
  echo "이번 판 매물 구매(PROPERTY_BUY) 완료 건수: $(sql "SELECT count(*) FROM business_operations WHERE operation_type = 'PROPERTY_BUY' AND idempotency_key LIKE '$LABEL-buy-%' AND response_status = 201")"
} | tee "$OUT"
exit "$CODE"
