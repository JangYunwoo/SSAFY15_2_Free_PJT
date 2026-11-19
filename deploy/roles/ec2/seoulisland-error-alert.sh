#!/usr/bin/env bash
# main blue/green 의 ERROR 로그를 journald 에서 따라 읽어 Mattermost Incoming Webhook 으로 알린다.
# systemd seoulisland-error-alert.service 가 늘 띄워 둔다. 설명: docs/ops/backend-logs.md "에러 알림 (Mattermost)"
#   - 1분(ALERT_WINDOW_SEC) 동안 난 에러를 한 메시지로 묶는다
#   - 같은 에러(색 + 로거 + 예외 종류)는 10분(ALERT_REPEAT_SEC)에 한 번만 자세히 알린다. 그 사이엔 건수만 센다
#   - 웹훅 URL 은 /etc/seoulisland/alert.env 의 MATTERMOST_WEBHOOK_URL (root 만 읽음, 저장소에 넣지 않는다)
#   - 묶음마다 에러 전체(스택 포함)를 /var/log/seoulisland/backend/errors/<YYYY_MMDD_HHMM>_errorlog.txt 로 남긴다
#     (AI 에게 그대로 넘겨 분석하는 용도. 7일 지난 파일은 seoulisland-logs-archive.sh 가 지운다). 웹훅 URL 이 없어도 남긴다
# 이 서비스가 멈춰 있던 동안의 에러는 알리지 않는다 (로그는 journald 에 그대로 있다).
set -uo pipefail

URL="${MATTERMOST_WEBHOOK_URL:-}"
WINDOW="${ALERT_WINDOW_SEC:-60}"
REPEAT="${ALERT_REPEAT_SEC:-600}"
MAX_ITEMS="${ALERT_MAX_ITEMS:-5}"
CONTAINERS="${ALERT_CONTAINERS:-seoulisland-backend-blue seoulisland-backend-green}"
JOURNALCTL="${JOURNALCTL:-journalctl}"
SEND="${ALERT_SEND_CMD:-}"   # 시험용: 지정하면 웹훅 대신 이 명령의 stdin 으로 JSON 을 넘긴다
ERROR_DIR="${ALERT_ERROR_DIR:-/var/log/seoulisland/backend/errors}"
READ_GROUP="${LOG_READ_GROUP:-adm}"
FILE_MAX="${ALERT_FILE_MAX:-300}"   # 한 파일에 자세히 적는 에러 수 (넘으면 요약에 건수만)
umask 027

if [ -z "$URL" ] && [ -z "$SEND" ]; then
  echo "MATTERMOST_WEBHOOK_URL 없음 (/etc/seoulisland/alert.env) — 에러 파일만 남긴다. 넣은 뒤: sudo systemctl restart seoulisland-error-alert" >&2
fi

matches=()
for c in $CONTAINERS; do matches+=("CONTAINER_NAME=$c"); done

