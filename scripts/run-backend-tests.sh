#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mode="${1:-related}"

# In CI a failing suite stops at the first failure so it frees the shared runner slot sooner.
test_task=(test)
[[ -n "${CI:-}" ]] && test_task+=(--fail-fast)

case "$mode" in
  full) plan=(full) ;;
  related) mapfile -t plan < <("$root/scripts/backend-test-plan.sh") ;;
  *) echo "Usage: $0 [related|full]" >&2; exit 2 ;;
esac

case "${plan[0]}" in
  none)
    echo "No backend tests are affected."
    ;;
  tests)
    args=(--build-cache --no-daemon --max-workers=2 "${test_task[@]}")
    selected=0
    for pattern in "${plan[@]:1}"; do
      # *PostgresTest classes carry @Tag("postgres") and are excluded from the `test` task
      # (they run in `postgresTest`). Passing them alone makes Gradle fail with "No tests found".
      [[ "$pattern" == *PostgresTest ]] && continue
      args+=(--tests "$pattern")
      selected=$((selected + 1))
    done
    if (( selected == 0 )); then
      echo "Only PostgreSQL-tagged tests are affected (${plan[*]:1}); run them with: cd backend && ./gradlew postgresTest --tests <class>"
      exit 0
    fi
    echo "Running affected backend tests: ${plan[*]:1}"
    (cd "$root/backend" && ./gradlew "${args[@]}")
    ;;
  full)
    echo "Running full backend suite."
    (cd "$root/backend" && ./gradlew --build-cache --no-daemon --max-workers=2 "${test_task[@]}")
    ;;
  *)
    echo "Unknown backend test plan: ${plan[*]}" >&2
    exit 2
    ;;
esac
