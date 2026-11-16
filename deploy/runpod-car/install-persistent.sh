#!/usr/bin/env bash
# 최초 1회: Volume($ROOT) 에 영구 파일을 만든다. 이미 있는 것은 건너뛴다 (다시 실행해도 안전).
#   - python-runtime.tar.gz(+sha256): worker Python 3.11 환경 압축본 (컨테이너에 풀어서 실행)
#   - ollama/ollama-runtime.tar.gz(+sha256): Ollama 바이너리 + 라이브러리
#   - ollama-models/: qwen3:8b (OLLAMA_MODELS)
#   - relay/npc-relay/relay.py: 미리 복사해 둔 relay 소스 확인
# 실행 전: $ROOT/deploy 에 이 폴더, $ROOT/relay/npc-relay/relay.py 를 복사해 둔다 (docs/ops/runpod-car-worker.md).
set -euo pipefail
. "$(dirname "$0")/lib.sh"

OLLAMA_VERSION="${OLLAMA_VERSION:-v0.40.12}"   # 종빈 PC 에서 qwen3:8b 로 검증한 판
MIN_FREE_GB="${MIN_FREE_GB:-14}"
mkdir -p "$REPORTS" "$ROOT/ollama" "$ROOT/ollama-models" "$RT"
chmod 700 "$RT"
exec 7>"$REPORTS/restore.lock"
flock 7
date -u +%FT%TZ > "$REPORTS/start-all-install-started.txt"
T0=$SECONDS

archive_dir() {  # <src parent> <archive> <names...>
  local parent="$1" archive="$2"; shift 2
  tar --exclude='__pycache__' --exclude='*.pyc' -C "$parent" -cf - "$@" | gzip -1 \
    | tee "$archive.partial" | sha256sum | awk -v n="$(basename "$archive")" '{print $1"  "n}' > "$archive.sha256.partial"
  gzip -t "$archive.partial"
  mv "$archive.partial" "$archive"
  mv "$archive.sha256.partial" "$archive.sha256"
}

say "== 디스크 확인"
df -h /workspace "$RT" | sed 's/^/  /'
need_gb=0
[ -s "$ROOT/python-runtime.tar.gz" ] || need_gb=$((need_gb + 4))
[ -s "$ROOT/ollama/ollama-runtime.tar.gz" ] || need_gb=$((need_gb + 3))
ollama_models_present() { [ -n "$(find "$ROOT/ollama-models" -path '*library/qwen3/8b' -print -quit 2>/dev/null)" ]; }
ollama_models_present || need_gb=$((need_gb + 6))
free_gb=$(df -BG --output=avail /workspace | tail -n 1 | tr -dc '0-9')
if [ "$need_gb" -gt 0 ] && [ "$free_gb" -lt "$need_gb" ]; then
  fail_step "Volume 남은 공간 ${free_gb}GB < 필요 ${need_gb}GB. 지울 파일은 사람이 정한다 (예: venv.broken)."
  exit 2
fi

say "== relay 소스 확인"
test -s "$ROOT/relay/npc-relay/relay.py" || { fail_step "$ROOT/relay/npc-relay/relay.py 가 없음 (PC 에서 복사)"; exit 2; }
sha256sum "$ROOT/relay/npc-relay/relay.py" | sed 's/^/  /'

say "== Python 환경 압축본"
if [ -s "$ROOT/python-runtime.tar.gz" ] && [ -s "$ROOT/python-runtime.tar.gz.sha256" ]; then
  say "이미 있음 — 건너뜀"
else
  P0=$SECONDS
  command -v uv >/dev/null || python3 -m pip install --quiet uv==0.5.31 || { fail_step "uv 설치 실패"; exit 2; }
  names=(venv)
  if [ ! -x "$RT/venv/bin/python" ]; then
    if [ -x /usr/bin/python3.11 ]; then
      base=/usr/bin/python3.11
    else
      # 이미지에 3.11 이 없으면 컨테이너에 받아서 venv 와 같이 압축한다 (Stop 하면 사라지므로)
      UV_PYTHON_INSTALL_DIR="$RT/python" uv python install 3.11
      base=$(UV_PYTHON_INSTALL_DIR="$RT/python" uv python find 3.11)
      names+=(python)
    fi
    uv venv "$RT/venv" --python "$base"
    uv pip install --python "$RT/venv/bin/python" --no-deps \
      'https://download-r2.pytorch.org/whl/cu124/torch-2.6.0%2Bcu124-cp311-cp311-linux_x86_64.whl' \
      'https://download-r2.pytorch.org/whl/cu124/torchvision-0.21.0%2Bcu124-cp311-cp311-linux_x86_64.whl'
    uv pip install --python "$RT/venv/bin/python" --no-deps -r "$ROOT/requirements-linux.lock" pip==24.0 setuptools==79.0.1
    uv pip check --python "$RT/venv/bin/python"
  elif [ -d "$RT/python" ]; then
    names+=(python)
  fi
  "$RT/venv/bin/python" -c 'import sys, torch; assert sys.version_info[:2] == (3, 11); print("  torch", torch.__version__)'
  uv pip freeze --python "$RT/venv/bin/python" > "$REPORTS/start-all-python-environment.txt"
  archive_dir "$RT" "$ROOT/python-runtime.tar.gz" "${names[@]}"
  cut -d ' ' -f 1 "$ROOT/python-runtime.tar.gz.sha256" > "$RT/.python-runtime.sha256"
  say "Python 압축본 완료 ($((SECONDS - P0))s, $(du -h "$ROOT/python-runtime.tar.gz" | cut -f1))"
