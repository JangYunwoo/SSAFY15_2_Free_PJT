#!/usr/bin/env bash
# Self-test for scripts/ci-test-count.sh and the zero-test guard in scripts/run-backend-tests.sh.
# Uses fake JUnit files and a fake gradlew, so no JVM is needed.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
count="$here/ci-test-count.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

fail() { echo "test-ci-test-count: $*" >&2; exit 1; }

suite() { # suite <dir> <name> <tests> <skipped> <failures> <errors>
  mkdir -p "$1"
  printf '<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="%s" tests="%s" skipped="%s" failures="%s" errors="%s" timestamp="2026-11-01T00:00:00" hostname="ci" time="0.1">\n<properties/>\n</testsuite>\n' \
    "$2" "$3" "$4" "$5" "$6" > "$1/TEST-$2.xml"
}

expect_exit() { # expect_exit <want> <command...>
  local want="$1" got=0
  shift
  "$@" > "$work/out" 2>&1 || got=$?
  [[ "$got" == "$want" ]] || { cat "$work/out" >&2; fail "expected exit $want, got $got for: $*"; }
}

# junit counting: none, three suites, broken file
[[ "$(bash "$count" junit "$work/missing")" == "0 0 0" ]] || fail "missing dir must count 0"
mkdir -p "$work/empty"
[[ "$(bash "$count" junit "$work/empty")" == "0 0 0" ]] || fail "empty dir must count 0"
suite "$work/three" a.ATest 2 1 0 0
suite "$work/three" b.BTest 1 0 1 1
suite "$work/three" c.CTest 0 0 0 0
[[ "$(bash "$count" junit "$work/three")" == "3 1 2" ]] || fail "three suites: got $(bash "$count" junit "$work/three")"
mkdir -p "$work/broken"
printf '<testsuite name="x"' > "$work/broken/TEST-x.xml"
expect_exit 3 bash "$count" junit "$work/broken"

# verify: selected but nothing ran fails; nothing selected passes
expect_exit 1 bash "$count" verify tests "$work/empty"
expect_exit 1 bash "$count" verify full "$work/missing"
expect_exit 0 bash "$count" verify none "$work/empty"
expect_exit 0 bash "$count" verify tests "$work/three"
expect_exit 3 bash "$count" verify tests "$work/broken"

# run-backend-tests.sh with a fake planner and a fake gradlew that writes $FAKE_TESTS results.
repo="$work/repo"
mkdir -p "$repo/scripts" "$repo/backend"
cp "$here/run-backend-tests.sh" "$here/ci-test-count.sh" "$here/run-backend-postgres-tests.sh" "$repo/scripts/"
cat > "$repo/scripts/backend-test-plan.sh" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' $FAKE_PLAN
EOF
cat > "$repo/backend/gradlew" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" > ../gradle-args
task=test
[[ " $* " == *" postgresTest "* ]] && task=postgresTest
mkdir -p "build/test-results/$task"
for ((i = 0; i < ${FAKE_TESTS:-0}; i++)); do
  printf '<testsuite name="T%s" tests="1" skipped="0" failures="0" errors="0">\n</testsuite>\n' "$i" > "build/test-results/$task/TEST-T$i.xml"
done
exit "${FAKE_STATUS:-0}"
EOF
chmod +x "$repo/scripts/"*.sh "$repo/backend/gradlew"
# LIGHT_TESTS 는 CI 잡 변수로 들어오므로 지우고, 가벼운 테스트 경우만 LIGHT=1 로 켠다
run() { env -u CI -u LIGHT_TESTS ${LIGHT:+LIGHT_TESTS=1} CI_REPORT_DIR="$repo/ci-report" bash "$repo/scripts/run-backend-tests.sh" "$@"; }
report() { cat "$repo/ci-report/backend.json"; }

FAKE_PLAN="none" expect_exit 0 run related
grep -q '"plan":"none".*"reason":"no backend code changed"' <<< "$(report)" || fail "none report: $(report)"

# compile: backend changed without covering tests → compile + one context smoke test, and it must really run.
FAKE_PLAN="compile" FAKE_TESTS=1 expect_exit 0 run related
grep -q -- 'compileJava compileTestJava test --tests com.ssafy.seoulisland.MigrationAndConstraintTest' "$repo/gradle-args" || fail "compile plan args: $(cat "$repo/gradle-args")"
FAKE_PLAN="compile" FAKE_TESTS=0 expect_exit 1 run related

# Signal lines (migration, python ...) are not passed to Gradle.
FAKE_PLAN="tests com.x.ATest migration python npc-relay" FAKE_TESTS=1 expect_exit 0 run related
[[ "$(cat "$repo/gradle-args")" == *'--tests com.x.ATest' ]] || fail "signals leaked into gradle args: $(cat "$repo/gradle-args")"
! grep -q 'migration\|python\|npc-relay' "$repo/gradle-args" || fail "signals leaked into gradle args"

