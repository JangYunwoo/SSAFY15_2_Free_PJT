#!/usr/bin/env bash
# 차 생성 worker 를 포그라운드로 실행 (start-all.sh 가 nohup 으로 부른다). 비밀값은 출력하지 않는다.
set -euo pipefail
. "$(dirname "$0")/lib.sh"
test -f "$SECRET_ENV" || { echo 'worker.env 가 없습니다 (start-all.sh 가 Pod env 에서 복원).' >&2; exit 2; }
test "$(stat -c %a "$SECRET_ENV")" = 600 || { echo 'worker.env 는 mode 600 이어야 합니다.' >&2; exit 2; }
exec 8>"$REPORTS/gpu.lock"
flock -n 8 || { echo '다른 GPU 프로세스가 worker 잠금을 잡고 있습니다.' >&2; exit 2; }
set -a
. "$PUBLIC_ENV"
. "$SECRET_ENV"
set +a
export HF_HOME="${HF_HOME:-$ROOT/cache/huggingface}"
export HY3DGEN_MODELS="${HY3DGEN_MODELS:-$ROOT/models}"
export U2NET_HOME="${U2NET_HOME:-$ROOT/models/rembg}"
export NUMBA_DISABLE_JIT=1 HF_HUB_DISABLE_IMPLICIT_TOKEN=1
# 미설정이면 모델 로딩이 매우 느렸다 (CPU 수만큼 스레드를 띄움)
export OMP_NUM_THREADS=16 MKL_NUM_THREADS=16 OPENBLAS_NUM_THREADS=16
# 같은 Pod 의 qwen3:8b 를 생성 중에 내리지 않는다 (24GB 에 둘 다 올라감). 끄면 생성 중 채팅이 RELAY_OFFLINE
export GPU_SHARE=false
cd "$ROOT/source/ai-worker"
exec "$RT/venv/bin/python" -u -m seoulisland_worker
