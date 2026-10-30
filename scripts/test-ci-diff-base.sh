#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
helper="$root/scripts/ci-diff-base.sh"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/ci-diff-base.XXXXXX")"
case "$scratch" in "${TMPDIR:-/tmp}"/ci-diff-base.*) ;; *) exit 1 ;; esac
trap 'rm -rf -- "$scratch"' EXIT
git init -q -b main "$scratch/origin"
git -C "$scratch/origin" config user.email ci-test@example.invalid
git -C "$scratch/origin" config user.name CI-test
echo base > "$scratch/origin/value.txt"
git -C "$scratch/origin" add value.txt
git -C "$scratch/origin" commit -qm base
base="$(git -C "$scratch/origin" rev-parse HEAD)"
for revision in 1 2 3; do
  echo "$revision" > "$scratch/origin/value.txt"
  git -C "$scratch/origin" commit -qam "revision $revision"
done
tip="$(git -C "$scratch/origin" rev-parse HEAD)"
git -c protocol.file.allow=always clone -q --depth=1 "file://$scratch/origin" "$scratch/clone"
cd "$scratch/clone"
git config protocol.file.allow always
if git cat-file -e "$base^{commit}" 2>/dev/null; then echo 'expected a shallow clone' >&2; exit 1; fi
# An explicit MR base missing from depth=1 is hydrated without fetching the history.
actual="$(TEST_BASE_SHA="$base" bash "$helper")"
[[ "$actual" == "$base" ]]
[[ "$(git diff --name-only "$actual..HEAD")" == value.txt ]]
# Empty diff-base variables (already merged MR) use the fetched target tree.
actual="$(TEST_BASE_SHA= CI_MERGE_REQUEST_DIFF_BASE_SHA= CI_MERGE_REQUEST_TARGET_BRANCH_NAME=main bash "$helper")"
[[ "$actual" == "$tip" ]]
[[ -z "$(git diff --name-only "$actual..HEAD")" ]]
# Fetch failures and invalid branch names must stop CI, never silently skip tests.
if TEST_BASE_SHA=missing-commit bash "$helper" >/dev/null 2>&1; then exit 1; fi
if TEST_BASE_SHA= CI_MERGE_REQUEST_DIFF_BASE_SHA= CI_MERGE_REQUEST_TARGET_BRANCH_NAME=missing bash "$helper" >/dev/null 2>&1; then exit 1; fi
if TEST_BASE_SHA= CI_MERGE_REQUEST_DIFF_BASE_SHA= CI_MERGE_REQUEST_TARGET_BRANCH_NAME='main:bad' bash "$helper" >/dev/null 2>&1; then exit 1; fi
echo 'CI diff base checks passed'
