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

# develop-target MRs stay local; only the develop -> master release MR runs tests.
require_rule "'\$CI_PIPELINE_SOURCE == \"merge_request_event\" && \$CI_MERGE_REQUEST_TARGET_BRANCH_NAME == \"master\"'"
reject_rule '\$CI_PIPELINE_SOURCE == "merge_request_event"'
reject_rule "'\$CI_COMMIT_BRANCH == \"develop\" && \$CI_PIPELINE_SOURCE == \"schedule\"'"
reject_rule "'\$CI_PIPELINE_SOURCE == \"merge_request_event\" && \$CI_MERGE_REQUEST_TARGET_BRANCH_NAME == \"main\"'"

# Only a master push creates the production deployment pipeline. main is retained without deployment.
require_rule "'\$CI_COMMIT_BRANCH == \"master\" && \$CI_PIPELINE_SOURCE == \"push\"'"
reject_rule "'\$CI_COMMIT_BRANCH == \"main\" && \$CI_PIPELINE_SOURCE == \"push\"'"

echo "CI workflow rules check passed"
