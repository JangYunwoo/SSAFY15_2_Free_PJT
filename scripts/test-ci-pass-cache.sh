#!/usr/bin/env bash
set -euo pipefail

cache="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/ci-pass-cache.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

cd "$work"
git init -q
git config user.email ci@example.com
git config user.name ci
git config core.autocrlf false
mkdir -p backend frontend
echo a > backend/A.java
echo a > frontend/a.js
git add . && git commit -qm init

export PASS_CACHE_DIR="$work/.passed" CI_MERGE_REQUEST_DIFF_BASE_SHA=base1
unset TEST_MODE PASS_CACHE_VERSION

expect() {
  local want="$1"; shift
  local got=0
  bash "$cache" check "$@" >/dev/null || got=$?
  if [[ "$got" != "$want" ]]; then
    echo "expected check $* to exit $want, got $got" >&2
    exit 1
  fi
}

expect 1 backend-test backend
bash "$cache" mark backend-test backend >/dev/null
expect 0 backend-test backend

# Changes outside a job's paths keep its key.
echo b > frontend/a.js
git commit -qam "frontend only"
expect 0 backend-test backend
expect 1 frontend-test frontend

echo b > backend/A.java
git commit -qam "backend change"
expect 1 backend-test backend

bash "$cache" mark backend-test backend >/dev/null
CI_MERGE_REQUEST_DIFF_BASE_SHA=base2 expect 1 backend-test backend
TEST_MODE=all expect 1 backend-test backend
PASS_CACHE_VERSION=2 expect 1 backend-test backend
expect 0 backend-test backend

echo "ci pass cache checks passed"
