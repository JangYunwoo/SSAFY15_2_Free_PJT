#!/usr/bin/env bash
set -euo pipefail

: "${CI_REPOSITORY_URL:?CI_REPOSITORY_URL is required}"
: "${CI_API_V4_URL:?CI_API_V4_URL is required}"
: "${CI_PROJECT_ID:?CI_PROJECT_ID is required}"
: "${CI_JOB_TOKEN:?CI_JOB_TOKEN is required}"

git fetch --quiet origin master develop
master_sha="$(git rev-parse refs/remotes/origin/master)"
develop_sha="$(git rev-parse refs/remotes/origin/develop)"

if [[ "$master_sha" == "$develop_sha" ]]; then
  echo "master already matches develop ($develop_sha)."
  exit 0
fi

if ! git merge-base --is-ancestor "$master_sha" "$develop_sha"; then
  echo "master is not an ancestor of develop; merge hotfixes back into develop first." >&2
  exit 1
fi

git push "$CI_REPOSITORY_URL" "$develop_sha:refs/heads/master"

# CI job-token pushes do not create a push pipeline. Trigger master explicitly.
curl --fail --silent --show-error \
  --request POST \
  --form "token=$CI_JOB_TOKEN" \
  --form "ref=master" \
  "$CI_API_V4_URL/projects/$CI_PROJECT_ID/trigger/pipeline" >/dev/null

echo "promoted develop $develop_sha to master and triggered deployment."
