#!/usr/bin/env bash
# Self-test for scripts/selection-audit.sh in a throwaway repository.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail() { echo "test-selection-audit: $*" >&2; exit 1; }

cd "$work"
git init -q
git config user.email ci@example.com
git config user.name ci
git config core.autocrlf false
mkdir -p scripts
cp "$here/selection-audit.sh" "$here/backend-test-plan.sh" scripts/
printf 'hubpkg\n' > scripts/backend-test-hubs.txt
app=backend/src/main/java/com/ssafy/seoulisland
tests=backend/src/test/java/com/ssafy/seoulisland
mkdir -p "$app/covered" "$app/bare" "$tests/covered"
printf 'package com.ssafy.seoulisland.covered;\nclass Covered {}\n' > "$app/covered/Covered.java"
printf 'package com.ssafy.seoulisland.bare;\nclass Bare {}\n' > "$app/bare/Bare.java"
printf 'package com.ssafy.seoulisland.covered;\nclass CoveredTest {\n  @Test void t() {}\n}\n' > "$tests/covered/CoveredTest.java"
git add . && git commit -qm base
base="$(git rev-parse HEAD)"

bash scripts/selection-audit.sh --update > /dev/null
grep -qx "$app/bare/Bare.java" scripts/selection-none-baseline.txt || fail "baseline must list the untested file"
! grep -qx "$app/covered/Covered.java" scripts/selection-none-baseline.txt || fail "baseline must not list covered files"
bash scripts/selection-audit.sh --all > /dev/null || fail "--all must pass against a fresh baseline"
git add . && git commit -qm baseline

# A new package without tests fails; one with a test passes.
mkdir -p "$app/fresh"
printf 'package com.ssafy.seoulisland.fresh;\nclass Fresh {}\n' > "$app/fresh/Fresh.java"
git add . && git commit -qm "untested package"
if TEST_BASE_SHA="$base" bash scripts/selection-audit.sh --changed > "$work/out" 2>&1; then
  cat "$work/out" >&2; fail "a new untested file must fail --changed"
fi
grep -q "$app/fresh/Fresh.java" "$work/out" || fail "the failure must name the file"
TEST_BASE_SHA="$base" bash scripts/selection-audit.sh --all > /dev/null 2>&1 && fail "--all must fail on the new untested file"

mkdir -p "$tests/fresh"
printf 'package com.ssafy.seoulisland.fresh;\nclass FreshTest {\n  @Test void t() {}\n}\n' > "$tests/fresh/FreshTest.java"
git add . && git commit -qm "test it"
TEST_BASE_SHA="$base" bash scripts/selection-audit.sh --changed > /dev/null || fail "a tested new file must pass"

# Files the selector already maps to `full` (hub packages) are covered.
mkdir -p "$app/hubpkg"
printf 'package com.ssafy.seoulisland.hubpkg;\nclass Hub {}\n' > "$app/hubpkg/Hub.java"
git add . && git commit -qm hub
TEST_BASE_SHA="$base" bash scripts/selection-audit.sh --changed > /dev/null || fail "a hub file runs the full suite"

echo "selection audit checks passed"
