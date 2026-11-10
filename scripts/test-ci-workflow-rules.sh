#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pipeline="$root/.gitlab/ci/pipeline.yml"
workflow="$(sed -n '/^workflow:/,/^stages:/p' "$pipeline" | tr -d '\r')"

require_rule() {
  local rule="$1"
  grep -Fqx -- "    - if: $rule" <<<"$workflow" || {
    echo "missing workflow rule: $rule" >&2
    exit 1
  }
}

reject_rule() {
  local rule="$1"
  if grep -Fqx -- "    - if: $rule" <<<"$workflow"; then
    echo "forbidden workflow rule: $rule" >&2
    exit 1
  fi
}

# Both feature -> develop and develop -> master MRs run the affected-test pipeline.
require_rule "'\$CI_PIPELINE_SOURCE == \"merge_request_event\" && \$CI_MERGE_REQUEST_TARGET_BRANCH_NAME == \"develop\"'"
require_rule "'\$CI_PIPELINE_SOURCE == \"merge_request_event\" && \$CI_MERGE_REQUEST_TARGET_BRANCH_NAME == \"master\"'"
reject_rule '\$CI_PIPELINE_SOURCE == "merge_request_event"'
require_rule "'\$CI_PIPELINE_SOURCE == \"schedule\" && \$NIGHTLY_MASTER_PROMOTION == \"true\"'"
reject_rule "'\$CI_PIPELINE_SOURCE == \"merge_request_event\" && \$CI_MERGE_REQUEST_TARGET_BRANCH_NAME == \"main\"'"

# Only a master push creates the production deployment pipeline. main is retained without deployment.
require_rule "'\$CI_COMMIT_BRANCH == \"master\" && \$CI_PIPELINE_SOURCE == \"push\"'"
reject_rule "'\$CI_COMMIT_BRANCH == \"main\" && \$CI_PIPELINE_SOURCE == \"push\"'"

# The promotion schedule itself only creates a guarded MR. Its MR pipeline owns the affected-test gate.
promotion="$(sed -n '/^nightly-master-promotion:/,/^[A-Za-z0-9_.-]\+:/p' "$pipeline" | tr -d '\r')"
grep -Fq 'node scripts/nightly-master-promotion.mjs' <<<"$promotion" || { echo "nightly promotion job missing" >&2; exit 1; }
[[ "$(grep -Fxc "    - if: '\$CI_PIPELINE_SOURCE == \"schedule\" && \$NIGHTLY_MASTER_PROMOTION == \"true\"'" "$pipeline")" -ge 5 ]] || {
  echo "nightly schedule must be isolated from the three direct test jobs" >&2
  exit 1
}

# 2026-11-09: MR affected backend tests run in ONE job (one compile), serialized across pipelines on the shared runner;
# only full runs (schedule, `full-tests` label) split into two shards.
# No pipes whose reader stops early: under `set -o pipefail` the writer's SIGPIPE fails the script
# with exit 141 and no message (e.g. `tr | awk '{exit}'`, `grep | grep -q`).
job_block() { awk -v job="$1:" '{gsub(/\r/, "")} $0 == job {on=1; print; next} on && /^[A-Za-z0-9_.-]+:/ {exit} on {print}' "$pipeline"; }
backend_mr="$(job_block backend-test)"
backend_full="$(job_block backend-test-full)"
frontend="$(job_block frontend-test)"
[[ -n "$backend_mr" && -n "$backend_full" ]] || { echo "backend-test and backend-test-full jobs are required" >&2; exit 1; }
if grep -Eq '^  parallel:' <<<"$backend_mr"; then echo "MR backend-test must be a single job (no parallel)" >&2; exit 1; fi
grep -Fqx '  resource_group: ec2-test-backend' <<<"$backend_mr" || { echo "backend-test needs resource_group ec2-test-backend" >&2; exit 1; }
grep -Fqx '  resource_group: ec2-test-frontend' <<<"$frontend" || { echo "frontend-test needs resource_group ec2-test-frontend" >&2; exit 1; }
grep -Fqx '  parallel: 2' <<<"$backend_full" || { echo "backend-test-full keeps the 2-shard full run" >&2; exit 1; }
for rule in '    - if: $CI_PIPELINE_SOURCE == "schedule"' "    - if: '\$CI_PIPELINE_SOURCE == \"merge_request_event\" && \$CI_MERGE_REQUEST_LABELS =~ /(^|,)full-tests(,|\$)/'"; do
  grep -Fqx -- "$rule" <<<"$backend_full" || { echo "backend-test-full must run for: $rule" >&2; exit 1; }
  # The MR job stands down for full runs so a full pipeline never compiles three times.
  rule_and_next="$(grep -A1 -Fx -- "$rule" <<<"$backend_mr" || true)"
  grep -Fqx '      when: never' <<<"$rule_and_next" || { echo "backend-test must not run for: $rule" >&2; exit 1; }
