#!/usr/bin/env bash
# Self-test for scripts/check-deploy-scripts.sh (10번 K-6).
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
check="$here/check-deploy-scripts.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failures=0
fail() { echo "FAIL: $*" >&2; failures=$((failures + 1)); }

# expect <exit> <script body>
expect() {
  local want="$1" body="$2" root got=0
  root="$(mktemp -d "$work/case.XXXXXX")"
  mkdir -p "$root/deploy/roles/ec2"
  printf '#!/usr/bin/env bash\nset -euo pipefail\n%s\n' "$body" > "$root/deploy/roles/ec2/x.sh"
  bash "$check" "$root" > "$root/out" 2>&1 || got=$?
  [[ "$got" == "$want" ]] || { fail "exit $got, want $want for: $body"; sed 's/^/    /' "$root/out" >&2; }
}

expect 0 'echo deploy; docker run --env-file /etc/seoulisland/.env.runtime app'
expect 0 '# set -x  (commented out)'
expect 0 'grep -q printenvironment file'
expect 0 'environment="prod"; echo "$environment"'
expect 1 'set -x'
expect 1 'set -euxo pipefail'
expect 1 'set -o xtrace'
expect 1 'bash -x ./seoulisland-deploy.sh'
expect 1 'env > /tmp/env.txt'
expect 1 'env | sort'
expect 1 'printenv'
expect 1 'printenv WORKER_CREDENTIALS'
expect 1 'export -p > /tmp/vars'
expect 1 'if true; then set -x; fi'

# .sh.sample files are checked too; other files are not.
root="$work/sample"; mkdir -p "$root/deploy"
printf 'set -x\n' > "$root/deploy/activate.sh.sample"
got=0; bash "$check" "$root" >/dev/null 2>&1 || got=$?
[[ "$got" == 1 ]] || fail ".sh.sample must be checked (exit $got)"
root="$work/conf"; mkdir -p "$root/deploy"
printf 'set -x\n' > "$root/deploy/nginx.conf"
got=0; bash "$check" "$root" >/dev/null 2>&1 || got=$?
[[ "$got" == 0 ]] || fail "non-shell files are not checked (exit $got)"
# No deploy/ folder: nothing to check.
got=0; bash "$check" "$work/none" >/dev/null 2>&1 || got=$?
[[ "$got" == 0 ]] || fail "missing deploy/ must pass (exit $got)"

if (( failures )); then
  echo "check-deploy-scripts self-test: $failures failure(s)" >&2
  exit 1
fi
echo "check-deploy-scripts self-test passed (17 cases)"
