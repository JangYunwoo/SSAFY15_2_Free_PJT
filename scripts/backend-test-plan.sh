#!/usr/bin/env bash
# Prints the backend test plan for the changed files (run from the repository root):
#   full                       run every backend test
#   compile                    backend code changed but no test covers it: compile + one context smoke test
#   tests + <class patterns>   run these `gradlew test --tests` patterns
#   none                       nothing backend-related changed
# Lines after the first that are not class patterns are signals for other jobs:
#   migration                  Flyway SQL changed (PostgreSQL migration tests, 10번 D)
#   python npc-relay|ai-worker Python code changed (python-test job)
# The reason for `full` goes to stderr.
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

main_root="backend/src/main/java"
test_root="backend/src/test/java"
app_root="$main_root/com/ssafy/seoulisland"
test_annotations='@(Test|ParameterizedTest|RepeatedTest|TestFactory)\b'
hubs_file="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/backend-test-hubs.txt"
# Reverse references reaching this many domain packages mean a shared change: run everything.
full_threshold="${BACKEND_FULL_THRESHOLD:-12}"

declare -A patterns=()
declare -A signals=()
declare -A ref_domains=()
declare -A hubs=()
backend_changed=0

if [[ -f "$hubs_file" ]]; then
  while IFS= read -r line; do
    line="${line%%#*}"
    line="${line//[[:space:]]/}"
    if [[ -n "$line" ]]; then hubs["$line"]=1; fi
  done < "$hubs_file"
fi

promote() {
  echo "backend-test-plan: full ($1)" >&2
  echo full
  exit 0
}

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

# Top-level package under com.ssafy.seoulisland, or empty for the root package.
domain_of() {
  local relative="${1#"$app_root"/}"
  [[ "$relative" == "$1" || "$relative" != */* ]] && return 0
  printf '%s' "${relative%%/*}"
}

main_package_pattern() {
  local file="$1"
  local domain
  domain="$(domain_of "$file")"
  if [[ -z "$domain" ]]; then
    add_pattern 'com.ssafy.seoulisland.*'
  elif grep -rqlE --include='*.java' "$test_annotations" "$test_root/com/ssafy/seoulisland/$domain" 2>/dev/null; then
    add_pattern "com.ssafy.seoulisland.${domain}.*"
  fi
}

# One level of reverse references for a changed main class X: Java files that name it by its fully qualified name,
# import its package with '*', or sit in the same package and use its simple name. Referencing main files add their
# domain package (when it has tests) and count towards the full threshold; referencing test classes are selected.
reverse_references() {
  local file="$1"
  [[ -f "$file" ]] || return 0
  local relative="${file#"$main_root"/}"
  local class="${relative%.java}"
  local fqcn="${class//\//.}"
  local package="${fqcn%.*}" name="${fqcn##*.}" package_dir="${relative%/*}"
  local matched domain
  while IFS= read -r matched; do
    [[ -z "$matched" || "$matched" == "$file" ]] && continue
    case "$matched" in
      "$test_root"/*)
        if is_test_class "$matched"; then add_pattern "$(java_class_name "$matched")"; fi
        ;;
      "$main_root"/*)
        domain="$(domain_of "$matched")"
        if [[ -n "$domain" ]]; then ref_domains["$domain"]=1; fi
        main_package_pattern "$matched"
        ;;
    esac
  done < <(
    {
      grep -rlE --include='*.java' "(^|[^A-Za-z0-9_.])${fqcn//./\\.}([^A-Za-z0-9_]|$)" "$main_root" "$test_root" 2>/dev/null || true
      grep -rlE --include='*.java' "^import ${package//./\\.}\.\*;" "$main_root" "$test_root" 2>/dev/null \
        | xargs -r grep -lw -- "$name" 2>/dev/null || true
      find "$main_root/$package_dir" "$test_root/$package_dir" -maxdepth 1 -name '*.java' 2>/dev/null \
        | xargs -r grep -lw -- "$name" 2>/dev/null || true
    } | LC_ALL=C sort -u
  )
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
    done < <(grep -rlF --include='*.java' -- "$needle" "$main_root" 2>/dev/null || true)
  done
}

for file in "${files[@]}"; do
  file="${file#./}"
  case "$file" in
    backend/build.gradle|backend/settings.gradle|backend/gradle.properties|backend/gradle/wrapper/*)
      promote "build dependencies: $file"
      ;;
    # 10번 기본안 #3: the selector itself decides what runs, so a change to it runs everything.
    scripts/backend-test-plan.sh|scripts/run-backend-tests.sh|scripts/backend-test-hubs.txt)
      promote "test selector: $file"
      ;;
    backend/src/main/resources/application*.yml|backend/src/main/resources/application*.yaml|backend/src/main/resources/*.properties|backend/src/test/resources/application*.yml)
      promote "application configuration: $file"
      ;;
    "$app_root"/SeoulIslandApplication.java)
      promote "application entry point: $file"
      ;;
    "$test_root"/*.java)
      backend_changed=1
      test_file_patterns "$file"
      ;;
    "$main_root"/*.java)
      backend_changed=1
      domain="$(domain_of "$file")"
      if [[ -n "$domain" && -n "${hubs[$domain]:-}" ]]; then
        promote "hub package $domain (scripts/backend-test-hubs.txt): $file"
      fi
      main_package_pattern "$file"
      reverse_references "$file"
      ;;
    backend/src/main/resources/db/migration/*.sql)
      backend_changed=1
      add_pattern 'com.ssafy.seoulisland.*Migration*Test'
      signals[migration]=1
      ;;
    backend/src/main/resources/npc/*)
      backend_changed=1
      main_package_pattern "$app_root/npc/Npc.java"
      ;;
    backend/*)
      backend_changed=1
      ;;
    shared/*)
      shared_patterns "$file"
      ;;
    npc-relay/*)
      signals["python npc-relay"]=1
      ;;
    ai-worker/*)
      signals["python ai-worker"]=1
      ;;
  esac
done

if (( ${#ref_domains[@]} >= full_threshold )); then
  promote "reverse references reach ${#ref_domains[@]} domain packages (>= $full_threshold)"
fi

# A class inside a selected domain package is already covered by that package's pattern.
for pattern in "${!patterns[@]}"; do
  rest="${pattern#com.ssafy.seoulisland.}"
  if [[ "$rest" == "$pattern" || "$rest" != *.* || "$rest" == *'*'* ]]; then continue; fi
  if [[ -n "${patterns["com.ssafy.seoulisland.${rest%%.*}.*"]:-}" ]]; then unset "patterns[$pattern]"; fi
done

if (( ${#patterns[@]} > 0 )); then
  echo tests
  printf '%s\n' "${!patterns[@]}" | LC_ALL=C sort
elif (( backend_changed )); then
  echo compile
else
  echo none
fi
if (( ${#signals[@]} > 0 )); then
  printf '%s\n' "${!signals[@]}" | LC_ALL=C sort
fi