fi
ln -sfn "$RT/venv" "$ROOT/venv" 2>/dev/null || true

say "== Ollama $OLLAMA_VERSION"
if [ -s "$ROOT/ollama/ollama-runtime.tar.gz" ] && [ -s "$ROOT/ollama/ollama-runtime.tar.gz.sha256" ]; then
  say "이미 있음 — 건너뜀"
else
  O0=$SECONDS
  base_url="https://github.com/ollama/ollama/releases/download/$OLLAMA_VERSION"
  dl="$ROOT/ollama/download"; mkdir -p "$dl"
  curl -fsSL -o "$dl/sha256sum.txt" "$base_url/sha256sum.txt"
  for name in ollama-linux-amd64.tar.zst ollama-linux-amd64.tgz; do
    if grep -q " \./$name\$\| $name\$" "$dl/sha256sum.txt"; then file="$name"; break; fi
  done
  test -n "${file:-}" || { fail_step "릴리스에 linux-amd64 압축본이 없음"; exit 2; }
  [ -s "$dl/$file" ] || curl -fL --retry 3 -o "$dl/$file" "$base_url/$file"
  expected=$(grep " \./$file\$\| $file\$" "$dl/sha256sum.txt" | cut -d ' ' -f 1)
  echo "$expected  $dl/$file" | sha256sum -c - | sed 's/^/  /'
  stage=$(mktemp -d "$RT/.ollama.XXXXXX"); mkdir -p "$stage/ollama"
  case "$file" in
    *.zst) command -v zstd >/dev/null || { apt-get install -y -qq zstd >/dev/null; }; zstd -dc "$dl/$file" | tar -xf - -C "$stage/ollama" ;;
    *) tar -xzf "$dl/$file" -C "$stage/ollama" ;;
  esac
  "$stage/ollama/bin/ollama" -v 2>/dev/null | sed 's/^/  /' || true
  archive_dir "$stage" "$ROOT/ollama/ollama-runtime.tar.gz" ollama
  rm -rf -- "${RT:?}/ollama"; mv "$stage/ollama" "$RT/ollama"; rmdir "$stage"
  cut -d ' ' -f 1 "$ROOT/ollama/ollama-runtime.tar.gz.sha256" > "$RT/.ollama-runtime.sha256"
  rm -f "$dl/$file"   # 압축본(ollama-runtime.tar.gz)이 남는다
  say "Ollama 압축본 완료 ($((SECONDS - O0))s)"
fi

say "== $SEAT_MODEL (OLLAMA_MODELS=$ROOT/ollama-models)"
if ollama_models_present; then
  say "이미 있음 — 건너뜀"
else
  M0=$SECONDS
  bash "$(dirname "$0")/restore-runtime.sh" ollama
  temp_started=0
  if ! http_ok "$OLLAMA_URL/api/version"; then
    OLLAMA_MODELS="$ROOT/ollama-models" OLLAMA_HOST="$OLLAMA_HOST_ADDR" nohup "$OLLAMA_BIN" serve >> "$OLLAMA_LOG" 2>&1 < /dev/null &
    temp_pid=$!; temp_started=1
    for _ in $(seq 1 60); do http_ok "$OLLAMA_URL/api/version" && break; sleep 1; done
  fi
  OLLAMA_HOST="$OLLAMA_HOST_ADDR" "$OLLAMA_BIN" pull "$SEAT_MODEL"
  if [ "$temp_started" = 1 ]; then kill -TERM "$temp_pid"; wait "$temp_pid" 2>/dev/null || true; fi
  say "모델 받기 완료 ($((SECONDS - M0))s)"
fi

date -u +%FT%TZ > "$REPORTS/start-all-install-finished.txt"
echo "최초 설치 끝: $((SECONDS - T0))s"
du -sh "$ROOT/python-runtime.tar.gz" "$ROOT/ollama" "$ROOT/ollama-models" 2>/dev/null | sed 's/^/  /'
df -h /workspace | sed 's/^/  /'
