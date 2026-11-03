#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="$here/promote-develop-to-master.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

git init --quiet --bare "$work/remote.git"
git clone --quiet "$work/remote.git" "$work/repo"
cd "$work/repo"
git config user.name test
git config user.email test@example.com
printf 'base\n' > state
git add state
git commit --quiet -m base
git branch -M master
git push --quiet origin master
git checkout --quiet -b develop
printf 'develop\n' >> state
git commit --quiet -am develop
git push --quiet origin develop

mkdir "$work/bin"
cat > "$work/bin/curl" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$CURL_LOG"
EOF
chmod +x "$work/bin/curl"

export CI_REPOSITORY_URL="$work/remote.git"
export CI_API_V4_URL="https://gitlab.test/api/v4"
export CI_PROJECT_ID=1
export CI_JOB_TOKEN=test-token
export CURL_LOG="$work/curl.log"
export PATH="$work/bin:$PATH"

bash "$script"
[[ "$(git --git-dir="$work/remote.git" rev-parse master)" == "$(git rev-parse develop)" ]]
[[ "$(wc -l < "$CURL_LOG")" == 1 ]]

# Same SHA: no second deployment pipeline.
git fetch --quiet origin master develop
bash "$script"
[[ "$(wc -l < "$CURL_LOG")" == 1 ]]

# Hotfix only on master: refuse overwrite until back-merged into develop.
git checkout --quiet master
git pull --quiet --ff-only origin master
printf 'hotfix\n' >> state
git commit --quiet -am hotfix
git push --quiet origin master
git checkout --quiet develop
git fetch --quiet origin master develop
if bash "$script" >"$work/diverged.out" 2>&1; then
  echo "expected divergent master rejection" >&2
  exit 1
fi
grep -q "merge hotfixes back into develop first" "$work/diverged.out"

echo "promote-develop-to-master self-test passed"
