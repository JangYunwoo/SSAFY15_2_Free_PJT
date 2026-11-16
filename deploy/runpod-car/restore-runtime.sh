#!/usr/bin/env bash
# Volume 의 압축본 → 컨테이너 디스크로 복원 (Pod Stop 하면 컨테이너 디스크는 비워진다).
#   restore-runtime.sh python|ollama|os
# Volume 에서 작은 파일 수만 개를 바로 import 하면 느리므로 압축본을 풀어서 컨테이너에서 실행한다.
set -euo pipefail
. "$(dirname "$0")/lib.sh"

verify_archive() {  # <archive> → 기대 sha256 출력
  local archive="$1" expected
  test -s "$archive" || { fail_step "압축본 없음: $archive (install-persistent.sh 를 먼저)"; return 2; }
  test -s "$archive.sha256" || { fail_step "체크섬 없음: $archive.sha256"; return 2; }
  expected=$(cut -d ' ' -f 1 "$archive.sha256")
  [[ "$expected" =~ ^[a-f0-9]{64}$ ]] || { fail_step "체크섬 형식 오류: $archive.sha256"; return 2; }
  echo "$expected"
}

restore_dir() {  # <archive> <marker> → $RT 아래에 풀기 (이미 같은 체크섬이면 건너뜀)
  local archive="$1" marker="$2" expected stage
  expected=$(verify_archive "$archive")
  mkdir -p "$RT"
  chmod 700 "$RT"
  if [ "$(cat "$RT/$marker" 2>/dev/null || true)" = "$expected" ]; then
    say "$marker: 이미 복원됨"
    return 0
  fi
  stage=$(mktemp -d "$RT/.restore.XXXXXX")
  # gzip 이 압축 스트림 CRC 를 검사하고 pipefail 이 일부만 풀린 상태를 막는다
  gzip -dc "$archive" | tar -xf - -C "$stage"
  local path name
  for path in "$stage"/*; do
    [ -e "$path" ] || continue
    name=$(basename "$path")
    if [ -e "$RT/$name" ]; then
      rm -rf -- "${RT:?}/$name.old"
      mv "$RT/$name" "$RT/$name.old"
    fi
    mv "$stage/$name" "$RT/$name"
    rm -rf -- "${RT:?}/$name.old"
  done
  rmdir "$stage"
  printf '%s\n' "$expected" > "$RT/$marker"
  say "$marker: $(basename "$archive") 복원 완료"
}

exec 7>"$REPORTS/restore.lock"
flock 7
case "${1:-}" in
  python)
    restore_dir "$ROOT/python-runtime.tar.gz" .python-runtime.sha256
    "$RT/venv/bin/python" -c 'import sys; assert sys.version_info[:2] == (3, 11), sys.version'
    # 예전 스크립트가 $ROOT/venv 를 쓰므로 컨테이너 venv 를 가리키게 둔다 (실제 디렉터리면 건드리지 않음)
    if [ -L "$ROOT/venv" ] || [ ! -e "$ROOT/venv" ]; then ln -sfn "$RT/venv" "$ROOT/venv"; fi
    ;;
  ollama)
    restore_dir "$ROOT/ollama/ollama-runtime.tar.gz" .ollama-runtime.sha256
    "$OLLAMA_BIN" --version >/dev/null 2>&1 || "$OLLAMA_BIN" -v >/dev/null
    ;;
  os)
    EXPECTED=1.7.0-1build1
    CURRENT=$(dpkg-query -W -f='${Version}' libopengl0:amd64 2>/dev/null || true)
    if [ "$CURRENT" != "$EXPECTED" ]; then
      dpkg -i "$ROOT/system-debs/libopengl0_${EXPECTED}_amd64.deb" >/dev/null
    fi
    ldconfig
    say "OS 라이브러리(libopengl0 $EXPECTED) 확인"
    ;;
  *) echo 'Usage: restore-runtime.sh python|ollama|os' >&2; exit 2 ;;
esac
