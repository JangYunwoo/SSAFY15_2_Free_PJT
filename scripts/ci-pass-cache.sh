#!/usr/bin/env bash
# Remembers test jobs that already passed on the same inputs so an MR push that does not touch them skips the rerun.
#   ci-pass-cache.sh check <job> <path>...   exit 0 when this exact input already passed
#   ci-pass-cache.sh mark  <job> <path>...   record a pass (call as the job's last step)
# The key covers: PASS_CACHE_VERSION, job, test mode, MR diff base, job image (CI_JOB_IMAGE), the java/node runtime
# actually on PATH, PASS_CACHE_EXTRA (the job's command line), the hash of the pipeline definition on
# PASS_CACHE_PIPELINE_REF (develop's .gitlab/ci/pipeline.yml in CI) and the Git tree of every listed path.
# A hit is trusted only when the recorded commit is HEAD or its ancestor, has the same tree for the listed paths,
# and (PASS_CACHE_API_CHECK=1) the GitLab API shows that commit's job succeeded. Any doubt reruns the tests.
set -euo pipefail

action="${1:-}"
job="${2:-}"
if [[ "$action" != check && "$action" != mark || -z "$job" || $# -lt 3 ]]; then
  echo "Usage: $0 check|mark <job> <path>..." >&2
  exit 2
fi
shift 2

root="$(git rev-parse --show-toplevel)"
dir="${PASS_CACHE_DIR:-${CI_PROJECT_DIR:-$root}/.ci-passed}"

runtime_versions() {
  if command -v java >/dev/null 2>&1; then java -version 2>&1 | head -1; fi
  if command -v node >/dev/null 2>&1; then node -v; fi
}

# Hash of the pipeline definition the MR pipeline runs with. Fails (no cache) when it cannot be read.
pipeline_hash() {
  local ref="${PASS_CACHE_PIPELINE_REF:-}" local_ref depth=() entry
  [[ -z "$ref" ]] && return 0
  local_ref="refs/ci-pass-cache/$ref"
  # CI clones are shallow; deepening a full clone to depth 1 would cut its history.
  [[ "$(git -C "$root" rev-parse --is-shallow-repository)" == true ]] && depth=(--depth=1)
  git -C "$root" fetch -q --no-tags "${depth[@]}" origin "+refs/heads/$ref:$local_ref" 2>/dev/null || return 1
  # The blob id is the content hash of the definition.
  entry="$(git -C "$root" ls-tree "$local_ref" -- .gitlab/ci/pipeline.yml)"
  [[ -n "$entry" ]] || return 1
  printf '%s\n' "$entry"
}

if ! pipeline="$(pipeline_hash)"; then
  echo "$job: cannot read the pipeline definition on ${PASS_CACHE_PIPELINE_REF}; pass cache disabled for this run."
  [[ "$action" == check ]] && exit 1
  exit 0
fi

key="$(
  {
    printf 'version=%s\njob=%s\nmode=%s\nbase=%s\n' \
      "${PASS_CACHE_VERSION:-1}" "$job" "${TEST_MODE:-}" "${CI_MERGE_REQUEST_DIFF_BASE_SHA:-}"
    printf 'image=%s\nruntime=%s\nextra=%s\npipeline=%s\n' \
      "${CI_JOB_IMAGE:-}" "$(runtime_versions | tr '\n' ' ')" "${PASS_CACHE_EXTRA:-}" "$pipeline"
    git -C "$root" ls-tree HEAD -- "$@"
  } | sha256sum | cut -c1-40
)"
marker="$dir/$job-$key"

# Did this GitLab job (CI_JOB_NAME) succeed on commit <sha>? Needs CI_API_V4_URL, CI_PROJECT_ID and CI_JOB_TOKEN.
api_job_succeeded() {
  local sha="$1" api="${CI_API_V4_URL:-}/projects/${CI_PROJECT_ID:-}" pipelines id jobs
  command -v curl >/dev/null 2>&1 || return 1
  pipelines="$(curl -fsS --max-time 10 -H "JOB-TOKEN: ${CI_JOB_TOKEN:-}" "$api/pipelines?sha=$sha&per_page=20")" || return 1
  for id in $(grep -o '"id":[0-9]*' <<< "$pipelines" | cut -d: -f2); do
    jobs="$(curl -fsS --max-time 10 -H "JOB-TOKEN: ${CI_JOB_TOKEN:-}" "$api/pipelines/$id/jobs?scope%5B%5D=success&per_page=100")" || return 1
    if grep -qF "\"name\":\"${CI_JOB_NAME:-$job}\"" <<< "$jobs"; then return 0; fi
  done
  return 1
}

# A marker is only as good as the commit it names: same inputs, on this history, and (optionally) a real success.
trusted() {
  local sha
  sha="$(head -1 "$marker" | tr -d '[:space:]')"
  if [[ ! "$sha" =~ ^[0-9a-f]{40}$ ]]; then
    echo "$job: pass record has no commit; rerunning tests."
    return 1
  fi
  # A shallow CI clone may not hold the recorded commit yet.
  git -C "$root" cat-file -e "$sha^{commit}" 2>/dev/null \
    || git -C "$root" fetch -q --no-tags --depth=1 origin "$sha" 2>/dev/null || true
  if ! git -C "$root" merge-base --is-ancestor "$sha" HEAD 2>/dev/null; then
    echo "$job: pass record $sha is not an ancestor of HEAD; rerunning tests."
    return 1
  fi
  if [[ "$(git -C "$root" ls-tree "$sha" -- "$@")" != "$(git -C "$root" ls-tree HEAD -- "$@")" ]]; then
    echo "$job: pass record $sha has different inputs; rerunning tests."
    return 1
  fi
  if [[ "${PASS_CACHE_API_CHECK:-}" == 1 ]] && ! api_job_succeeded "$sha"; then
    echo "$job: cannot confirm $job succeeded on $sha through the API; rerunning tests."
    return 1
  fi
  return 0
}

if [[ "$action" == check ]]; then
  if [[ -f "$marker" ]] && trusted "$@"; then
    echo "$job already passed on these inputs (pass $key); skipping tests."
    exit 0
  fi
  exit 1
fi

mkdir -p "$dir"
printf '%s\n' "${CI_COMMIT_SHA:-$(git -C "$root" rev-parse HEAD)}" > "$marker"
echo "$job pass recorded ($key)."
