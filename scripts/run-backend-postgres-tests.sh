#!/usr/bin/env bash
# Runs the @Tag("postgres") backend tests (Gradle `postgresTest`, Testcontainers PostgreSQL) when the plan needs them.
# 10번 기본안 #5:
#   plan `full`                    -> every postgres-tagged test
#   Flyway SQL changed (migration) -> the PostgreSQL migration tests (*Migration*)
#   anything else                  -> nothing (the domain postgres tests wait for `full`)
#   run-backend-postgres-tests.sh [related|full]
# Fails when it selected tests but none executed (scripts/ci-test-count.sh). Writes ci-report/backend-postgres.json.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mode="${1:-related}"
results="$root/backend/build/test-results/postgresTest"
report_dir="${CI_REPORT_DIR:-$root/ci-report}"
started=$SECONDS

case "$mode" in
  full) plan=(full) ;;
  related) mapfile -t plan < <(cd "$root" && bash scripts/backend-test-plan.sh) ;;
  *) echo "Usage: $0 [related|full]" >&2; exit 2 ;;
esac

report() { # report <selection> <reason> <executed> <failed>
  mkdir -p "$report_dir"
  printf '{"plan":"%s","selection":"%s","reason":"%s","executed":%s,"failed":%s,"seconds":%s}\n' \
    "${plan[0]}" "$1" "$2" "$3" "$4" "$((SECONDS - started))" > "$report_dir/backend-postgres.json"
}

args=(--build-cache --no-daemon --max-workers=1 postgresTest)
[[ -n "${CI:-}" ]] && args+=(--fail-fast)
if [[ "${plan[0]}" == full ]]; then
  selection="all"
elif printf '%s\n' "${plan[@]:1}" | grep -qx migration; then
  selection="*Migration*"
  args+=(--tests '*Migration*')
else
  echo "No PostgreSQL tests needed for plan '${plan[0]}' (they run on Flyway SQL changes and on full)."
  report none "plan ${plan[0]} without migration" 0 0
  exit 0
fi

echo "Running PostgreSQL-tagged backend tests: $selection"
rm -rf "$results"
status=0
(cd "$root/backend" && ./gradlew "${args[@]}") || status=$?
verify=0
counts="$(bash "$root/scripts/ci-test-count.sh" verify tests "$results")" || verify=$?
read -r executed _ failed <<< "${counts:-0 0 0}"
reason="postgres tests for plan ${plan[0]}"
if (( status != 0 )); then
  reason="test run failed"
elif (( verify != 0 )); then
  reason="selected but 0 executed"
  status=1
fi
report "$selection" "$reason" "${executed:-0}" "${failed:-0}"
echo "PostgreSQL tests: executed=${executed:-0} failed=${failed:-0} ($reason)"
exit "$status"