# journald 항목(JSON 한 줄씩) → 에러면 한 줄 요약 JSON, 아니면 아무것도 안 냄
# 앱 로그는 한 줄 JSON(ECS). JSON 이 아닌 줄(JVM 이 stderr 에 직접 쓴 OOM 등)도 예외 · 치명 낱말이 있으면 에러로 본다
# Docker 는 16KB 넘는 줄(긴 스택)을 조각으로 나눠 남긴다: CONTAINER_PARTIAL_MESSAGE=true 조각들 + 같은 PARTIAL_ID 의 마지막 조각.
# 조각을 모아 하나로 붙인 뒤 판단한다 (못 붙이면 JSON 이 깨져 에러가 통째로 빠진다). 끝나지 않은 조각은 200개 넘게 쌓이면 버린다
read -r -d '' TO_EVENT <<'JQ'
foreach (inputs | fromjson? | select(type == "object") | select(.MESSAGE | type == "string")) as $e
  ({parts: {}, out: null};
   ($e.CONTAINER_PARTIAL_ID // "") as $pid
   | if $e.CONTAINER_PARTIAL_MESSAGE == "true" then
       (if (.parts | length) > 200 then .parts = {} else . end)
       | .parts[$pid] += $e.MESSAGE | .out = null
     elif $pid != "" then
       .out = ($e + {MESSAGE: ((.parts[$pid] // "") + $e.MESSAGE)}) | del(.parts[$pid])
     else
       .out = $e
     end;
   .out // empty)
| . as $e
| (.MESSAGE | fromjson? // null) as $j
| if ($j | type) == "object" then
    select(($j.log.level? // "") == "ERROR")
    | {logger: ($j.log.logger? // "-"), type: ($j.error.type? // "-"),
       msg: ($j.message? // "" | tostring), err: ($j.error.message? // "" | tostring), stack: ($j.error.stack_trace? // "" | tostring)}
  else
    select($e.MESSAGE | test("Exception in thread|OutOfMemoryError|StackOverflowError|FATAL|SIGSEGV"))
    | {logger: "stdout", type: "-", msg: $e.MESSAGE, err: "", stack: ""}
  end
| . + {color: (($e.CONTAINER_NAME // "?") | sub("^seoulisland-backend-"; "")),
       tag: (($e.SYSLOG_IDENTIFIER // "") | split("/") | .[1] // "-"),
       ts: (($e.__REALTIME_TIMESTAMP // "0") | tonumber / 1000000 | floor)}
JQ

declare -A last_sent=()
batch=""
batch_start=0

kst() { TZ=KST-9 date -d "@$1" +%H:%M:%S; }
kst_full() { TZ=KST-9 date -d "@$1" '+%Y-%m-%d %H:%M:%S'; }

# 묶음 전체를 사람 · AI 가 읽는 txt 로. $1 = 시작 epoch, $2 = 끝 epoch. 쓴 파일 경로를 출력
write_errorlog() {
  local f
  f="$ERROR_DIR/$(TZ=KST-9 date -d "@$1" +%Y_%m%d_%H%M)_errorlog.txt"
  mkdir -p "$ERROR_DIR" 2>/dev/null
  if printf '%s' "$batch" | jq -rs --arg from "$(kst_full "$1")" --arg to "$(kst_full "$2")" \
      --arg since "$(kst_full $(( $1 - 60 )))" --arg until "$(kst_full $(( $2 + 60 )))" --argjson max "$FILE_MAX" '
    def t: . + 32400 | strftime("%H:%M:%S");
    length as $total
    | (group_by([.color, .logger, .type]) | map({n: length, color: .[0].color, logger: .[0].logger, type: .[0].type}) | sort_by(-.n)) as $g
    | ([.[].color] | unique) as $colors
    | "# 동글스울 백엔드 에러 로그\n"
      + "# 기간: \($from) ~ \($to) KST · 에러 \($total)건 · 종류 \($g | length)가지 · 서버: \($colors | join(", "))\n"
      + "# 앞뒤 로그(정보 · 경고 포함) 보기: journalctl --since \"\($since)\" --until \"\($until)\" "
      + ($colors | map("CONTAINER_NAME=seoulisland-backend-\(.)") | join(" ")) + "\n"
      + "\n## 요약 (건수 · 서버 · 위치 · 예외)\n"
      + ($g | map("  \(.n)건  \(.color)  \(.logger)  \(.type)") | join("\n")) + "\n"
      + (.[0:$max] | to_entries | map(
          "\n## 에러 \(.key + 1)/\($total)  \(.value.ts | t) KST · \(.value.color) · 릴리스 \(.value.tag)\n"
          + "위치: \(.value.logger)\n"
          + (if .value.type != "-" then "예외: \(.value.type)\n" else "" end)
          + "메시지: \(.value.msg)\n"
          + (if .value.err != "" then "원인: \(.value.err)\n" else "" end)
          + (if .value.stack != "" then "스택:\n\(.value.stack)\n" else "" end)
        ) | join(""))
      + (if $total > $max then "\n… 에러 \($total - $max)건은 위 요약에 건수만 (자세히는 앞뒤 로그 보기 명령)\n" else "" end)
    ' >> "$f"; then
    chgrp "$READ_GROUP" "$f" 2>/dev/null
    chmod 640 "$f" 2>/dev/null
    printf '%s' "$f"
  else
    echo "에러 파일 쓰기 실패: $f" >&2
  fi
}

flush() {
  [ -n "$batch" ] || return 0
  local now groups text keys key errfile
  now=$(date +%s)
  errfile=$(write_errorlog "$batch_start" "$now")
  if [ -z "$URL" ] && [ -z "$SEND" ]; then batch=""; batch_start=0; return 0; fi
  # 같은 에러끼리 묶기: [{key, color, tag, logger, type, count, first, sample}]
  groups=$(printf '%s' "$batch" | jq -sc '
    group_by([.color, .logger, .type])
    | map({key: ([.[0].color, .[0].logger, .[0].type] | join("|")),
           color: .[0].color, tag: (map(.tag) | unique | join(", ")), logger: .[0].logger, type: .[0].type,
           count: length, first: (map(.ts) | min), sample: .[0]})
    | sort_by(-.count)')
  # 10분 안에 이미 자세히 알린 에러는 "반복" 으로만 센다
  keys=$(printf '%s' "$groups" | jq -r '.[].key')
  local fresh=()
  while IFS= read -r key; do
    [ -n "$key" ] || continue
    if [ $(( now - ${last_sent[$key]:-0} )) -ge "$REPEAT" ]; then fresh+=("$key"); fi
  done <<< "$keys"
  if [ "${#fresh[@]}" -gt 0 ]; then
    text=$(printf '%s' "$groups" | jq -r \
      --argjson fresh "$(printf '%s\n' "${fresh[@]}" | jq -R . | jq -sc .)" \
      --arg from "$(kst "$batch_start")" --arg to "$(kst "$now")" --argjson max "$MAX_ITEMS" --arg file "$errfile" '
      def cut(n): if length > n then .[0:n] + " …" else . end;
      def stack: split("\n") | map(select(length > 0)) | .[0:12] | join("\n");
      (map(select(.key as $k | $fresh | index($k)))) as $new
      | (map(select(.key as $k | $fresh | index($k) | not))) as $old
      | (map(.count) | add) as $total
      | ([.[].color] | unique | join(" · ")) as $colors
      | ":rotating_light: **백엔드 에러 \($total)건** · \($colors) · \($from) ~ \($to) KST\n"
        + ($new[0:$max] | to_entries | map(
            "\n**\(.key + 1)) `\(.value.logger)`** \(if .value.type != "-" then "`\(.value.type)` " else "" end)× \(.value.count)  "
            + "(\(.value.color) · \(.value.tag))\n"
            + "> \((.value.sample.msg | cut(300)) | gsub("\n"; "\n> "))"
            + (if .value.sample.err != "" then "\n> " + (.value.sample.err | cut(300) | gsub("\n"; "\n> ")) else "" end)
            + (if .value.sample.stack != "" then "\n```\n" + (.value.sample.stack | stack | cut(1500)) + "\n```" else "" end)
          ) | join("\n"))
        + (if ($new | length) > $max then "\n\n… 다른 에러 \(($new | length) - $max)종 더" else "" end)
        + (if ($old | length) > 0 then "\n\n(10분 안에 이미 알린 에러 \($old | length)종 \($old | map(.count) | add)건은 건수만)" else "" end)
        + (if $file != "" then "\n\n전체 내용(스택 포함, AI 분석용): `\($file)`" else "" end)
        + "\n보기: `journalctl --since \"\($from)\" CONTAINER_NAME=seoulisland-backend-<색> | grep ERROR`"
      | cut(12000)')
    local payload
    payload=$(jq -nc --arg text "$text" '{text: $text}')
    if [ -n "$SEND" ]; then
      printf '%s' "$payload" | $SEND || echo "알림 보내기 실패 (시험 명령)" >&2
    elif ! printf '%s' "$payload" | curl -sS -m 10 -o /dev/null --fail -H 'Content-Type: application/json' --data-binary @- "$URL"; then
      echo "Mattermost 알림 보내기 실패 (에러 $(printf '%s' "$groups" | jq '[.[].count] | add')건 묶음)" >&2
    fi
    for key in "${fresh[@]}"; do last_sent[$key]=$now; done
  fi
  batch=""
  batch_start=0
}

echo "에러 감시 시작: $CONTAINERS (묶음 ${WINDOW}s, 같은 에러 ${REPEAT}s)"
while true; do
  wait_s=3600
  if [ "$batch_start" -gt 0 ]; then
    wait_s=$(( batch_start + WINDOW - $(date +%s) ))
    [ "$wait_s" -gt 0 ] || { flush; continue; }
  fi
  if IFS= read -r -t "$wait_s" ev; then
    [ -n "$ev" ] || continue
    batch+="$ev"$'\n'
    [ "$batch_start" -gt 0 ] || batch_start=$(date +%s)
  else
    rc=$?
    if [ "$rc" -gt 128 ]; then flush; continue; fi   # 시간 초과 → 묶음 보내기
    flush                                             # journalctl 이 끝남 → 남은 것 보내고 종료 (systemd 가 다시 띄움)
    echo "journalctl 이 끝났다 — 다시 시작" >&2
    exit 1
  fi
# jq -nR + inputs | fromjson?: 깨진 줄 하나 때문에 감시 전체가 멈추지 않게 줄마다 따로 읽는다
# --all: 없으면 -o json 이 4KB 넘는 MESSAGE(스택 붙은 에러 대부분)를 null 로 바꿔 알림에서 빠진다
done < <("$JOURNALCTL" -f -n 0 -o json --all --no-pager "${matches[@]}" | jq -ncR --unbuffered "$TO_EVENT")