FAKE_PLAN="tests com.x.ATest" FAKE_TESTS=2 expect_exit 0 run related
grep -q '"patterns":\["com.x.ATest"\].*"executed":2' <<< "$(report)" || fail "tests report: $(report)"

# A stale result from the previous run must not hide an empty run.
FAKE_PLAN="tests com.x.ATest" FAKE_TESTS=0 expect_exit 1 run related
grep -q '"reason":"selected but 0 executed".*"executed":0' <<< "$(report)" || fail "zero report: $(report)"

FAKE_PLAN="tests com.x.ATest" FAKE_TESTS=1 FAKE_STATUS=1 expect_exit 1 run related
grep -q '"reason":"test run failed"' <<< "$(report)" || fail "failed report: $(report)"

FAKE_PLAN="full" FAKE_TESTS=0 expect_exit 1 run full
FAKE_PLAN="full" FAKE_TESTS=3 expect_exit 0 run full

# Only PostgreSQL-tagged classes: the `test` task has nothing to select, so pass with a reason and do not call Gradle.
rm -f "$repo/gradle-args"
FAKE_PLAN="tests com.x.APostgresTest" expect_exit 0 run related
[[ ! -f "$repo/gradle-args" ]] || fail "postgres-only plan must not call gradle"
grep -q '"deferredPostgres":\["com.x.APostgresTest"\].*"reason":"only @Tag(postgres) tests selected' <<< "$(report)" || fail "postgres report: $(report)"

# MigrationUpgradeTest (@Tag("migration-upgrade")) is not a `test` task class either (10번 D-3).
rm -f "$repo/gradle-args"
FAKE_PLAN="tests com.x.MigrationUpgradeTest" expect_exit 0 run related
[[ ! -f "$repo/gradle-args" ]] || fail "migration-upgrade-only plan must not call gradle"
FAKE_PLAN="tests com.x.MigrationUpgradeTest com.x.BTest" FAKE_TESTS=1 expect_exit 0 run related
! grep -q 'MigrationUpgradeTest' "$repo/gradle-args" || fail "MigrationUpgradeTest must not be passed to test"

# Mixed: the regular class runs, the tagged one is reported as deferred.
FAKE_PLAN="tests com.x.APostgresTest com.x.BTest" FAKE_TESTS=1 expect_exit 0 run related
grep -q -- '--tests com.x.BTest' "$repo/gradle-args" || fail "mixed plan must pass BTest"
! grep -q 'APostgresTest' "$repo/gradle-args" || fail "mixed plan must not pass the postgres class to test"

# Shards: 5 classes (+1 postgres, +1 helper without tests) split in 2 never overlap and together cover every class.
shard="$here/backend-test-shard.sh"
fake_tests="$work/fake-tests"
mkdir -p "$fake_tests/com/x" "$fake_tests/com/y"
for name in com/x/ATest com/x/BTest com/x/CTest com/y/DTest com/y/ETest com/y/FPostgresTest com/y/MigrationUpgradeTest; do
  printf 'class T {\n  @Test void t() {}\n}\n' > "$fake_tests/$name.java"
done
printf 'class Helper {}\n' > "$fake_tests/com/x/Helper.java"
one="$(BACKEND_TEST_ROOT="$fake_tests" bash "$shard" 1/2)"
two="$(BACKEND_TEST_ROOT="$fake_tests" bash "$shard" 2/2)"
[[ -z "$(comm -12 <(sort <<< "$one") <(sort <<< "$two"))" ]] || fail "shards overlap: $one / $two"
[[ "$(sort <<< "$one"$'\n'"$two")" == $'com.x.ATest\ncom.x.BTest\ncom.x.CTest\ncom.y.DTest\ncom.y.ETest' ]] || fail "shards do not cover all classes: $one / $two"
[[ "$(BACKEND_TEST_ROOT="$fake_tests" bash "$shard" 1/1 | wc -l)" -eq 5 ]] || fail "1/1 must hold every class"
expect_exit 2 bash "$shard" 3/2
expect_exit 2 bash "$shard" 0/2
expect_exit 2 bash "$shard" two

