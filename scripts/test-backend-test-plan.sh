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
check $'tests\ncom.ssafy.seoulisland.survival.*' backend/src/main/java/com/ssafy/seoulisland/survival/BattleMatch.java
check $'tests\ncom.ssafy.seoulisland.survival.BattleMatchTest' backend/src/test/java/com/ssafy/seoulisland/survival/BattleMatchTest.java
check $'tests\ncom.ssafy.seoulisland.kart.*\ncom.ssafy.seoulisland.survival.*' backend/src/main/java/com/ssafy/seoulisland/survival/BattleMatch.java backend/src/main/java/com/ssafy/seoulisland/kart/KartGhostService.java
check none backend/src/main/java/com/ssafy/seoulisland/world/NoTestsYet.java
check $'tests\ncom.ssafy.seoulisland.kart.KartRaceApiTest\ncom.ssafy.seoulisland.kart.KartRacePostgresTest\ncom.ssafy.seoulisland.racing.RaceBoardApiTest\ncom.ssafy.seoulisland.racing.events.RaceEventApiTest' backend/src/test/java/com/ssafy/seoulisland/support/KartTickets.java
check $'tests\ncom.ssafy.seoulisland.mvp.*\ncom.ssafy.seoulisland.notice.*\ncom.ssafy.seoulisland.notice.NewShopItemsTextTest\ncom.ssafy.seoulisland.npc.*\ncom.ssafy.seoulisland.npc.NpcRequestsTest' shared/customization.json
check $'tests\ncom.ssafy.seoulisland.racing.*' shared/racing-tracks/example.json
check $'tests\ncom.ssafy.seoulisland.*Migration*Test' backend/src/main/resources/db/migration/V20261030000000__example.sql
check none shared/frontend-only.json backend/src/main/resources/application.yml
check full backend/build.gradle
check none .gitlab-ci.yml .gitlab/ci/pipeline.yml scripts/backend-test-plan.sh scripts/run-backend-tests.sh scripts/ci-pass-cache.sh

fallback="$(TEST_BASE_SHA=not-a-commit "$planner")"
if [[ "$fallback" != "full" ]]; then
  echo "invalid diff base must fall back to full, got $fallback" >&2
  exit 1
fi

echo "backend test plan checks passed"
