#!/usr/bin/env bash
# Counts what a test run really executed, so "tests were selected but none ran" cannot pass as green.
#   ci-test-count.sh junit <dir>          print "tests skipped failed" summed over <dir>/TEST-*.xml (JUnit/Gradle)
#   ci-test-count.sh verify <plan> <dir>  exit 1 when <plan> is tests|full|compile and nothing ran; prints the counts
# A missing directory counts as 0 tests. An unreadable result file (no <testsuite tests=...>) exits 3.
set -euo pipefail

usage() {
  echo "Usage: $0 junit <dir> | verify <plan> <dir>" >&2
  exit 2
}

junit_counts() {
  local dir="$1" file tests skipped failures errors attrs
  local total=0 total_skipped=0 total_failed=0
  shopt -s nullglob
  for file in "$dir"/TEST-*.xml; do
    # Only the root <testsuite ...> element: Gradle writes one suite per class.
    attrs="$(grep -o -m1 '<testsuite [^>]*' "$file" || true)"
    tests="$(sed -n 's/.* tests="\([0-9][0-9]*\)".*/\1/p' <<< "$attrs")"
    if [[ -z "$tests" ]]; then
      echo "ci-test-count: unreadable test result $file" >&2
      return 3
    fi
    skipped="$(sed -n 's/.* skipped="\([0-9][0-9]*\)".*/\1/p' <<< "$attrs")"
    failures="$(sed -n 's/.* failures="\([0-9][0-9]*\)".*/\1/p' <<< "$attrs")"
    errors="$(sed -n 's/.* errors="\([0-9][0-9]*\)".*/\1/p' <<< "$attrs")"
    total=$((total + tests))
    total_skipped=$((total_skipped + ${skipped:-0}))
    total_failed=$((total_failed + ${failures:-0} + ${errors:-0}))
  done
  printf '%s %s %s\n' "$total" "$total_skipped" "$total_failed"
}

case "${1:-}" in
  junit)
    [[ $# -eq 2 ]] || usage
    junit_counts "$2"
    ;;
  verify)
    [[ $# -eq 3 ]] || usage
    plan="$2"
    counts="$(junit_counts "$3")"
    echo "$counts"
    read -r executed _ _ <<< "$counts"
    if [[ "$plan" == tests || "$plan" == full || "$plan" == compile ]] && (( executed == 0 )); then
      echo "ci-test-count: plan '$plan' selected tests but 0 were executed" >&2
      exit 1
    fi
    ;;
  *) usage ;;
esac
