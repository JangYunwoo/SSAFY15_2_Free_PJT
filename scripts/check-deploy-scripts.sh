#!/usr/bin/env bash
# 배포 스크립트 비밀값 출력 검사 (10번 K-6, 읽기 전용). deploy/ 아래 셸 스크립트에
# 명령 추적(set -x · set -o xtrace · bash -x)이나 환경 변수 덤프(env > · env | · printenv · export -p)가 있으면 실패한다.
# 추적 · 덤프는 .env.runtime · WORKER_CREDENTIALS · 토큰을 잡 로그에 그대로 남긴다 (안전 규칙 14).
#   check-deploy-scripts.sh [<root>]    (기본: 저장소 루트) — 파일을 고치지 않는다.
set -euo pipefail

root="${1:-$(git rev-parse --show-toplevel)}"
[[ -d "$root/deploy" ]] || { echo "deploy-script-test: no deploy/ folder under $root; nothing to check."; exit 0; }

pattern='(^|[;&|[:space:]])set[[:space:]]+-[a-zA-Z]*x|set[[:space:]]+-o[[:space:]]+xtrace|(^|[;&|[:space:]])(ba)?sh[[:space:]]+-[a-zA-Z]*x([[:space:]]|$)|(^|[;&|[:space:]])env[[:space:]]*(>|\|)|(^|[;&|[:space:]])printenv([[:space:]]|$|;|\|)|export[[:space:]]+-p'
found=0
checked=0
while IFS= read -r -d '' file; do
  checked=$((checked + 1))
  # Comment lines do not run.
  if hits="$(grep -nE "$pattern" "$file" | grep -vE '^[0-9]+:[[:space:]]*#')"; then
    while IFS= read -r hit; do
      echo "FAIL: ${file#"$root"/}:$hit"
      found=$((found + 1))
    done <<< "$hits"
  fi
done < <(find "$root/deploy" -type f \( -name '*.sh' -o -name '*.sh.sample' \) -print0 | sort -z)

if (( found )); then
  echo "배포 스크립트에 명령 추적 · 환경 변수 덤프가 있다 ($found 줄). 비밀값이 로그에 남으므로 지운다 (10번 K-6)." >&2
  exit 1
fi
echo "deploy-script-test: ok ($checked file(s), no xtrace or environment dump)."
