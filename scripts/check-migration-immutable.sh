#!/usr/bin/env bash
# Flyway 마이그레이션 불변성 검사 (10번 D-1 · D-4 · D-5). 몇 초.
#   check-migration-immutable.sh <main-ref> [<diff-base>]
#     <main-ref>   지금 main 커밋 (CI: git fetch --depth=1 origin main 의 FETCH_HEAD)
#     <diff-base>  이 브랜치가 갈라진 커밋 (기본: $TEST_BASE_SHA, 없으면 merge-base <main-ref> HEAD)
# 실패 (exit 1):
#   - diff-base 에 있던(= main 에 적용된) 마이그레이션의 수정 · 삭제 · 이름 변경 · 형식 변경
#   - 새 파일 이름이 V<UTC yyyyMMddHHmmss>__<a-z0-9_>.sql (또는 그 .sql.conf) 가 아님 — 순번식(V73__) 금지
#   - 새 파일 버전이 main 의 버전 · 다른 새 파일 버전과 같음
#   - CONCURRENTLY 문장이 있는데 트랜잭션 밖 실행 표시(-- flyway:executeInTransaction=false 또는 <파일>.conf)가 없음
# 경고 (실패 아님, D-4): 새 SQL 의 되돌리기 어려운 문장(DROP TABLE · DROP COLUMN · RENAME · ALTER COLUMN TYPE · SET NOT NULL).
#   이전 앱이 새 스키마에서 돌아야 하므로(자동 롤백은 DB 를 되돌리지 않음) expand → contract 2단계 MR 로 나눈다.
# 결과는 ci-report/migration.json (파일 이름 · 줄 번호만, 환경 변수 없음).
# CI 는 오래된 브랜치에도 같은 규칙이 걸리도록 main 의 사본을 실행한다: git show FETCH_HEAD:scripts/check-migration-immutable.sh | bash -s -- ...
set -euo pipefail

dir="backend/src/main/resources/db/migration"
main_ref="${1:-}"
[[ -n "$main_ref" ]] || { echo "Usage: $0 <main-ref> [<diff-base>]" >&2; exit 2; }
base="${2:-${TEST_BASE_SHA:-}}"
root="$(git rev-parse --show-toplevel)"
report_dir="${CI_REPORT_DIR:-$root/ci-report}"
cd "$root"

git rev-parse --verify -q "$main_ref^{commit}" >/dev/null || { echo "migration-guard: cannot read main ref '$main_ref'." >&2; exit 2; }
if [[ -z "$base" ]]; then
  base="$(git merge-base "$main_ref" HEAD 2>/dev/null)" || { echo "migration-guard: no diff base (set TEST_BASE_SHA)." >&2; exit 2; }
fi
git rev-parse --verify -q "$base^{commit}" >/dev/null || { echo "migration-guard: cannot read diff base '$base'." >&2; exit 2; }

violations=()
warnings=()
added=()
changed=()

version_of() { local name="${1##*/}"; name="${name#V}"; printf '%s' "${name%%__*}"; }

mapfile -t main_versions < <(git ls-tree --name-only "$main_ref" -- "$dir/" | sed -n 's#.*/V\([0-9][0-9]*\)__.*\.sql$#\1#p' | sort -u)
in_main() { local v="$1" m; for m in "${main_versions[@]}"; do [[ "$m" == "$v" ]] && return 0; done; return 1; }

# Branch-only changes: diff from where the branch left main, so files main added later do not look deleted.
while IFS=$'\t' read -r status old new; do
  [[ -z "$status" ]] && continue
  case "$status" in
    A) added+=("$old") ;;
    R*) changed+=("$old -> $new"); violations+=("renamed applied migration: $old -> $new") ;;
    C*) added+=("$new") ;;
    M) changed+=("$old"); violations+=("modified applied migration: $old") ;;
    D) changed+=("$old"); violations+=("deleted applied migration: $old") ;;
    *) changed+=("$old"); violations+=("changed applied migration ($status): $old") ;;
  esac
done < <(git diff --name-status -M "$base" HEAD -- "$dir")

declare -A seen_versions=()
for file in "${added[@]}"; do
  name="${file##*/}"
  if [[ "$name" =~ ^V[0-9]{14}__[a-z0-9_]+\.sql(\.conf)?$ ]]; then
    [[ "$name" == *.conf ]] && continue
    version="$(version_of "$name")"
    if in_main "$version"; then violations+=("version $version already exists on main: $file"); fi
    if [[ -n "${seen_versions[$version]:-}" ]]; then violations+=("duplicate new version $version: $file, ${seen_versions[$version]}"); fi
    seen_versions[$version]="$file"
  else
    violations+=("new migration must be named V<UTC yyyyMMddHHmmss>__<snake_case>.sql (scripts/new-migration.sh): $file")
    continue
  fi
  body="$(git show "HEAD:$file")"
  # Statements outside a transaction need Flyway's per-script switch.
  if grep -qiE '^[^-]*\bCONCURRENTLY\b' <<< "$body"; then
    if ! grep -qiE '^[[:space:]]*--[[:space:]]*flyway:executeInTransaction[[:space:]]*=[[:space:]]*false' <<< "$body" \
      && ! git show "HEAD:$file.conf" 2>/dev/null | grep -qiE '^[[:space:]]*executeInTransaction[[:space:]]*=[[:space:]]*false'; then
      violations+=("CONCURRENTLY needs '-- flyway:executeInTransaction=false' (or $name.conf): $file")
    fi
  fi
  # D-4 warning: contract-style statements break the previous app version on the new schema.
  while IFS= read -r hit; do
    [[ -n "$hit" ]] && warnings+=("$file:$hit")
  done < <(sed 's/--.*$//' <<< "$body" | grep -niE 'DROP[[:space:]]+TABLE|DROP[[:space:]]+COLUMN|RENAME[[:space:]]+(TO|COLUMN)|ALTER[[:space:]]+COLUMN[[:space:]].*[[:space:]]TYPE[[:space:]]|SET[[:space:]]+NOT[[:space:]]+NULL' | cut -c1-160 || true)
done

json_list() {
  local out="" item
  for item in "$@"; do item="${item//\\/\\\\}"; out+="${out:+,}\"${item//\"/\\\"}\""; done
  printf '[%s]' "$out"
}
mkdir -p "$report_dir"
printf '{"base":"%s","main":"%s","added":%s,"changed":%s,"violations":%s,"contractWarnings":%s}\n' \
  "$base" "$(git rev-parse "$main_ref")" "$(json_list "${added[@]}")" "$(json_list "${changed[@]}")" \
  "$(json_list "${violations[@]}")" "$(json_list "${warnings[@]}")" > "$report_dir/migration.json"

for warning in "${warnings[@]}"; do
  echo "WARNING (expand/contract): $warning"
done
if (( ${#warnings[@]} )); then
  echo "  이전 앱이 새 스키마에서 돌아야 한다(자동 롤백은 DB 를 되돌리지 않음). 컬럼 · 테이블 제거는 코드가 안 쓰게 된 뒤 별도 MR 로 (expand → contract)."
fi
if (( ${#violations[@]} )); then
  for violation in "${violations[@]}"; do echo "FAIL: $violation" >&2; done
  echo "이미 적용된 마이그레이션은 고치지 않는다. 새 파일은 ./scripts/new-migration.sh <snake_case> 로 만든다 (CLAUDE.md)." >&2
  exit 1
fi
echo "migration-guard: ok (${#added[@]} new file(s), ${#warnings[@]} warning(s))."