done
grep -Fq 'TEST_MODE: full' <<<"$backend_full" || { echo "backend-test-full must use TEST_MODE full" >&2; exit 1; }
grep -Fq 'TEST_MODE: related' <<<"$backend_mr" || { echo "backend-test must use TEST_MODE related" >&2; exit 1; }
grep -Fq 'bash scripts/run-backend-tests.sh "$TEST_MODE"' "$pipeline" || { echo "single-job backend run missing" >&2; exit 1; }
grep -Fq "git show FETCH_HEAD:frontend/scripts/run-tests.mjs" <<<"$frontend" || { echo "frontend-test must use develop's selector" >&2; exit 1; }

# A successful master deployment is followed by a guarded master -> develop backmerge.
deploy_stage_line="$(grep -n '^  - deploy$' "$pipeline" | cut -d: -f1)"
sync_stage_line="$(grep -n '^  - sync$' "$pipeline" | cut -d: -f1)"
[[ -n "$deploy_stage_line" && -n "$sync_stage_line" && "$deploy_stage_line" -lt "$sync_stage_line" ]] || {
  echo "sync stage must run after deploy" >&2
  exit 1
}
backmerge="$(sed -n '/^master-develop-backmerge:/,$p' "$pipeline" | tr -d '\r')"
grep -Fq '  stage: sync' <<<"$backmerge" || { echo "master backmerge must use the sync stage" >&2; exit 1; }
grep -Fq "    - if: '\$CI_COMMIT_BRANCH == \"master\" && \$CI_PIPELINE_SOURCE == \"push\"'" <<<"$backmerge" || {
  echo "master backmerge push rule missing" >&2
  exit 1
}
grep -Fq 'node scripts/master-develop-backmerge.mjs' <<<"$backmerge" || {
  echo "master backmerge must run the script from the deployed master commit" >&2
  exit 1
}

# Oracle staging only runs for explicitly enabled, protected develop pushes.
IFS= read -r oracle_rule <<'RULE'
    - if: &oracle_test_push '$CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH == "develop" && $CI_COMMIT_REF_PROTECTED == "true" && $ORACLE_TEST_DEPLOY_ENABLED == "true"'
RULE
grep -Fqx -- "$oracle_rule" <<<"$workflow" || { echo "Oracle staging workflow rule missing" >&2; exit 1; }
oracle_template="$(sed -n '/^\.oracle-test:/,/^oracle-test-frontend:/p' "$pipeline")"
grep -Fqx '    - if: *oracle_test_push' <<<"$oracle_template" || { echo "Oracle staging jobs need the same push guard" >&2; exit 1; }
# dist · jar 는 GitLab artifact 로 올리면 413 (too large) 으로 잡이 실패한다. 빌드 잡이 서버로 바로 보낸다.
oracle_jobs="$(sed -n '/^\.oracle-test:/,/^deploy-oracle-test:/p' "$pipeline")"
if grep -Eq '^  artifacts:' <<<"$oracle_jobs"; then
  echo "Oracle build jobs must stage files with deploy/oracle-test/stage.sh, not GitLab artifacts" >&2
  exit 1
fi

for job in oracle-test-frontend oracle-test-backend; do
  job_config="$(sed -n "/^${job}:$/,/^$/p" "$pipeline")"
  if ! grep -Fqx '    name: oracle-test' <<<"$job_config" ||
     ! grep -Fqx '    action: prepare' <<<"$job_config"; then
    echo "$job must use the oracle-test environment to access its SSH variables" >&2
    exit 1
  fi
done

echo "CI workflow rules check passed"