# run-backend-tests.sh --shard: `full` and `tests` run only their shard (classes dealt round-robin); `compile` on shard 1.
cp "$shard" "$repo/scripts/"
mkdir -p "$repo/backend/src/test/java" && cp -r "$fake_tests/com" "$repo/backend/src/test/java/"
FAKE_PLAN="full" FAKE_TESTS=1 expect_exit 0 run full --shard 2/2
grep -q -- '--max-workers=1' "$repo/gradle-args" || fail "a full shard runs with one worker"
for class in $two; do grep -q -- "--tests $class" "$repo/gradle-args" || fail "shard 2 must pass $class"; done
for class in $one; do ! grep -q -- "--tests $class" "$repo/gradle-args" || fail "shard 2 must not pass $class"; done
rm -f "$repo/gradle-args"
# tests: the patterns expand to classes (com.x.* = A, B, C) and are dealt over the shards: 1/2 gets A, C · 2/2 gets B
FAKE_PLAN="tests com.x.*" FAKE_TESTS=1 expect_exit 0 run related --shard 2/2
grep -q -- '--max-workers=1' "$repo/gradle-args" || fail "a related shard runs with one worker"
grep -q -- '--tests com.x.BTest' "$repo/gradle-args" || fail "shard 2 must pass com.x.BTest: $(cat "$repo/gradle-args")"
! grep -q -- '--tests com.x.ATest\|--tests com.x.CTest\|--tests com.y' "$repo/gradle-args" || fail "shard 2 must only pass its share: $(cat "$repo/gradle-args")"
FAKE_PLAN="tests com.x.*" FAKE_TESTS=2 expect_exit 0 run related --shard 1/2
grep -q -- '--tests com.x.ATest' "$repo/gradle-args" && grep -q -- '--tests com.x.CTest' "$repo/gradle-args" || fail "shard 1 must pass A and C: $(cat "$repo/gradle-args")"
# A single class lands on shard 1; shard 2 has no share and does not call Gradle.
rm -f "$repo/gradle-args"
FAKE_PLAN="tests com.x.ATest" expect_exit 0 run related --shard 2/2
[[ ! -f "$repo/gradle-args" ]] || fail "shard 2 without a share must not call gradle"
grep -q '"shard":"2/2".*"reason":"affected tests: none on shard 2/2"' <<< "$(report)" || fail "shard 2 report: $(report)"
FAKE_PLAN="tests com.x.ATest" FAKE_TESTS=1 expect_exit 0 run related --shard 1/2
grep -q -- '--tests com.x.ATest' "$repo/gradle-args" || fail "shard 1 must pass the single class"
# compile stays on shard 1.
rm -f "$repo/gradle-args"
FAKE_PLAN="compile" expect_exit 0 run related --shard 2/2
[[ ! -f "$repo/gradle-args" ]] || fail "compile must not run on shard 2"
expect_exit 2 run related --shard bogus
# LIGHT_TESTS=1 (MR): server + DB tests are left for the daily run; a context smoke test runs once on shard 1 instead.
mkdir -p "$repo/backend/src/test/java/com/z"
printf 'class H {
  @SpringBootTest
  @Test void t() {}
}
' > "$repo/backend/src/test/java/com/z/HeavyTest.java"
printf 'class L {
  @Test void t() {}
}
' > "$repo/backend/src/test/java/com/z/LightTest.java"
rm -f "$repo/gradle-args"
LIGHT=1 FAKE_PLAN="tests com.z.*" FAKE_TESTS=2 expect_exit 0 run related --shard 1/2
grep -q -- '--tests com.z.LightTest' "$repo/gradle-args" || fail "light run must pass the light class: $(cat "$repo/gradle-args")"
! grep -q -- 'HeavyTest' "$repo/gradle-args" || fail "light run must not pass the heavy class"
grep -q -- '--tests com.ssafy.seoulisland.MigrationAndConstraintTest' "$repo/gradle-args" || fail "light run must add the context smoke test on shard 1"
rm -f "$repo/gradle-args"
LIGHT=1 FAKE_PLAN="tests com.z.HeavyTest" FAKE_TESTS=1 expect_exit 0 run related
grep -q -- '--tests com.ssafy.seoulisland.MigrationAndConstraintTest' "$repo/gradle-args" || fail "only heavy classes: the smoke test still runs"
rm -rf "$repo/backend/src/test/java/com/z"

# PostgreSQL-tagged tests (기본안 #5): migration SQL -> *Migration*, full -> all, other plans -> nothing.
pg() { env -u CI CI_REPORT_DIR="$repo/ci-report" bash "$repo/scripts/run-backend-postgres-tests.sh" "$@"; }
pg_report() { cat "$repo/ci-report/backend-postgres.json"; }
rm -f "$repo/gradle-args"
FAKE_PLAN="tests com.x.ATest" expect_exit 0 pg related
[[ ! -f "$repo/gradle-args" ]] || fail "a plan without migration must not run postgresTest"
grep -q '"selection":"none"' <<< "$(pg_report)" || fail "postgres none report: $(pg_report)"
FAKE_PLAN="tests com.x.MigrationTest migration" FAKE_TESTS=3 expect_exit 0 pg related
grep -q -- 'postgresTest --tests \*Migration\*' "$repo/gradle-args" || fail "migration plan args: $(cat "$repo/gradle-args")"
FAKE_PLAN="tests com.x.MigrationTest migration" FAKE_TESTS=0 expect_exit 1 pg related
grep -q '"reason":"selected but 0 executed"' <<< "$(pg_report)" || fail "postgres zero report: $(pg_report)"
FAKE_PLAN="full" FAKE_TESTS=2 expect_exit 0 pg related
[[ "$(cat "$repo/gradle-args")" == *'postgresTest' ]] || fail "full plan runs every postgres test: $(cat "$repo/gradle-args")"
FAKE_TESTS=2 FAKE_STATUS=1 expect_exit 1 pg full
expect_exit 1 bash "$count" verify compile "$work/empty"

echo "ci test count checks passed"
