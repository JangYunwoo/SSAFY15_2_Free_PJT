#!/usr/bin/env bash
# ============================================================
#  로컬 개발 서버 한 번에 켜기: 인프라(Docker) + 백엔드
#    ./scripts/dev.sh
#  AI Worker 는 백엔드가 뜰 때 이 PC 의 GPU 로 반드시 같이 켠다 (LocalWorkerLauncher, local 프로필).
#  GPU·HUNYUAN_REPO·WORKER_CREDENTIALS 가 준비되지 않으면 백엔드가 오류를 출력하고 뜨지 않는다.
#  설정은 백엔드가 프로젝트 루트 .env 에서 직접 읽는다.
# ============================================================
set -euo pipefail

cd "$(dirname "$0")/.."
docker compose up -d
cd backend
exec ./gradlew bootRun
