#!/usr/bin/env bash
# Self-test for scripts/check-ci-report-secrets.sh (10번 K-6).
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
check="$here/check-ci-report-secrets.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failures=0
fail() { echo "FAIL: $*" >&2; failures=$((failures + 1)); }

# expect <exit> <file name> <content> [VAR=value ...]
expect() {
  local want="$1" name="$2" content="$3" dir got=0
  shift 3
  dir="$(mktemp -d "$work/case.XXXXXX")/ci-report"
  mkdir -p "$dir/jobs/backend-test"
  printf '{"plan":"tests","reason":"ok"}\n' > "$dir/jobs/backend-test/backend.json"
  printf '# CI 선택 보고\n' > "$dir/summary.md"
  printf '%s\n' "$content" > "$dir/$name"
  env -u CI_JOB_TOKEN "$@" bash "$check" "$dir" > "$dir.out" 2>&1 || got=$?
  [[ "$got" == "$want" ]] || { fail "exit $got, want $want for $name: $content"; sed 's/^/    /' "$dir.out" >&2; }
  if [[ "$want" == 1 ]]; then
    [[ ! -f "$dir/summary.md" ]] || fail "summary.md must be removed on a finding ($content)"
    ! grep -q "s3cr3t-value-123" "$dir.out" || fail "the secret value must not be printed"
  fi
}

expect 0 note.json '{"plan":"full","reason":"build dependencies: backend/build.gradle","executed":2328}'
expect 0 summary2.md '| backend-test 1/2 | 성공 | backend | `tests` | TOKEN rotation test selected |'
# Fake credentials are assembled at run time so the source holds no credential-shaped literal (push hooks scan for them).
gl_token="glp""at-abcdefghijklmnopqrstuvwxyz"
pem_head="-----BEGIN OPENSSH PRIV""ATE KEY-----"
aws_key="AK""IAABCDEFGHIJKLMNOP"

expect 0 junit.xml "$gl_token"   # JUnit XML is test output, not checked
expect 1 leak.json "{\"token\":\"$gl_token\"}"
expect 1 leak.md "$pem_head"
expect 1 leak.txt "$aws_key"
expect 1 env.txt 'PATH=/usr/local/bin:/usr/bin'
expect 1 env2.txt 'DB_PASSWORD=hunter2'
expect 1 creds.json '{"x":"WORKER_CREDENTIALS=abc"}'
expect 1 value.json '{"reason":"s3cr3t-value-123"}' CI_JOB_TOKEN=s3cr3t-value-123
expect 0 short.json '{"reason":"abc"}' CI_JOB_TOKEN=abc

got=0; bash "$check" "$work/missing" >/dev/null 2>&1 || got=$?
[[ "$got" == 0 ]] || fail "missing dir must pass (exit $got)"

if (( failures )); then
  echo "check-ci-report-secrets self-test: $failures failure(s)" >&2
  exit 1
fi
echo "check-ci-report-secrets self-test passed (12 cases)"
