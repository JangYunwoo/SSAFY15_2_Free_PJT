#!/bin/bash
# 사용법: sudo seoulisland-activate-role.sh <arena|racing> <TAG>
# 1번 작업 (docs/ops/server-roles.md). 역할 컨테이너 하나를 쉬는 색에 띄우고, 준비되면 그 역할 upstream 만 넘긴 뒤
# 옛 색을 drain(새 방 거절, 돌던 방은 /ws/<옛 색>/... 로 끝까지) → 방 0 또는 DRAIN_WAIT_SECONDS → 종료.
# main 은 기존 seoulisland-activate.sh (통합 모드, APP_ROLES 없음) 그대로.
set -euo pipefail
exec 9>/run/seoulisland-roles.lock
flock 9

ROLE="${1:?역할 arena|racing}"
TAG="${2:?TAG 필요}"
R=/srv/releases
ENV_FILE=/srv/s15p31b206/backend/.env.runtime
UPSTREAM=/etc/nginx/conf.d/seoulisland-roles-upstream.conf
DRAIN_WAIT_SECONDS="${DRAIN_WAIT_SECONDS:-660}"
JAR="$R/backend/$TAG.jar"
[ -f "$JAR" ] || { echo "릴리스 없음: $TAG" >&2; exit 1; }

case "$ROLE" in
  arena)  BLUE=8083; GREEN=8084; CPUS=1.25; MEM=2g;    HEAP=1280m; POOL=8; TICKS=6 ;;
  racing) BLUE=8085; GREEN=8086; CPUS=0.75; MEM=1536m; HEAP=1024m; POOL=6; TICKS=4 ;;
  *) echo "역할은 arena | racing (main 은 seoulisland-activate.sh)" >&2; exit 2 ;;
esac
name_of() { echo "seoulisland-$ROLE-$1"; }
port_of() { [ "$1" = blue ] && echo "$BLUE" || echo "$GREEN"; }

CUR=$(grep "upstream seoulisland_$ROLE " "$UPSTREAM" 2>/dev/null | grep -o '127.0.0.1:[0-9]*' | head -1 || true)
if [ "$CUR" = "127.0.0.1:$BLUE" ]; then OLD=blue; NEW=green; else OLD=green; NEW=blue; fi
OLD_PORT=$(port_of "$OLD"); NEW_PORT=$(port_of "$NEW")
echo "[$ROLE] $OLD($OLD_PORT) → $NEW($NEW_PORT), $TAG"

docker rm -f "$(name_of "$NEW")" >/dev/null 2>&1 || true
docker run -d --name "$(name_of "$NEW")" --restart unless-stopped \
  --network backend_default -p "127.0.0.1:$NEW_PORT:8080" \
  --env-file "$ENV_FILE" \
  -e APP_ROLES="$ROLE" -e APP_INSTANCE_COLOR="$NEW" \
  -e DB_POOL_MAX="$POOL" -e DB_POOL_MIN_IDLE="$(( POOL / 2 ))" \
  -e REALTIME_TICK_THREADS="$TICKS" -e APP_SANCTIONS_RELOAD_MS=5000 \
  -e JAVA_TOOL_OPTIONS="-Xms$HEAP -Xmx$HEAP -XX:+UseG1GC -XX:MaxGCPauseMillis=50" \
  --cpus "$CPUS" --memory "$MEM" --memory-swap "$MEM" --stop-timeout 60 \
  --label seoulisland.role="$ROLE" --label seoulisland.color="$NEW" --label seoulisland.tag="$TAG" \
  -v "$JAR":/app/app.jar:ro \
  eclipse-temurin:21-jre-jammy java -jar /app/app.jar >/dev/null

READY=no
for _ in $(seq 1 240); do
  if curl -sf -m 3 -o /dev/null "http://127.0.0.1:$NEW_PORT/actuator/health/readiness"; then READY=yes; break; fi
  [ "$(docker inspect -f '{{.State.Running}}' "$(name_of "$NEW")" 2>/dev/null)" = true ] || break
  sleep 1
done
if [ "$READY" != yes ] || ! docker logs "$(name_of "$NEW")" 2>&1 | grep "event=app_roles roles=$ROLE" >/dev/null; then
  echo "[$ROLE] 새 색 준비 실패 — 전환 안 함 ($OLD 그대로)" >&2
  docker logs --tail 40 "$(name_of "$NEW")" >&2 2>&1 || true
  docker rm -f "$(name_of "$NEW")" >/dev/null 2>&1 || true
  exit 1
fi

if [ -f "$UPSTREAM" ]; then
  cp "$UPSTREAM" "$UPSTREAM.prev"
  sed -i "/upstream seoulisland_$ROLE /s/127.0.0.1:[0-9]*/127.0.0.1:$NEW_PORT/" "$UPSTREAM"
  if ! nginx -t -q; then
    cp "$UPSTREAM.prev" "$UPSTREAM"; docker rm -f "$(name_of "$NEW")" >/dev/null 2>&1 || true
    echo "[$ROLE] nginx 설정 오류 → 전환 취소" >&2; exit 1
  fi
  systemctl reload nginx
  echo "[$ROLE] upstream → $NEW"
fi
echo "$(date '+%F %T') $ROLE $TAG ($NEW)" >> "$R/HISTORY-roles"

if docker inspect "$(name_of "$OLD")" >/dev/null 2>&1; then
  CRED=$(grep '^WORKER_CREDENTIALS=' "$ENV_FILE" | cut -d= -f2- | tr -d '"' | cut -d, -f1)
  AUTH=(-H "X-Worker-Id: ${CRED%%:*}" -H "X-Worker-Secret: ${CRED#*:}")
  if curl -sf -m 5 -o /dev/null -X POST "${AUTH[@]}" "http://127.0.0.1:$OLD_PORT/api/internal/v1/drain"; then
    deadline=$(( $(date +%s) + DRAIN_WAIT_SECONDS ))
    while [ "$(date +%s)" -lt "$deadline" ]; do
      rooms=$(curl -sf -m 5 "${AUTH[@]}" "http://127.0.0.1:$OLD_PORT/api/internal/v1/drain/status" | sed -n 's/.*"rooms":\([0-9]*\).*/\1/p' || true)
      echo "$(date +%T) [$ROLE] 옛 색 $OLD 남은 방: ${rooms:-?}"
      [ "${rooms:-0}" = 0 ] && break
      sleep 10
    done
  fi
  docker stop -t 60 "$(name_of "$OLD")" >/dev/null 2>&1 || true
  docker rm "$(name_of "$OLD")" >/dev/null 2>&1 || true
fi
echo "[$ROLE] OK: $NEW($NEW_PORT) $TAG"
