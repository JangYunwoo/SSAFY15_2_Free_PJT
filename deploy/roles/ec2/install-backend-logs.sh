#!/usr/bin/env bash
# 사용법: sudo bash deploy/roles/ec2/install-backend-logs.sh   (EC2, 저장소 클론에서. 여러 번 돌려도 결과가 같다)
# main blue/green 로그를 EC2 journald 에 남기고(컨테이너를 지워도 유지), 매일 txt 로 7일 보관하도록 설치한다.
#   1. journald 설정 → /etc/systemd/journald.conf.d/seoulisland.conf
#   2. seoulisland-logs-archive.sh + systemd 타이머 (매일 00:10 KST)
#   3. 에러 알림 seoulisland-error-alert (ERROR 로그 → Mattermost, 웹훅 URL 은 /etc/seoulisland/alert.env 에 손으로)
#   4. /usr/local/bin/seoulisland-activate.sh 의 새 색 docker run 에 journald 로깅 한 줄 (원본은 .bak-<시각>)
# 이미 떠 있는 컨테이너는 그대로다. 다음 배포나 seoulisland-activate.sh "$(cat /srv/releases/CURRENT)" 부터 적용된다.
# 설명: docs/ops/backend-logs.md
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "sudo 로 실행" >&2; exit 1; }
SRC="$(cd "$(dirname "$0")" && pwd)"
ACTIVATE="${ACTIVATE:-/usr/local/bin/seoulisland-activate.sh}"
ETC="${INSTALL_ETC:-/etc}"
BIN="${INSTALL_BIN:-/usr/local/bin}"
SYSTEMCTL="${SYSTEMCTL:-systemctl}"
export LOG_LINE='  --log-driver journald --log-opt tag="{{.Name}}/$TAG/{{.ID}}" --log-opt mode=non-blocking --log-opt max-buffer-size=25m \'
export RUN_LINE='^docker run -d --name "\$NEW_NAME"'

echo "== 1/4 journald 설정"
install -D -m 644 "$SRC/seoulisland-journald.conf" "$ETC/systemd/journald.conf.d/seoulisland.conf"
"$SYSTEMCTL" restart systemd-journald

echo "== 2/4 매일 txt (seoulisland-logs-archive)"
install -m 755 "$SRC/seoulisland-logs-archive.sh" "$BIN/seoulisland-logs-archive.sh"
install -m 644 "$SRC/seoulisland-logs-archive.service" "$SRC/seoulisland-logs-archive.timer" "$ETC/systemd/system/"
"$SYSTEMCTL" daemon-reload
"$SYSTEMCTL" enable --now seoulisland-logs-archive.timer

echo "== 3/4 에러 알림 (seoulisland-error-alert → Mattermost)"
command -v jq >/dev/null && command -v curl >/dev/null || { echo "jq · curl 이 필요하다: sudo apt-get install -y jq curl" >&2; exit 1; }
install -m 755 "$SRC/seoulisland-error-alert.sh" "$BIN/seoulisland-error-alert.sh"
install -m 644 "$SRC/seoulisland-error-alert.service" "$ETC/systemd/system/"
install -d -m 700 "$ETC/seoulisland"
install -d -m 750 -g adm "${LOG_ROOT:-/var/log/seoulisland/backend}/errors"   # 에러 파일 폴더 (서비스는 이 폴더에만 쓴다)
"$SYSTEMCTL" daemon-reload
"$SYSTEMCTL" enable seoulisland-error-alert.service
"$SYSTEMCTL" restart seoulisland-error-alert.service   # 스크립트 · URL 이 바뀌었으면 다시 읽게
[ -f "$ETC/seoulisland/alert.env" ] || echo "※ 웹훅 URL 이 없어 알림은 아직 안 간다. docs/ops/backend-logs.md \"에러 알림\" 대로 $ETC/seoulisland/alert.env 를 만든다"

echo "== 4/4 활성화 스크립트 ($ACTIVATE)"
if grep -q -- '--log-driver journald' "$ACTIVATE"; then
  echo "이미 적용됨"
else
  n="$(grep -c "$RUN_LINE" "$ACTIVATE" || true)"
  [ "$n" = 1 ] || { echo "새 색 docker run 줄을 하나로 찾지 못함($n개) — docs/ops/backend-logs.md 를 보고 손으로 넣는다" >&2; exit 1; }
  tmp="$(mktemp "$ACTIVATE.XXXXXX")"
  trap 'rm -f "$tmp"' EXIT
  # 패턴 · 줄은 ENVIRON 으로 (awk -v 는 백슬래시를 풀어 \$ 가 줄 끝 기호가 된다)
  awk '{ print } $0 ~ ENVIRON["RUN_LINE"] { print ENVIRON["LOG_LINE"] }' "$ACTIVATE" > "$tmp"
  bash -n "$tmp"
  chmod 755 "$tmp"
  cp -p "$ACTIVATE" "$ACTIVATE.bak-$(date +%Y%m%d-%H%M%S)"
  # 새 파일로 바꿔 끼운다: 마침 배포가 돌고 있어도 그 bash 는 옛 파일을 끝까지 읽는다
  mv -f "$tmp" "$ACTIVATE"
  echo "journald 로깅 줄 추가:"
  grep -n -A1 "$RUN_LINE" "$ACTIVATE"
fi
echo "완료. 컨테이너를 새로 띄워야 적용된다: sudo $ACTIVATE \"\$(cat /srv/releases/CURRENT)\""
