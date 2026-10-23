#!/usr/bin/env bash
# ============================================================
#  새 Flyway 마이그레이션 파일 만들기
#    ./scripts/new-migration.sh supercar_models
#  → backend/src/main/resources/db/migration/V20261023153012__supercar_models.sql
#  버전은 UTC 타임스탬프다. "마지막 번호 + 1" 은 브랜치끼리 번호가 겹치므로 쓰지 않는다.
# ============================================================
set -euo pipefail

if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z0-9_]+$ ]]; then
  echo "사용법: $0 <snake_case_설명>   예) $0 supercar_models" >&2
  exit 1
fi

cd "$(dirname "$0")/.."
file="backend/src/main/resources/db/migration/V$(date -u +%Y%m%d%H%M%S)__$1.sql"
if [ -e "$file" ]; then
  echo "이미 있음: $file" >&2
  exit 1
fi
printf -- '-- %s\n' "$1" > "$file"
echo "$file"
