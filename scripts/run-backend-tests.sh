#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mode="${1:-related}"
# --shard i/n: a `full` plan runs only shard i of the test classes (scripts/backend-test-shard.sh).
# A `tests` plan is also split (2026-11-02): its patterns are expanded to test classes and dealt round-robin,
# so a big MR touching several packages uses both CI slots instead of one. `compile` runs on shard 1 only.
shard=""
if [[ "${2:-}" == --shard ]]; then
  shard="${3:-}"
  [[ "$shard" =~ ^[0-9]+/[0-9]+$ ]] || { echo "Usage: $0 [related|full] [--shard i/n]" >&2; exit 2; }
fi
results="$root/backend/build/test-results/test"
report_dir="${CI_REPORT_DIR:-$root/ci-report}"
started=$SECONDS

# In CI a failing suite stops at the first failure so it frees the shared runner slot sooner.
test_task=(test)
[[ -n "${CI:-}" ]] && test_task+=(--fail-fast)

case "$mode" in
  full) plan=(full) ;;
  related) mapfile -t plan < <("$root/scripts/backend-test-plan.sh") ;;
  *) echo "Usage: $0 [related|full] [--shard i/n]" >&2; exit 2 ;;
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
  printf '{"plan":"%s","shard":"%s","patterns":%s,"deferredPostgres":%s,"reason":"%s","executed":%s,"skipped":%s,"failed":%s,"seconds":%s}\n' \
    "${plan[0]}" "$shard" "$(json_list "${selected_patterns[@]}")" "$(json_list "${deferred[@]}")" \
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

if [[ -n "$shard" && "${plan[0]}" == compile && "${shard%%/*}" != 1 ]]; then
  echo "Backend plan is '${plan[0]}', which runs whole on shard 1; nothing to do on shard $shard."
  write_report "plan '${plan[0]}' runs on shard 1 only" 0 0 0
  exit 0
fi

case "${plan[0]}" in
  none)
    echo "No backend tests are affected."
    write_report "no backend code changed" 0 0 0
    ;;
  compile)
    # Backend code changed but no test covers it: compile everything and start the application context once.
    selected_patterns=(com.ssafy.seoulisland.MigrationAndConstraintTest)
    echo "No test covers the changed backend files; compiling and running the context smoke test ${selected_patterns[0]}."
    run_gradle "backend changed without covering tests: compile + context smoke" \
      --build-cache --no-daemon --max-workers=2 compileJava compileTestJava "${test_task[@]}" --tests "${selected_patterns[0]}"
    ;;
  tests)
    args=(--build-cache --no-daemon --max-workers=2 "${test_task[@]}")
    for pattern in "${plan[@]:1}"; do
      # Signal lines for other jobs (`migration`, `python ...`) are not class patterns.
      [[ "$pattern" == com.* ]] || continue
      # *PostgresTest classes carry @Tag("postgres") and are excluded from the `test` task (they run in `postgresTest`).
      # MigrationUpgradeTest carries @Tag("migration-upgrade") and runs in `migrationUpgradeTest` (scripts/migration-upgrade-check.sh).
      if [[ "$pattern" == *PostgresTest || "$pattern" == *MigrationUpgradeTest ]]; then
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
    if [[ -n "$shard" || -n "${LIGHT_TESTS:-}" ]]; then
      # 패턴을 실제 테스트 클래스로 펼쳐 칸마다 나눈다 (이름순으로 하나씩 번갈아). 칸에 몫이 없으면 그냥 끝.
      # LIGHT_TESTS=1 (MR, 2026-11-02): 서버 · DB 를 띄우는 무거운 테스트(@SpringBootTest · Testcontainers)는 빼고
      # 가벼운 테스트만. 무거운 것을 하나라도 뺐으면 앱이 뜨는지만 1/2 칸에서 한 번 본다 (MigrationAndConstraintTest).
      # 무거운 테스트 전부는 하루 한 번 스케줄 전체 테스트에서 돈다.
      [[ -n "$shard" ]] || shard="1/1"
      index="${shard%%/*}" total="${shard##*/}" n=0 mine=() heavy=0
      test_src="$root/backend/src/test/java"
      while IFS= read -r cls; do
        for pattern in "${selected_patterns[@]}"; do
          # shellcheck disable=SC2053  # 패턴은 글롭으로 맞춘다 (com.x.admin.* 은 하위 패키지까지)
          if [[ "$cls" == $pattern ]]; then
            if [[ -n "${LIGHT_TESTS:-}" ]] && grep -qE '@SpringBootTest|@DataJpaTest|@WebMvcTest|PostgresInitializer|Testcontainers' "$test_src/${cls//.//}.java" 2>/dev/null; then
              heavy=$((heavy + 1))
              break
            fi
            if (( n % total == index - 1 )); then mine+=("$cls"); fi
            n=$((n + 1))
            break
          fi
        done
      done < <(bash "$root/scripts/backend-test-shard.sh" 1/1)
      if (( heavy > 0 )) && (( index == 1 )); then
        echo "Light tests only: $heavy heavy test classes (server + DB) wait for the daily full run; one context smoke test instead."
        mine+=(com.ssafy.seoulisland.MigrationAndConstraintTest)
      fi
      if (( ${#mine[@]} == 0 )); then
        echo "Affected backend tests (${selected_patterns[*]}): nothing for shard $shard (${n} classes in all)."
        write_report "affected tests: none on shard $shard" 0 0 0
        exit 0
      fi
      selected_patterns=("${mine[@]}")
      args=(--build-cache --no-daemon --max-workers=1 "${test_task[@]}")
      for pattern in "${mine[@]}"; do args+=(--tests "$pattern"); done
      echo "Running affected backend tests, shard $shard: ${#mine[@]} of ${n} classes."
    else
      echo "Running affected backend tests: ${selected_patterns[*]}"
    fi
    if (( ${#deferred[@]} > 0 )); then echo "Deferred to postgresTest: ${deferred[*]}"; fi
    run_gradle "changed files map to selected tests" "${args[@]}"
    ;;
  full)
    if [[ -z "$shard" ]]; then
      echo "Running full backend suite."
      run_gradle "full suite" --build-cache --no-daemon --max-workers=2 "${test_task[@]}"
    else
      mapfile -t selected_patterns < <(bash "$root/scripts/backend-test-shard.sh" "$shard")
      if (( ${#selected_patterns[@]} == 0 )); then
        echo "Backend shard $shard has no test classes." >&2
        write_report "shard $shard has no test classes" 0 0 0
        exit 1
      fi
      args=(--build-cache --no-daemon --max-workers=1 "${test_task[@]}")
      for pattern in "${selected_patterns[@]}"; do args+=(--tests "$pattern"); done
      echo "Running full backend suite, shard $shard: ${#selected_patterns[@]} test classes."
      run_gradle "full suite shard $shard" "${args[@]}"
    fi
    ;;
  *)
    echo "Unknown backend test plan: ${plan[*]}" >&2
    exit 2
    ;;
esac
