#!/usr/bin/env bash
set -euo pipefail

mode="git"
if [[ "${1:-}" == "--files" ]]; then
  mode="files"
  shift
fi

files=()
if [[ "$mode" == "files" ]]; then
  files=("$@")
else
  base="${TEST_BASE_SHA:-${CI_MERGE_REQUEST_DIFF_BASE_SHA:-}}"
  if [[ -z "$base" ]]; then
    base="$(git merge-base HEAD origin/main 2>/dev/null || true)"
  fi
  if [[ -z "$base" ]]; then
    echo full
    exit 0
  fi
  if ! changed="$(git diff --name-only --diff-filter=ACMRT "$base...HEAD" 2>/dev/null)"; then
    echo full
    exit 0
  fi
  if [[ -n "$changed" ]]; then
    mapfile -t files <<< "$changed"
  fi
fi

plan="none"
for file in "${files[@]}"; do
  file="${file#./}"
  case "$file" in
    backend/src/main/java/com/ssafy/seoulisland/survival/Battle*.java|backend/src/test/java/com/ssafy/seoulisland/survival/Battle*.java)
      [[ "$plan" == "none" ]] && plan="battle"
      ;;
    backend/*|shared/*|npc-relay/*|ai-worker/*|.gitlab-ci.yml|scripts/backend-test-plan.sh|scripts/run-backend-tests.sh)
      echo full
      exit 0
      ;;
  esac
done

echo "$plan"
