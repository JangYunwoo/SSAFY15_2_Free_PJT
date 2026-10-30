#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
planner="$root/scripts/backend-test-plan.sh"

check() {
  local expected="$1"
  shift
  local actual
  actual="$("$planner" --files "$@")"
  if [[ "$actual" != "$expected" ]]; then
    echo "expected $expected, got $actual for: $*" >&2
    exit 1
  fi
}

check none frontend/src/game/main.js docs/testing.md
check battle backend/src/main/java/com/ssafy/seoulisland/survival/BattleMatch.java
check battle backend/src/test/java/com/ssafy/seoulisland/survival/BattleMatchTest.java backend/src/main/java/com/ssafy/seoulisland/survival/BattleBots.java
check full backend/src/main/java/com/ssafy/seoulisland/auth/AuthService.java
check full backend/src/main/java/com/ssafy/seoulisland/survival/BattleMatch.java backend/src/main/java/com/ssafy/seoulisland/auth/AuthService.java
check full shared/battle-royale.json
check full .gitlab-ci.yml

fallback="$(TEST_BASE_SHA=not-a-commit "$planner")"
if [[ "$fallback" != "full" ]]; then
  echo "invalid diff base must fall back to full, got $fallback" >&2
  exit 1
fi

echo "backend test plan checks passed"
