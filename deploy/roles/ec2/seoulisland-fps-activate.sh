#!/usr/bin/env bash
set -euo pipefail

[ "$(id -u)" = 0 ] || { echo "Run FPS activation with sudo" >&2; exit 1; }
TAG="${1:?release tag required}"
REPO="${FPS_REPO:-/srv/s15p31b206}"
RELEASES="${FPS_RELEASES:-/srv/releases}"
RUNTIME_ENV="${FPS_BACKEND_ENV:-$REPO/backend/.env.runtime}"
WORKER_ENV="${FPS_WORKER_ENV:-/etc/seoulisland-fps.env}"
ROLES_SNIPPET="${FPS_ROLES_SNIPPET:-/etc/nginx/snippets/seoulisland-roles.conf}"
FPS_SNIPPET="${FPS_NGINX_SNIPPET:-/etc/nginx/snippets/seoulisland-fps.conf}"
SOURCE_NGINX="$REPO/deploy/roles/ec2/seoulisland-fps-nginx.conf"
DEST="$RELEASES/fps/$TAG"
TMP="$DEST.tmp"

for path in \
  frontend/server/fps-server.mjs frontend/server/fps-battle-transport.mjs \
  frontend/src/game/fps/core.js frontend/src/game/minigames/battleTerrain.js \
  frontend/node_modules/three/package.json frontend/node_modules/@dimforge/rapier3d-compat/package.json \
  shared/battle-rules.json shared/battle-terrain.json shared/battle-player-rules.json; do
  [ -s "$REPO/$path" ] || { echo "Missing FPS runtime input: $path" >&2; exit 1; }
done
[ -s "$SOURCE_NGINX" ] || { echo "Missing FPS nginx configuration" >&2; exit 1; }
[ -s "$RUNTIME_ENV" ] && [ -s "$ROLES_SNIPPET" ] || { echo "Production backend/nginx configuration is missing" >&2; exit 1; }

rm -rf -- "$TMP"
install -d -m 755 "$TMP/frontend/src/game/minigames" "$TMP/frontend/node_modules/@dimforge" "$TMP/shared"
cp -a "$REPO/frontend/server" "$TMP/frontend/"
cp -a "$REPO/frontend/src/game/fps" "$TMP/frontend/src/game/"
cp -a "$REPO/frontend/src/game/minigames/battleTerrain.js" "$TMP/frontend/src/game/minigames/"
cp -a "$REPO/frontend/node_modules/three" "$TMP/frontend/node_modules/"
cp -a "$REPO/frontend/node_modules/@dimforge/rapier3d-compat" "$TMP/frontend/node_modules/@dimforge/"
cp -a "$REPO/shared/battle-rules.json" "$REPO/shared/battle-terrain.json" "$REPO/shared/battle-player-rules.json" "$TMP/shared/"
rm -rf -- "$DEST"
mv "$TMP" "$DEST"

if [ ! -s "$WORKER_ENV" ]; then
  umask 077
  printf 'FPS_BRIDGE_SECRET=%s\nFPS_ALLOWED_ORIGINS=https://k15b206.p.ssafy.io,https://jngbnmn.com,https://www.jngbnmn.com\nFPS_INTERNAL_URL=http://seoulisland-fps:5281\nFPS_HOST=0.0.0.0\nFPS_INTERNAL_HOST=0.0.0.0\n' "$(openssl rand -hex 32)" > "$WORKER_ENV"
fi
chown root:root "$WORKER_ENV"
chmod 600 "$WORKER_ENV"
secret="$(sed -n 's/^FPS_BRIDGE_SECRET=//p' "$WORKER_ENV" | tail -n 1)"
[ "${#secret}" -ge 32 ] || { echo "FPS bridge secret is invalid" >&2; exit 1; }
set_runtime_env() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp "$RUNTIME_ENV.XXXXXXXX")"
  grep -v "^${key}=" "$RUNTIME_ENV" > "$tmp" || true
  printf '%s=%s\n' "$key" "$value" >> "$tmp"
  chown --reference="$RUNTIME_ENV" "$tmp"
  chmod --reference="$RUNTIME_ENV" "$tmp"
  mv "$tmp" "$RUNTIME_ENV"
}
set_runtime_env FPS_BRIDGE_SECRET "$secret"
set_runtime_env FPS_INTERNAL_URL http://seoulisland-fps:5281

old_present=no
if docker inspect seoulisland-fps >/dev/null 2>&1; then old_present=yes; docker stop -t 20 seoulisland-fps >/dev/null; fi
docker rm -f seoulisland-fps-next >/dev/null 2>&1 || true
rollback_worker() {
  docker rm -f seoulisland-fps-next >/dev/null 2>&1 || true
  if [ "$old_present" = yes ]; then docker start seoulisland-fps >/dev/null || true; fi
}
trap rollback_worker ERR
docker run -d --name seoulisland-fps-next --network backend_default --network-alias seoulisland-fps \
  -p 127.0.0.1:5280:5280 --env-file "$WORKER_ENV" \
  --restart=no --cpus 1.5 --memory 2g --memory-swap 2g \
  --label seoulisland.role=fps --label seoulisland.tag="$TAG" \
  -v "$DEST:/workspace:ro" -w /workspace node:22-bookworm-slim \
  node frontend/server/fps-server.mjs >/dev/null
ready=no
for _ in $(seq 1 60); do
  if curl -fsS --max-time 2 http://127.0.0.1:5280/fps-api/health >/dev/null; then ready=yes; break; fi
  [ "$(docker inspect -f '{{.State.Running}}' seoulisland-fps-next 2>/dev/null)" = true ] || break
  sleep 1
done
[ "$ready" = yes ] || { docker logs --tail 80 seoulisland-fps-next >&2 2>&1 || true; false; }
if [ "$old_present" = yes ]; then docker rm seoulisland-fps >/dev/null; fi
docker rename seoulisland-fps-next seoulisland-fps
docker update --restart=unless-stopped seoulisland-fps >/dev/null

backup_roles="$(mktemp)"
backup_fps="$(mktemp)"
cp -p "$ROLES_SNIPPET" "$backup_roles"
had_fps=no
if [ -f "$FPS_SNIPPET" ]; then cp -p "$FPS_SNIPPET" "$backup_fps"; had_fps=yes; fi
restore_nginx() {
  cp -p "$backup_roles" "$ROLES_SNIPPET"
  if [ "$had_fps" = yes ]; then cp -p "$backup_fps" "$FPS_SNIPPET"; else rm -f -- "$FPS_SNIPPET"; fi
  nginx -t >/dev/null 2>&1 && systemctl reload nginx || true
}
trap 'restore_nginx; rollback_worker' ERR
install -m 644 "$SOURCE_NGINX" "$FPS_SNIPPET"
include='include /etc/nginx/snippets/seoulisland-fps.conf;'
grep -Fqx "$include" "$ROLES_SNIPPET" || printf '\n%s\n' "$include" >> "$ROLES_SNIPPET"
nginx -t
systemctl reload nginx
curl -fsS --max-time 5 --resolve k15b206.p.ssafy.io:443:127.0.0.1 https://k15b206.p.ssafy.io/fps-api/health >/dev/null
trap - ERR
rm -f -- "$backup_roles" "$backup_fps"
echo "FPS worker active: $TAG"
