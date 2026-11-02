#!/usr/bin/env bash
# 업그레이드 DB 검사 (10번 D-3): main 의 마이그레이션(= 지금 운영 스키마) 위에 이 브랜치의 마이그레이션 변경을 얹어 적용한다.
#   migration-upgrade-check.sh [<main-ref>]     (기본: origin main 을 --depth=1 로 받아 FETCH_HEAD)
# 폴더 두 개를 만들어 Gradle `migrationUpgradeTest`(MigrationUpgradeTest, Testcontainers postgres:16)에 넘긴다.
#   base   = main 의 db/migration
#   target = base + 이 브랜치가 diff base 이후 더하거나 바꾼 파일 (지운 파일은 뺌) = 머지 뒤 main 이 가질 마이그레이션
# 운영 DB 덤프는 쓰지 않는다. 결과는 ci-report/migration-upgrade.json.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
dir="backend/src/main/resources/db/migration"
report_dir="${CI_REPORT_DIR:-$root/ci-report}"
results="$root/backend/build/test-results/migrationUpgradeTest"
started=$SECONDS
cd "$root"

main_ref="${1:-}"
if [[ -z "$main_ref" ]]; then
  git fetch -q --no-tags --depth=1 origin main
  main_ref="$(git rev-parse FETCH_HEAD)"
fi
base="${TEST_BASE_SHA:-$(git merge-base "$main_ref" HEAD)}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/main" "$work/base" "$work/target"
git archive "$main_ref" "$dir" | tar -x -C "$work/main"
cp "$work/main/$dir/"* "$work/base/"
cp "$work/main/$dir/"* "$work/target/"

changes=0
while IFS=$'\t' read -r status old new; do
  [[ -z "$status" ]] && continue
  changes=$((changes + 1))
  case "$status" in
    D) rm -f "$work/target/${old##*/}" ;;
    R*) rm -f "$work/target/${old##*/}"; git show "HEAD:$new" > "$work/target/${new##*/}" ;;
    C*) git show "HEAD:$new" > "$work/target/${new##*/}" ;;
    *) git show "HEAD:$old" > "$work/target/${old##*/}" ;;
  esac
done < <(git diff --name-status -M "$base" HEAD -- "$dir")
echo "Upgrade check: main $(git rev-parse --short "$main_ref") has $(ls "$work/base" | wc -l) migration files; this branch changes $changes."

# Java on Windows (local runs from Git Bash) needs a Windows path.
native() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
export MIGRATION_UPGRADE_BASE="$(native "$work/base")"
export MIGRATION_UPGRADE_TARGET="$(native "$work/target")"

rm -rf "$results"
status=0
(cd backend && ./gradlew --build-cache --no-daemon --max-workers=1 migrationUpgradeTest) || status=$?
verify=0
counts="$(bash scripts/ci-test-count.sh verify tests "$results")" || verify=$?
read -r executed _ failed <<< "${counts:-0 0 0}"
reason="upgrade check ($changes migration change(s))"
if (( status != 0 )); then
  reason="upgrade check failed"
elif (( verify != 0 )); then
  reason="selected but 0 executed"
  status=1
fi
mkdir -p "$report_dir"
printf '{"main":"%s","base":"%s","changes":%s,"reason":"%s","executed":%s,"failed":%s,"seconds":%s}\n' \
  "$(git rev-parse "$main_ref")" "$base" "$changes" "$reason" "${executed:-0}" "${failed:-0}" "$((SECONDS - started))" \
  > "$report_dir/migration-upgrade.json"
echo "Migration upgrade tests: executed=${executed:-0} failed=${failed:-0} ($reason)"
exit "$status"
