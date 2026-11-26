#!/usr/bin/env bash
# k6 실행 공통 환경. source 해서 쓴다. 테스트 계정 비밀번호는 처음 한 번 무작위로 만들어 .state 에 둔다 (Git 에 안 올라감).
_HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
mkdir -p "$_HERE/.state"
if [ -z "${TEST_PASSWORD:-}" ]; then
  [ -f "$_HERE/.state/test-password" ] || node -e "process.stdout.write('k6-'+require('crypto').randomBytes(12).toString('hex'))" >"$_HERE/.state/test-password"
  TEST_PASSWORD=$(cat "$_HERE/.state/test-password")
fi
export TEST_PASSWORD
export BASE_URL=${BASE_URL:-http://localhost:${PERF_PORT:-18080}}
export TEST_ENV=${TEST_ENV:-local}
export TEST_USER_PREFIX=${TEST_USER_PREFIX:-k6u}
K6=${K6:-$(command -v k6 || true)}
[ -n "$K6" ] || K6="/c/Program Files/k6/k6.exe"
