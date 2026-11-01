#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mode="${1:-related}"
results="$root/backend/build/test-results/test"
report_dir="${CI_REPORT_DIR:-$root/ci-report}"
started=$SECONDS

# In CI a failing suite stops at the first failure so it frees the shared runner slot sooner.
test_task=(test)
[[ -n "${CI:-}" ]] && test_task+=(--fail-fast)

case "$mode" in
  full) plan=(full) ;;
  related) mapfile -t plan < <("$root/scripts/backend-test-plan.sh") ;;
  *) echo "Usage: $0 [related|full]" >&2; exit 2 ;;
esac

json_list() {
  local out="" item
  for item in "$@"; do out+="${out:+,}\"${item//\"/\\\"}\""; done
  printf '[%s]' "$out"
}

# ci-report/backend.json: what was selected, why, and what really ran (for the MR report job).
write_report() {
  local reason="$1" executed="$2" skipped="$3" failed="$4"
  mkdir -p "$report_dir"
  printf '{"plan":"%s","patterns":%s,"deferredPostgres":%s,"reason":"%s","executed":%s,"skipped":%s,"failed":%s,"seconds":%s}\n' \
    "${plan[0]}" "$(json_list "${selected_patterns[@]}")" "$(json_list "${deferred[@]}")" \
    "${reason//\"/\\\"}" "$executed" "$skipped" "$failed" "$((SECONDS - started))" > "$report_dir/backend.json"
}

# Runs Gradle, then fails when the plan selected tests but the result files show none executed.
run_gradle() {
  local reason="$1" status=0 counts="" executed=0 skipped=0 failed=0 verify=0
  shift
  # Stale result files from an earlier run must not count as executed tests.
  rm -rf "$results"
  (cd "$root/backend" && ./gradlew "$@") || status=$?
  counts="$(bash "$root/scripts/ci-test-count.sh" verify "${plan[0]}" "$results")" || verify=$?
  if [[ -n "$counts" ]]; then read -r executed skipped failed <<< "$counts"; fi
  if (( status != 0 )); then
    reason="test run failed"
  elif (( verify != 0 )); then
    reason="selected but 0 executed"
    status=1
  fi
  write_report "$reason" "$executed" "$skipped" "$failed"
  echo "Backend tests: executed=$executed skipped=$skipped failed=$failed ($reason)"
  return "$status"
}

selected_patterns=()
deferred=()

case "${plan[0]}" in
  none)
    echo "No backend tests are affected."
    write_report "no changed file maps to a backend test" 0 0 0
    ;;
  tests)
    args=(--build-cache --no-daemon --max-workers=2 "${test_task[@]}")
    for pattern in "${plan[@]:1}"; do
      # *PostgresTest classes carry @Tag("postgres") and are excluded from the `test` task (they run in `postgresTest`).
      if [[ "$pattern" == *PostgresTest ]]; then
        deferred+=("$pattern")
        continue
      fi
      selected_patterns+=("$pattern")
      args+=(--tests "$pattern")
    done
    if (( ${#selected_patterns[@]} == 0 )); then
      # Nothing left for the `test` task: nothing to select, so pass and say where the tagged tests run.
      echo "Only PostgreSQL-tagged tests are affected (${deferred[*]}); run them with: cd backend && ./gradlew postgresTest --tests <class>"
      write_report "only @Tag(postgres) tests selected; deferred to postgresTest" 0 0 0
      exit 0
    fi
    echo "Running affected backend tests: ${selected_patterns[*]}"
    if (( ${#deferred[@]} > 0 )); then echo "Deferred to postgresTest: ${deferred[*]}"; fi
    run_gradle "changed files map to selected tests" "${args[@]}"
    ;;
  full)
    echo "Running full backend suite."
    run_gradle "full suite" --build-cache --no-daemon --max-workers=2 "${test_task[@]}"
    ;;
  *)
    echo "Unknown backend test plan: ${plan[*]}" >&2
    exit 2
    ;;
esac
