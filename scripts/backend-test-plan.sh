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
#
# 간단 규칙 (2026-11-02): MR 에서는 **바뀐 폴더(도메인 패키지)의 테스트만** 돈다. 공통 패키지 목록 · 역참조 · "많이 쓰이면 전체"
# 승격은 없앴다. 공통 코드가 다른 폴더를 깨뜨리는 것은 develop 에서 하루 한 번 도는 전체 테스트(파이프라인 스케줄)가 잡는다.
#   full     = 빌드 의존성(build.gradle · wrapper) 변경, MR `full-tests` 라벨, 하루 한 번 스케줄
#   compile  = 설정(application*.yml) · 진입점 · 테스트 없는 폴더: 컴파일 + 앱 기동 확인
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
    base="$(git merge-base HEAD origin/develop 2>/dev/null || true)"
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

declare -A patterns=()
declare -A signals=()
backend_changed=0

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
    # 설정 · 진입점: 컴파일 + 앱이 뜨는지(컨텍스트 스모크)만. 선택기 자체는 셀프 테스트(test-backend-test-plan.sh)가 본다.
    backend/src/main/resources/application*.yml|backend/src/main/resources/application*.yaml|backend/src/main/resources/*.properties|backend/src/test/resources/application*.yml|"$app_root"/SeoulIslandApplication.java)
      backend_changed=1
      ;;
    "$test_root"/*.java)
      backend_changed=1
      test_file_patterns "$file"
      ;;
    "$main_root"/*.java)
      backend_changed=1
      main_package_pattern "$file"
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
