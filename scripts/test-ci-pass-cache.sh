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
# CI job variables must not leak into these fixed cases.
unset TEST_MODE PASS_CACHE_VERSION PASS_CACHE_PIPELINE_REF PASS_CACHE_EXTRA PASS_CACHE_API_CHECK CI_JOB_IMAGE CI_JOB_NAME CI_COMMIT_SHA CI_PROJECT_DIR

expect() {
  local want="$1"; shift
  local got=0
  out="$(bash "$cache" check "$@" 2>&1)" || got=$?
  if [[ "$got" != "$want" ]]; then
    echo "expected check $* to exit $want, got $got (line ${BASH_LINENO[0]}): $out" >&2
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

# Image, command line and runtime are part of the key.
CI_JOB_IMAGE=gradle:9.1.0-jdk21-noble@sha256:other expect 1 backend-test backend
PASS_CACHE_EXTRA="run-backend-tests.sh full --shard 1/2" expect 1 backend-test backend
CI_JOB_IMAGE=img PASS_CACHE_EXTRA=cmd bash "$cache" mark backend-test backend >/dev/null
CI_JOB_IMAGE=img PASS_CACHE_EXTRA=cmd expect 0 backend-test backend
mkdir -p "$work/bin"
printf '#!/bin/sh\necho v99.0.0\n' > "$work/bin/node" && chmod +x "$work/bin/node"
CI_JOB_IMAGE=img PASS_CACHE_EXTRA=cmd PATH="$work/bin:$PATH" expect 1 backend-test backend

# The pipeline definition on PASS_CACHE_PIPELINE_REF is part of the key; an unreadable one disables the cache.
mkdir -p .gitlab/ci
echo "v1" > .gitlab/ci/pipeline.yml
git add . && git commit -qm "pipeline v1"
git branch -f main
git remote add origin "$work"
bash "$cache" mark backend-test backend >/dev/null
PASS_CACHE_PIPELINE_REF=main expect 1 backend-test backend
PASS_CACHE_PIPELINE_REF=main bash "$cache" mark backend-test backend >/dev/null
PASS_CACHE_PIPELINE_REF=main expect 0 backend-test backend
git checkout -q -b mr
echo "v2" > .gitlab/ci/pipeline.yml
git commit -qam "pipeline v2 on main"
git branch -f main
git checkout -q -
git reset -q --hard HEAD
PASS_CACHE_PIPELINE_REF=main expect 1 backend-test backend
PASS_CACHE_PIPELINE_REF=no-such-branch expect 1 backend-test backend
got="$(PASS_CACHE_PIPELINE_REF=no-such-branch bash "$cache" mark backend-test backend)"
[[ "$got" == *"pass cache disabled"* ]] || { echo "mark without a pipeline definition must not record a pass" >&2; exit 1; }

# Poisoned records: a commit that is not an ancestor of HEAD, a commit with other inputs, or no commit at all.
bash "$cache" mark backend-test backend >/dev/null
marker="$(ls "$PASS_CACHE_DIR"/backend-test-* -t | head -1)"
good="$(cat "$marker")"
git checkout -q --orphan elsewhere && echo z > backend/A.java && git add . && git commit -qm "unrelated" && other="$(git rev-parse HEAD)"
git checkout -q mr 2>/dev/null || git checkout -q -
git checkout -q "$good"
echo "$other" > "$marker"
expect 1 backend-test backend
older="$(git rev-list --max-parents=0 HEAD | head -1)"
echo "$older" > "$marker"
expect 1 backend-test backend
echo "not-a-sha" > "$marker"
expect 1 backend-test backend
echo "$good" > "$marker"
expect 0 backend-test backend

# PASS_CACHE_API_CHECK=1: an API that cannot confirm the job's success means a miss.
PASS_CACHE_API_CHECK=1 CI_API_V4_URL=http://127.0.0.1:9/api/v4 CI_PROJECT_ID=1 expect 1 backend-test backend
printf '#!/bin/sh\ncase "$*" in *"/jobs?"*) echo "[{\\"name\\":\\"backend-test\\"}]";; *) echo "[{\\"id\\":7}]";; esac\n' > "$work/bin/curl"
chmod +x "$work/bin/curl" && rm -f "$work/bin/node"
PASS_CACHE_API_CHECK=1 PATH="$work/bin:$PATH" CI_JOB_NAME=backend-test expect 0 backend-test backend
PASS_CACHE_API_CHECK=1 PATH="$work/bin:$PATH" CI_JOB_NAME=frontend-test expect 1 backend-test backend

echo "ci pass cache checks passed"
