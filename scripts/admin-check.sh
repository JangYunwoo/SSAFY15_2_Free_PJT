#!/usr/bin/env bash
# 관리자 운영 사전 점검 (docs/ops/admin-drills.md 0번)
#   ./scripts/admin-check.sh                        운영
#   ./scripts/admin-check.sh http://localhost:8080  로컬
# 로그인 없이 볼 수 있는 것만 본다. 비밀값은 다루지 않는다.
set -u

B="${1:-https://k15b206.p.ssafy.io}"
B="${B%/}"
fail=0

ok()  { printf '  \033[32m✓\033[0m %s\n' "$1"; }
bad() { printf '  \033[31m✗\033[0m %s\n' "$1"; fail=1; }

# $1 경로 → "상태코드 본문"
get() { curl -s -m 10 -o /tmp/admin-check.$$ -w '%{http_code}' "$B$1" 2>/dev/null; }
body() { cat /tmp/admin-check.$$ 2>/dev/null; }
trap 'rm -f /tmp/admin-check.$$' EXIT

echo "관리자 사전 점검: $B"

code=$(get /actuator/health/liveness)
[ "$code" = 200 ] && ok "살아 있음 (liveness 200)" || bad "liveness $code — RUNBOOK §3-1"

code=$(get /actuator/health/readiness)
[ "$code" = 200 ] && ok "준비됨 (readiness 200)" || bad "readiness $code — RUNBOOK §3-2 · §3-3 · §3-6"

code=$(get /api/v1/admin/auth/config)
if [ "$code" != 200 ]; then
  bad "auth/config $code"
elif body | grep -q '"gitlab":true'; then
  ok "GitLab 로그인 켜짐"
else
  bad "GitLab 로그인 꺼짐 — RUNBOOK \"관리자 콘솔 GitLab 로그인\" (환경 변수 4개)"
fi

code=$(get '/api/v1/admin/audit?limit=1')
case "$code" in
  401|403) ok "관리자 API 는 로그인 없이 막힘 ($code)" ;;
  *) bad "관리자 API 가 로그인 없이 $code — 바로 확인할 것" ;;
esac

code=$(get /admin/)
[ "$code" = 200 ] && ok "관리자 콘솔 화면 (/admin/ 200)" || bad "/admin/ $code — nginx · 배포 확인"

[ "$fail" = 0 ] && echo "모두 정상" || echo "✗ 항목을 먼저 고친다"
exit "$fail"
