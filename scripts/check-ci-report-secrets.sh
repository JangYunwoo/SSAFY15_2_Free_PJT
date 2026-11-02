#!/usr/bin/env bash
# ci-report 아티팩트 비밀값 검사 (10번 K-6). MR 보고(ci-report/ 의 json · md · txt)에 토큰 · 키 · 환경 변수 덤프가 없어야 한다.
#   check-ci-report-secrets.sh [<dir>]   (기본: ci-report)
# 1) 모양으로 찾기: GitLab 토큰(glpat- 등) · 개인 키 · AWS 키 · KEY=값 꼴 비밀 변수 · 환경 변수 덤프 줄 · .env.runtime 내용
# 2) 값으로 찾기: 이 잡의 CI_JOB_TOKEN 등 실제 값이 파일에 그대로 있는지 (값은 출력하지 않고 변수 이름만)
# 찾으면 summary.md 를 지우고 실패한다 (보고 잡은 성공 때만 아티팩트를 올린다). JUnit XML 은 테스트 출력이라 보지 않는다.
set -euo pipefail

dir="${1:-ci-report}"
[[ -d "$dir" ]] || { echo "ci-report secrets: no $dir; nothing to check."; exit 0; }

shape='glpat-[A-Za-z0-9_-]{16,}|gl(cbt|dt|rt|ptt|ft|soat|agent)-[A-Za-z0-9_-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|AKIA[0-9A-Z]{16}|(PASSWORD|SECRET|TOKEN|CREDENTIALS|API_KEY|PRIVATE_KEY)[A-Z_]*=[^[:space:]"]+|^(PATH|HOME|HOSTNAME|CI_JOB_TOKEN|CI_REGISTRY_PASSWORD)=|DB_PASSWORD|WORKER_CREDENTIALS='
found=0
while IFS= read -r -d '' file; do
  if hits="$(grep -nE "$shape" "$file" | cut -d: -f1 | tr '\n' ' ')" && [[ -n "$hits" ]]; then
    echo "FAIL: secret-like text in ${file} (line ${hits% })"
    found=$((found + 1))
  fi
  for var in CI_JOB_TOKEN CI_REGISTRY_PASSWORD CI_DEPENDENCY_PROXY_PASSWORD CI_DEPLOY_PASSWORD RELEASE_NOTE_TOKEN; do
    value="${!var:-}"
    if (( ${#value} >= 8 )) && grep -qF -- "$value" "$file"; then
      echo "FAIL: value of $var in ${file}"
      found=$((found + 1))
    fi
  done
done < <(find "$dir" -type f \( -name '*.json' -o -name '*.md' -o -name '*.txt' \) -print0 | sort -z)

if (( found )); then
  rm -f "$dir/summary.md"
  echo "ci-report 에 비밀값 모양의 내용이 있다 ($found 곳). 보고를 올리지 않는다. 그 값을 쓴 잡의 스크립트를 고친다 (안전 규칙 14)." >&2
  exit 1
fi
echo "ci-report secrets: ok"
