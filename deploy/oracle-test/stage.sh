#!/usr/bin/env bash
# 빌드 잡에서 결과 파일 하나를 이 파이프라인의 서버 폴더로 보낸다. 사용: stage.sh oracle-test/app.jar
set -euo pipefail
file="${1:?file to stage}"
test -s "$file"
source "$(dirname "$0")/remote.sh"

ssh "${options[@]}" "$host" "mkdir -p -- '$incoming'"
scp "${options[@]}" "$file" "$host:$incoming/"
