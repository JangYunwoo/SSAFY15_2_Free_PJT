#!/usr/bin/env bash
# 사용법: sudo seoulisland-logs-archive.sh [YYYY-MM-DD]   (기본: 어제, 한국 시간)
# CloudWatch /seoulisland/backend 에서 그날 main blue/green 로그를 받아 EC2 디스크에 txt 로 쓰고,
# 7일 지난 날짜 폴더는 지운다. 매일 00:10(KST) seoulisland-logs-archive.timer 가 어제 것을 받는다.
# 결과: /var/log/seoulisland/backend/<날짜>/seoulisland-backend-<색>.txt (한 줄 = 로그 스트림 \t 로그)
# 자격 증명은 EC2 IAM Role (logs:FilterLogEvents). 자세한 내용: docs/ops/cloudwatch-logs.md
set -euo pipefail

REGION="${LOG_REGION:-ap-northeast-2}"
GROUP="${LOG_GROUP:-/seoulisland/backend}"
ROOT="${LOG_ARCHIVE_DIR:-/var/log/seoulisland/backend}"
KEEP_DAYS="${LOG_KEEP_DAYS:-7}"
AWS="${AWS_CLI:-aws}"
export TZ=KST-9 AWS_PAGER="" LC_ALL=C   # KST-9 = UTC+9 (POSIX 형식이라 tzdata 없이도 된다)

DAY="${1:-$(date -d yesterday +%F)}"
[[ "$DAY" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && date -d "$DAY" >/dev/null 2>&1 || { echo "날짜는 YYYY-MM-DD: $DAY" >&2; exit 2; }
START=$(( $(date -d "$DAY" +%s) * 1000 ))
END=$(( $(date -d "$DAY + 1 day" +%s) * 1000 - 1 ))   # filter-log-events 의 end-time 은 그 시각을 포함한다

umask 027
OUT="$ROOT/$DAY"
mkdir -p "$OUT"
trap 'rm -f "$OUT"/.*.txt.tmp' EXIT   # 받다 실패하면 반쯤 쓴 파일은 지우고, 전에 받은 txt 는 그대로 둔다
for color in blue green; do
  name="seoulisland-backend-$color"
  tmp="$OUT/.$name.txt.tmp"
  # 여러 컨테이너(스트림)의 로그가 섞여 오므로 시각순으로 정렬한 뒤 시각(ms) 열은 뺀다. 로그 본문에 시각이 있다.
  "$AWS" logs filter-log-events --region "$REGION" --log-group-name "$GROUP" \
    --log-stream-name-prefix "$name/" --start-time "$START" --end-time "$END" \
    --query 'events[].[timestamp,logStreamName,message]' --output text \
    | sort -s -n -k1,1 | cut -f2- > "$tmp"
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
