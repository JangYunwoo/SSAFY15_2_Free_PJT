#!/usr/bin/env bash
# Prints the backend test classes of shard <i> out of <n> (1-based), one per line, for `gradlew test --tests`.
# Classes are sorted by name and dealt round-robin, so shards never overlap and together cover every class.
# @Tag("postgres") classes (*PostgresTest) are left out: the `test` task excludes them and they run in `postgresTest`.
# So is MigrationUpgradeTest (@Tag("migration-upgrade"), task `migrationUpgradeTest`).
# Gradle's class filter also selects @Nested inner classes of a listed class.
#   backend-test-shard.sh 1/2
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
test_root="${BACKEND_TEST_ROOT:-$root/backend/src/test/java}"
test_annotations='@(Test|ParameterizedTest|RepeatedTest|TestFactory)\b'

if [[ ! "${1:-}" =~ ^([0-9]+)/([0-9]+)$ ]] || (( BASH_REMATCH[1] < 1 || BASH_REMATCH[1] > BASH_REMATCH[2] )); then
  echo "Usage: $0 <i>/<n>  (1 <= i <= n)" >&2
  exit 2
fi
index="${BASH_REMATCH[1]}"
total="${BASH_REMATCH[2]}"

n=0
while IFS= read -r file; do
  class="${file#"$test_root"/}"
  class="${class%.java}"
  class="${class//\//.}"
  [[ "$class" == *PostgresTest || "$class" == *MigrationUpgradeTest ]] && continue
  if (( n % total == index - 1 )); then printf '%s\n' "$class"; fi
  n=$((n + 1))
done < <(grep -rlE --include='*.java' "$test_annotations" "$test_root" | LC_ALL=C sort)
