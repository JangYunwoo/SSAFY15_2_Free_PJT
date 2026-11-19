#!/usr/bin/env bash
# main blue/green 의 ERROR 로그를 journald 에서 따라 읽어 Mattermost Incoming Webhook 으로 알린다.
# systemd seoulisland-error-alert.service 가 늘 띄워 둔다. 설명: docs/ops/backend-logs.md "에러 알림 (Mattermost)"
#   - 1분(ALERT_WINDOW_SEC) 동안 난 에러를 한 메시지로 묶는다
#   - 같은 에러(색 + 로거 + 예외 종류)는 10분(ALERT_REPEAT_SEC)에 한 번만 자세히 알린다. 그 사이엔 건수만 센다
#   - 웹훅 URL 은 /etc/seoulisland/alert.env 의 MATTERMOST_WEBHOOK_URL (root 만 읽음, 저장소에 넣지 않는다)
# 이 서비스가 멈춰 있던 동안의 에러는 알리지 않는다 (로그는 journald 에 그대로 있다).
set -uo pipefail

URL="${MATTERMOST_WEBHOOK_URL:-}"
WINDOW="${ALERT_WINDOW_SEC:-60}"
REPEAT="${ALERT_REPEAT_SEC:-600}"
MAX_ITEMS="${ALERT_MAX_ITEMS:-5}"
CONTAINERS="${ALERT_CONTAINERS:-seoulisland-backend-blue seoulisland-backend-green}"
JOURNALCTL="${JOURNALCTL:-journalctl}"
SEND="${ALERT_SEND_CMD:-}"   # 시험용: 지정하면 웹훅 대신 이 명령의 stdin 으로 JSON 을 넘긴다

if [ -z "$URL" ] && [ -z "$SEND" ]; then
  echo "MATTERMOST_WEBHOOK_URL 없음 (/etc/seoulisland/alert.env). 넣은 뒤: sudo systemctl restart seoulisland-error-alert" >&2
  exec sleep infinity
fi

matches=()
for c in $CONTAINERS; do matches+=("CONTAINER_NAME=$c"); done

# journald 한 항목(JSON) → 에러면 한 줄 요약 JSON, 아니면 아무것도 안 냄
# 앱 로그는 한 줄 JSON(ECS). JSON 이 아닌 줄(JVM 이 stderr 에 직접 쓴 OOM 등)도 예외 · 치명 낱말이 있으면 에러로 본다
read -r -d '' TO_EVENT <<'JQ'
fromjson? | select(type == "object")
| . as $e
| select(.MESSAGE | type == "string")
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

flush() {
  [ -n "$batch" ] || return 0
  local now groups text keys key
  now=$(date +%s)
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
      --arg from "$(kst "$batch_start")" --arg to "$(kst "$now")" --argjson max "$MAX_ITEMS" '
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
        + "\n\n보기: `sudo journalctl --since \"\($from)\" CONTAINER_NAME=seoulisland-backend-<색> | grep ERROR`"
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
# jq -R + fromjson?: 깨진 줄 하나 때문에 감시 전체가 멈추지 않게 줄마다 따로 읽는다
done < <("$JOURNALCTL" -f -n 0 -o json --no-pager "${matches[@]}" | jq -cR --unbuffered "$TO_EVENT")
