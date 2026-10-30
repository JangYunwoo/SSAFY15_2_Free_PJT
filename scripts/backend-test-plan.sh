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
    echo "backend-test-plan: no diff base, running full suite" >&2
    echo full
    exit 0
  fi
  # Shallow CI clones may miss the base; it is already the merge base, so a two-dot diff is enough.
  git cat-file -e "$base^{commit}" 2>/dev/null || git fetch -q --no-tags --depth=1 origin "$base" 2>/dev/null || true
  if ! changed="$(git diff --name-only --diff-filter=ACMRT "$base" HEAD 2>/dev/null)"; then
    echo "backend-test-plan: cannot diff $base..HEAD, running full suite" >&2
    echo full
    exit 0
  fi
  if [[ -n "$changed" ]]; then
    mapfile -t files <<< "$changed"
  fi
fi

test_root="backend/src/test/java"
test_annotations='@(Test|ParameterizedTest|RepeatedTest|TestFactory)\b'

declare -A patterns=()

add_pattern() {
  patterns["$1"]=1
}

java_class_name() {
  local file="$1"
  file="${file#"$test_root"/}"
  file="${file%.java}"
  printf '%s' "${file//\//.}"
}

# Gradle fails when no test matches the filter, so only real test classes are selected.
is_test_class() {
  [[ -f "$1" ]] && grep -qE "$test_annotations" "$1"
}

tests_referencing() {
  local word="$1"
  local matched
  while IFS= read -r matched; do
    if is_test_class "$matched"; then add_pattern "$(java_class_name "$matched")"; fi
  done < <(grep -rlw --include='*.java' -- "$word" "$test_root" 2>/dev/null || true)
}

test_file_patterns() {
  local file="$1"
  if is_test_class "$file"; then
    add_pattern "$(java_class_name "$file")"
  elif [[ -f "$file" ]]; then
    local name="${file##*/}"
    tests_referencing "${name%.java}"
  fi
}

main_package_pattern() {
  local file="$1"
  local relative="${file#backend/src/main/java/com/ssafy/seoulisland/}"
  local domain="${relative%%/*}"
  if [[ "$relative" == "$file" || "$domain" == "$relative" ]]; then
    add_pattern 'com.ssafy.seoulisland.*'
  elif grep -rqlE --include='*.java' "$test_annotations" "$test_root/com/ssafy/seoulisland/$domain" 2>/dev/null; then
    add_pattern "com.ssafy.seoulisland.${domain}.*"
  fi
}

shared_patterns() {
  local file="$1"
  local relative="${file#shared/}"
  local name="${file##*/}"
  local needles=("$name")
  [[ "$relative" == */* ]] && needles+=("${relative%%/*}/")
  local needle matched

  for needle in "${needles[@]}"; do
    while IFS= read -r matched; do
      if is_test_class "$matched"; then add_pattern "$(java_class_name "$matched")"; fi
    done < <(grep -rlF --include='*.java' -- "$needle" "$test_root" 2>/dev/null || true)

    while IFS= read -r matched; do
      main_package_pattern "$matched"
    done < <(grep -rlF --include='*.java' -- "$needle" backend/src/main/java 2>/dev/null || true)
  done
}

for file in "${files[@]}"; do
  file="${file#./}"
  case "$file" in
    backend/build.gradle|backend/settings.gradle|backend/gradle.properties|backend/gradle/wrapper/*)
      echo full
      exit 0
      ;;
    "$test_root"/*.java)
      test_file_patterns "$file"
      ;;
    backend/src/main/java/*.java)
      main_package_pattern "$file"
      ;;
    backend/src/main/resources/db/migration/*.sql)
      add_pattern 'com.ssafy.seoulisland.*Migration*Test'
      ;;
    backend/src/main/resources/npc/*)
      main_package_pattern backend/src/main/java/com/ssafy/seoulisland/npc/Npc.java
      ;;
    shared/*)
      shared_patterns "$file"
      ;;
  esac
done

if (( ${#patterns[@]} == 0 )); then
  echo none
  exit 0
fi

echo tests
printf '%s\n' "${!patterns[@]}" | LC_ALL=C sort
