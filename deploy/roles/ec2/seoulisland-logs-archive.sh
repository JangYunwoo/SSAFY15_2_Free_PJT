#!/usr/bin/env bash
# 사용법: sudo seoulisland-logs-archive.sh [YYYY-MM-DD]   (기본: 어제, 한국 시간)
# EC2 journald 에 쌓인 main blue/green 로그(Docker journald 드라이버)에서 그날 것을 txt 로 쓰고,
# 7일 지난 날짜 폴더는 지운다. 매일 00:10(KST) seoulisland-logs-archive.timer 가 어제 것을 받는다.
# 결과: /var/log/seoulisland/backend/<날짜>/seoulisland-backend-<색>.txt
#   한 줄 = <시각> <호스트> <컨테이너 이름>/<릴리스 TAG>/<컨테이너 ID>[pid]: <로그 한 줄(JSON)>
# adm 그룹(ubuntu 포함)이 읽을 수 있다 → scp 로 바로 받는다. 자세한 내용: docs/ops/backend-logs.md
set -euo pipefail

ROOT="${LOG_ARCHIVE_DIR:-/var/log/seoulisland/backend}"
KEEP_DAYS="${LOG_KEEP_DAYS:-7}"
READ_GROUP="${LOG_READ_GROUP:-adm}"
JOURNALCTL="${JOURNALCTL:-journalctl}"
export TZ=KST-9 LC_ALL=C.UTF-8   # KST-9 = UTC+9 (POSIX 형식이라 tzdata 없이도 된다)

DAY="${1:-$(date -d yesterday +%F)}"
[[ "$DAY" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && date -d "$DAY" >/dev/null 2>&1 || { echo "날짜는 YYYY-MM-DD: $DAY" >&2; exit 2; }
NEXT="$(date -d "$DAY + 1 day" +%F)"

umask 027
OUT="$ROOT/$DAY"
install -d -m 750 -g "$READ_GROUP" "$ROOT" "$OUT"
trap 'rm -f "$OUT"/.*.txt.tmp' EXIT   # 쓰다 실패하면 반쯤 쓴 파일은 지우고, 전에 쓴 txt 는 그대로 둔다
for color in blue green; do
  name="seoulisland-backend-$color"
  tmp="$OUT/.$name.txt.tmp"
  # --all: 한글 등 UTF-8 본문을 [blob data] 로 줄이지 않게
  "$JOURNALCTL" --no-pager --quiet --all --output=short-iso-precise \
    --since "$DAY 00:00:00" --until "$NEXT 00:00:00" "CONTAINER_NAME=$name" > "$tmp"
  chgrp "$READ_GROUP" "$tmp"
  chmod 640 "$tmp"
  mv -f "$tmp" "$OUT/$name.txt"
  echo "$OUT/$name.txt: $(wc -l < "$OUT/$name.txt")줄"
done

# 보관: 오늘 기준 KEEP_DAYS 일 전보다 이른 날짜 폴더를 지운다 (기본 7 → 어제부터 7일치가 남는다)
CUTOFF="$(date -d "today - $KEEP_DAYS days" +%F)"
for dir in "$ROOT"/[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]; do
  [ -d "$dir" ] || continue
  if [[ "${dir##*/}" < "$CUTOFF" ]]; then
    rm -rf -- "$dir"
    echo "지움: $dir"
  fi
done
# 에러 파일(errors/YYYY_MMDD_HHMM_errorlog.txt, seoulisland-error-alert 가 씀)도 같은 기준으로
CUTOFF_ERR="${CUTOFF//-/}"   # YYYYMMDD
for f in "$ROOT"/errors/[0-9][0-9][0-9][0-9]_[0-9][0-9][0-9][0-9]_[0-9][0-9][0-9][0-9]_errorlog.txt; do
  [ -f "$f" ] || continue
  name="${f##*/}"
  if [[ "${name:0:4}${name:5:4}" < "$CUTOFF_ERR" ]]; then
    rm -f -- "$f"
    echo "지움: $f"
  fi
done
