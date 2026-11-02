#!/usr/bin/env bash
# Self-test for scripts/check-migration-immutable.sh (10번 D-1): a throwaway Git repository per case.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
guard="$here/check-migration-immutable.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
dir="backend/src/main/resources/db/migration"
failures=0

fail() { echo "FAIL: $*" >&2; failures=$((failures + 1)); }

# new_repo: main has V1, V72 and one timestamp migration; branch "feature" starts there. main then gains one more file.
new_repo() {
  local repo="$work/repo-$RANDOM$RANDOM"
  mkdir -p "$repo/$dir"
  (
    cd "$repo"
    git init -q -b main
    git config user.email t@example.com
    git config user.name test
    git config core.autocrlf false
    printf 'CREATE TABLE a(id int);\n' > "$dir/V1__foundation.sql"
    printf 'ALTER TABLE a ADD COLUMN b int;\n' > "$dir/V72__supercar_models.sql"
    printf 'CREATE TABLE c(id int);\n' > "$dir/V20261023153012__c_table.sql"
    git add -A && git commit -qm base
    git branch feature
    printf 'CREATE TABLE d(id int);\n' > "$dir/V20261101000000__later_on_main.sql"
    git add -A && git commit -qm "main moves on"
    git checkout -q feature
  )
  printf '%s' "$repo"
}

# expect <exit> <description> <repo>: runs the guard against main from the feature branch.
expect() {
  local want="$1" what="$2" repo="$3" got=0
  (cd "$repo" && CI_REPORT_DIR="$repo/ci-report" TEST_BASE_SHA= bash "$guard" main) > "$repo/out" 2>&1 || got=$?
  if [[ "$got" != "$want" ]]; then
    fail "$what: exit $got, want $want"
    sed 's/^/    /' "$repo/out" >&2
  fi
}

commit() { (cd "$1" && git add -A && git commit -qm change); }

# 1. Nothing touched (and main gained a file the branch lacks: not a deletion).
repo="$(new_repo)"; printf 'x\n' > "$repo/README.md"; commit "$repo"
expect 0 "unrelated change on an old branch" "$repo"
grep -q '"violations":\[\]' "$repo/ci-report/migration.json" || fail "clean report: $(cat "$repo/ci-report/migration.json")"

# 2. Proper new file.
repo="$(new_repo)"; printf 'CREATE TABLE e(id int);\n' > "$repo/$dir/V20261102010203__e_table.sql"; commit "$repo"
expect 0 "new timestamp migration" "$repo"
grep -q '"added":\["backend/src/main/resources/db/migration/V20261102010203__e_table.sql"\]' "$repo/ci-report/migration.json" \
  || fail "added list: $(cat "$repo/ci-report/migration.json")"

# 3-6. Applied files: modify, delete, rename, change only the mode bits... each fails.
repo="$(new_repo)"; printf -- '-- edit\n' >> "$repo/$dir/V20261023153012__c_table.sql"; commit "$repo"
expect 1 "modified applied migration" "$repo"
grep -q 'modified applied migration' "$repo/out" || fail "modified message"
repo="$(new_repo)"; rm "$repo/$dir/V1__foundation.sql"; commit "$repo"
expect 1 "deleted applied migration" "$repo"
repo="$(new_repo)"; git -C "$repo" mv "$dir/V72__supercar_models.sql" "$dir/V20261102010203__supercar_models.sql"; commit "$repo"
expect 1 "renamed applied migration" "$repo"
grep -q 'renamed applied migration' "$repo/out" || fail "renamed message"

# 7. Sequential "last + 1" name.
repo="$(new_repo)"; printf 'SELECT 1;\n' > "$repo/$dir/V73__next.sql"; commit "$repo"
expect 1 "sequential new migration" "$repo"
# 8. Bad description characters.
repo="$(new_repo)"; printf 'SELECT 1;\n' > "$repo/$dir/V20261102010203__Bad-Name.sql"; commit "$repo"
expect 1 "non snake_case description" "$repo"
# 9. Version already on main (main added it after the branch point).
repo="$(new_repo)"; printf 'SELECT 1;\n' > "$repo/$dir/V20261101000000__same_version.sql"; commit "$repo"
expect 1 "version already on main" "$repo"
# 10. Two new files with one version.
repo="$(new_repo)"; printf 'SELECT 1;\n' > "$repo/$dir/V20261102010203__one.sql"; printf 'SELECT 2;\n' > "$repo/$dir/V20261102010203__two.sql"; commit "$repo"
expect 1 "duplicate new version" "$repo"

# 11-13. CONCURRENTLY needs the non-transactional switch (inline or .conf).
repo="$(new_repo)"; printf 'CREATE INDEX CONCURRENTLY i ON a(id);\n' > "$repo/$dir/V20261102010203__idx.sql"; commit "$repo"
expect 1 "CONCURRENTLY without switch" "$repo"
repo="$(new_repo)"; printf -- '-- flyway:executeInTransaction=false\nCREATE INDEX CONCURRENTLY i ON a(id);\n' > "$repo/$dir/V20261102010203__idx.sql"; commit "$repo"
expect 0 "CONCURRENTLY with inline switch" "$repo"
repo="$(new_repo)"; printf 'CREATE INDEX CONCURRENTLY i ON a(id);\n' > "$repo/$dir/V20261102010203__idx.sql"
printf 'executeInTransaction=false\n' > "$repo/$dir/V20261102010203__idx.sql.conf"; commit "$repo"
expect 0 "CONCURRENTLY with .conf" "$repo"

# 14. Contract statements warn but pass (D-4); comments do not count.
repo="$(new_repo)"
printf -- '-- DROP TABLE old_comment;\nALTER TABLE a DROP COLUMN b;\nALTER TABLE a ALTER COLUMN id SET NOT NULL;\n' > "$repo/$dir/V20261102010203__contract.sql"; commit "$repo"
expect 0 "contract statements only warn" "$repo"
grep -q 'WARNING (expand/contract)' "$repo/out" || fail "contract warning missing"
[[ "$(grep -c 'WARNING (expand/contract)' "$repo/out")" == 2 ]] || fail "comment line must not warn: $(cat "$repo/out")"
grep -q '"contractWarnings":\[".*V20261102010203__contract.sql:2:' "$repo/ci-report/migration.json" || fail "contract report: $(cat "$repo/ci-report/migration.json")"

# 15. A file added earlier on the same branch and edited again is still a new file.
repo="$(new_repo)"; printf 'SELECT 1;\n' > "$repo/$dir/V20261102010203__wip.sql"; commit "$repo"
printf 'SELECT 2;\n' >> "$repo/$dir/V20261102010203__wip.sql"; commit "$repo"
expect 0 "branch's own new file edited twice" "$repo"

# 16. Usage errors.
repo="$(new_repo)"
got=0; (cd "$repo" && bash "$guard") >/dev/null 2>&1 || got=$?
[[ "$got" == 2 ]] || fail "missing main ref must exit 2, got $got"
got=0; (cd "$repo" && bash "$guard" not-a-ref) >/dev/null 2>&1 || got=$?
[[ "$got" == 2 ]] || fail "unknown main ref must exit 2, got $got"

if (( failures )); then
  echo "check-migration-immutable self-test: $failures failure(s)" >&2
  exit 1
fi
echo "check-migration-immutable self-test passed (16 cases)"
