#!/usr/bin/env bash
# restore-runtime.sh 시험: Volume 압축본 → 컨테이너 복원, 재실행 건너뜀, 체크섬 불일치 거부.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DEPLOY="$(cd "$HERE/.." && pwd)"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
pass=0; failed=0
check() { if eval "$2"; then echo "ok   - $1"; pass=$((pass + 1)); else echo "FAIL - $1"; failed=$((failed + 1)); fi; }
export SEOULISLAND_CAR_ROOT="$T/root" SEOULISLAND_CAR_RT="$T/rt" OLLAMA_BIN="$T/rt/ollama/bin/ollama"
mkdir -p "$T/root/ollama" "$T/root/reports" "$T/src/ollama/bin"
printf '#!/bin/sh\necho "ollama version is test"\n' > "$T/src/ollama/bin/ollama"; chmod +x "$T/src/ollama/bin/ollama"
tar -C "$T/src" -cf - ollama | gzip -1 > "$T/root/ollama/ollama-runtime.tar.gz"
(cd "$T/root/ollama" && sha256sum ollama-runtime.tar.gz > ollama-runtime.tar.gz.sha256)

out=$(bash "$DEPLOY/restore-runtime.sh" ollama 2>&1); code=$?
check "복원 성공" '[ $code -eq 0 ] && [ -x "$T/rt/ollama/bin/ollama" ]'
check "컨테이너 폴더 mode 700" '[ "$(stat -c %a "$T/rt")" = 700 ]'
out=$(bash "$DEPLOY/restore-runtime.sh" ollama 2>&1); code=$?
check "재실행은 건너뜀" '[ $code -eq 0 ] && grep -q "이미 복원됨" <<<"$out"'
echo "0000000000000000000000000000000000000000000000000000000000000000  ollama-runtime.tar.gz" > "$T/root/ollama/ollama-runtime.tar.gz.sha256"
rm -f "$T/rt/.ollama-runtime.sha256"
printf 'not gzip' > "$T/root/ollama/ollama-runtime.tar.gz"
out=$(bash "$DEPLOY/restore-runtime.sh" ollama 2>&1); code=$?
check "손상된 압축본은 실패" '[ $code -ne 0 ]'
check "실패해도 기존 복원본 유지" '[ -x "$T/rt/ollama/bin/ollama" ]'
out=$(bash "$DEPLOY/restore-runtime.sh" python 2>&1); code=$?
check "압축본 없으면 install 안내와 실패" '[ $code -ne 0 ] && grep -q "install-persistent.sh" <<<"$out"'
echo "passed=$pass failed=$failed"
[ "$failed" -eq 0 ]
