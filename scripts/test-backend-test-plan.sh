#!/usr/bin/env bash
# Snapshot of what scripts/backend-test-plan.sh selects for representative changes (10번 2-A table).
# Run from anywhere; the planner reads paths relative to the repository root.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
planner="$root/scripts/backend-test-plan.sh"
app=backend/src/main/java/com/ssafy/seoulisland
cases=0

check() {
  local expected="$1"
  shift
  local actual
  actual="$("$planner" --files "$@" 2>/dev/null)"
  cases=$((cases + 1))
  if [[ "$actual" != "$expected" ]]; then
    echo "expected $expected, got $actual for: $*" >&2
    exit 1
  fi
}

# 1. docs / frontend only
check none frontend/src/game/main.js docs/testing.md
check none docs/x.md
# 2. a domain class: its package plus one level of reverse references
check $'tests\ncom.ssafy.seoulisland.survival.*' $app/survival/BattleMatch.java
check $'tests\ncom.ssafy.seoulisland.booth.*\ncom.ssafy.seoulisland.business.*\ncom.ssafy.seoulisland.casino.*\ncom.ssafy.seoulisland.economy.IncomeEconomyPostgresTest\ncom.ssafy.seoulisland.farm.*\ncom.ssafy.seoulisland.npc.*\ncom.ssafy.seoulisland.social.*' \
  $app/farm/FarmInventory.java
check $'tests\ncom.ssafy.seoulisland.survival.BattleMatchTest' backend/src/test/java/com/ssafy/seoulisland/survival/BattleMatchTest.java
check $'tests\ncom.ssafy.seoulisland.kart.*\ncom.ssafy.seoulisland.survival.*' $app/survival/BattleMatch.java $app/kart/KartGhostService.java
# 3, 4. hub packages (scripts/backend-test-hubs.txt), with or without their own tests
check full $app/identity/User.java
check full $app/mail/MailService.java
check full $app/global/AnyGlobalClass.java
# reverse references reaching BACKEND_FULL_THRESHOLD domain packages
actual="$(BACKEND_FULL_THRESHOLD=3 "$planner" --files $app/farm/FarmInventory.java 2>/dev/null)"
[[ "$actual" == full ]] || { echo "reverse references over the threshold must select full, got $actual" >&2; exit 1; }
# 5. backend code no test covers: compile + context smoke, not a silent pass
check compile $app/world/NoTestsYet.java
check compile backend/src/main/resources/logback-spring.xml
# 6. application configuration and entry point
check full backend/src/main/resources/application.yml
check full backend/src/main/resources/application-prod.properties
check full backend/src/test/resources/application-test.yml
check full $app/SeoulIslandApplication.java
# 7. Flyway SQL: migration tests plus the `migration` signal
check $'tests\ncom.ssafy.seoulisland.*Migration*Test\nmigration' backend/src/main/resources/db/migration/V20261030000000__example.sql
# 8. test helper: tests that reference it
check $'tests\ncom.ssafy.seoulisland.kart.KartRaceApiTest\ncom.ssafy.seoulisland.kart.KartRacePostgresTest\ncom.ssafy.seoulisland.racing.RaceBoardApiTest\ncom.ssafy.seoulisland.racing.events.RaceEventApiTest' backend/src/test/java/com/ssafy/seoulisland/support/KartTickets.java
# 9. shared catalogs (classes already inside a selected package are folded into it)
check $'tests\ncom.ssafy.seoulisland.mvp.*\ncom.ssafy.seoulisland.notice.*\ncom.ssafy.seoulisland.npc.*' shared/customization.json
check $'tests\ncom.ssafy.seoulisland.racing.*' shared/racing-tracks/example.json
check none shared/frontend-only.json
# 10. the selector itself
check full scripts/backend-test-plan.sh
check full scripts/run-backend-tests.sh
check full scripts/backend-test-hubs.txt
# 11. CI config and cache scripts: self-tests only
check none .gitlab-ci.yml .gitlab/ci/pipeline.yml scripts/ci-pass-cache.sh scripts/ci-diff-base.sh scripts/ci-test-count.sh
# 12. build dependencies
check full backend/build.gradle
check full backend/gradle/wrapper/gradle-wrapper.properties
# 13. Python services: no backend test, a signal for the python-test job
check $'none\npython npc-relay' npc-relay/relay.py
check $'none\npython ai-worker' ai-worker/seoulisland_worker/loop.py
check $'tests\ncom.ssafy.seoulisland.survival.*\npython ai-worker\npython npc-relay' $app/survival/BattleMatch.java npc-relay/relay.py ai-worker/x.py
# 14. deploy scripts belong to their own checks
check none deploy/roles/ec2/seoulisland-deploy.sh

# 15. an unreadable diff base falls back to full
fallback="$(TEST_BASE_SHA=not-a-commit "$planner" 2>/dev/null)"
cases=$((cases + 1))
if [[ "$fallback" != "full" ]]; then
  echo "invalid diff base must fall back to full, got $fallback" >&2
  exit 1
fi

echo "backend test plan checks passed ($cases cases)"
