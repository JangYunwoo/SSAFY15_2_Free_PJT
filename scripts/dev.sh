#!/usr/bin/env bash
# ============================================================
#  로컬 개발 서버 한 번에 켜기: 인프라(Docker) + 백엔드
#    ./scripts/dev.sh
#  AI Worker 는 백엔드가 뜰 때 스스로 같이 켠다 (LocalWorkerLauncher, local 프로필).
#  설정은 백엔드가 프로젝트 루트 .env 에서 직접 읽는다.
# ============================================================
set -euo pipefail

cd "$(dirname "$0")/.."
docker compose up -d
cd backend
exec ./gradlew bootRun
