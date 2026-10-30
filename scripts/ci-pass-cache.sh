#!/usr/bin/env bash
# Remembers test jobs that already passed on the same inputs so an MR push that does not touch them skips the rerun.
#   ci-pass-cache.sh check <job> <path>...   exit 0 when this exact input already passed
#   ci-pass-cache.sh mark  <job> <path>...   record a pass (call as the job's last step)
# The key covers the job, its test mode, the MR diff base and the Git tree of every listed path,
# so any change under those paths, a different base, or a bumped PASS_CACHE_VERSION reruns the tests.
set -euo pipefail

action="${1:-}"
job="${2:-}"
if [[ "$action" != check && "$action" != mark || -z "$job" || $# -lt 3 ]]; then
  echo "Usage: $0 check|mark <job> <path>..." >&2
  exit 2
fi
shift 2

root="$(git rev-parse --show-toplevel)"
dir="${PASS_CACHE_DIR:-${CI_PROJECT_DIR:-$root}/.ci-passed}"

key="$(
  {
    printf 'version=%s\njob=%s\nmode=%s\nbase=%s\n' \
      "${PASS_CACHE_VERSION:-1}" "$job" "${TEST_MODE:-}" "${CI_MERGE_REQUEST_DIFF_BASE_SHA:-}"
    git -C "$root" ls-tree HEAD -- "$@"
  } | sha256sum | cut -c1-40
)"
marker="$dir/$job-$key"

if [[ "$action" == check ]]; then
  if [[ -f "$marker" ]]; then
    echo "$job already passed on these inputs (pass $key); skipping tests."
    exit 0
  fi
  exit 1
fi

mkdir -p "$dir"
printf '%s\n' "${CI_COMMIT_SHA:-$(git -C "$root" rev-parse HEAD)}" > "$marker"
echo "$job pass recorded ($key)."
