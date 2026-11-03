#!/usr/bin/env bash
set -euo pipefail

# GitLab can omit the diff base for an MR whose changes were already merged.
# Fetch only the required commit; selectors compare trees and do not need its parents.
base="${TEST_BASE_SHA:-${CI_MERGE_REQUEST_DIFF_BASE_SHA:-}}"
if [[ -n "$base" ]]; then
  if ! git cat-file -e "$base^{commit}" 2>/dev/null; then
    git fetch --quiet --no-tags --depth=1 origin "$base"
  fi
  git rev-parse --verify "$base^{commit}"
else
  target="${CI_MERGE_REQUEST_TARGET_BRANCH_NAME:-develop}"
  git check-ref-format "refs/heads/$target" >/dev/null
  git fetch --quiet --no-tags --depth=1 origin "+refs/heads/$target:refs/remotes/origin/$target"
  git rev-parse --verify "refs/remotes/origin/$target^{commit}"
fi
