#!/usr/bin/env bash
set -euo pipefail

# This wrapper runs as root; the existing deployer keeps its original runner user.
[ "$(id -u)" = 0 ] || { echo "Run this wrapper with sudo" >&2; exit 1; }
DEPLOY_USER="${SUDO_USER:?Invoke through sudo from the deployment runner}"
REPO="${CASINO_DEPLOY_REPO:-/srv/s15p31b206}"
RELEASES="${CASINO_RELEASES:-/srv/releases}"
STATE="${CASINO_CUTOVER_STATE_DIR:-/var/lib/seoulisland/casino-chip-cutover}"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
DEPLOYER="${CASINO_DEPLOYER:-$SCRIPT_DIR/seoulisland-deploy.sh}"
BACKUP="${CASINO_DB_BACKUP:-/usr/local/bin/seoulisland-db-backup.sh}"
ACTIVATE_MAIN="${CASINO_ACTIVATE_MAIN:-/usr/local/bin/seoulisland-activate.sh}"
ACTIVATE_ROLE="${CASINO_ACTIVATE_ROLE:-/usr/local/bin/seoulisland-activate-role.sh}"
ROLES_CONF="${CASINO_ROLES_CONF:-/etc/nginx/conf.d/seoulisland-roles-upstream.conf}"
WAIT_SECONDS="${CASINO_CUTOVER_WAIT_SECONDS:-900}"
REQUESTED_SHA="${1:?Expected CI commit SHA is required}"
[[ "$REQUESTED_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "Expected a full CI commit SHA" >&2; exit 1; }
git_server() { sudo -u "$DEPLOY_USER" -- git -C "$REPO" "$@"; }
MIGRATIONS=(
  backend/src/main/resources/db/migration/V20261031124836__unify_casino_chip_wallet.sql
  backend/src/main/resources/db/migration/V20261031145650__blackjack_round_currency.sql
)


role_units() {
  systemctl list-units --all --type=service --plain --no-legend 'seoulisland-roles-*' | awk '{print $1}'
}

# Main, role-labelled nodes, and containers mounting this app's release JARs only.
# PostgreSQL and other applications have neither these names nor these JAR mounts.
app_container_info() {
  local ids id name role mounts running restarting infos
  ids="$(docker ps -aq)" || return 1
  [ -n "$ids" ] || return 0
  infos="$(docker inspect -f '{{.Id}}|{{.Name}}|{{index .Config.Labels "seoulisland.role"}}|{{range .Mounts}}{{.Source}} {{end}}|{{.State.Running}}|{{.State.Restarting}}' $ids)" || return 1
  while IFS='|' read -r id name role mounts running restarting; do
    case "$running $restarting" in 'true true'|'true false'|'false true'|'false false') ;; *) return 1 ;; esac
    if [[ "$name" =~ ^/seoulisland-(backend|arena|racing)-(blue|green)$ ]] \
      || [[ "$role" =~ ^(main|arena|racing)$ ]] \
      || [[ " $mounts " == *" $RELEASES/backend/"*.jar" "* ]]; then
      printf '%s|%s|%s|%s|%s|%s\n' "$id" "$name" "$role" "$mounts" "$running" "$restarting"
    fi
  done <<< "$infos"
}
app_containers() { app_container_info | cut -d'|' -f1; }

stop_writers() {
  local units unit ids info id name role mounts running restarting
  units="$(role_units)" || return 1
  for unit in $units; do systemctl stop "$unit" || return 1; done
  ids="$(app_containers)" || return 1
  if [ -n "$ids" ]; then
    docker update --restart=no $ids >/dev/null || return 1
    docker stop -t 60 $ids >/dev/null || return 1
  fi
  info="$(app_container_info)" || return 1
  while IFS='|' read -r id name role mounts running restarting; do
    [ -z "$id" ] || [ "$running $restarting" = 'false false' ] || return 1
  done <<< "$info"
}

fail_closed() {
  local result=$?
  trap - EXIT INT TERM
  echo "Casino cutover failed; old binaries must remain stopped. No automatic DB restore or rollback." >&2
  stop_writers || echo "CRITICAL: could not confirm all application writers stopped; operator action required" >&2
  exit "$result"
}
arm_failure_trap() {
  trap fail_closed EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
}
if [ -f "$STATE/pending" ]; then
  arm_failure_trap
  stop_writers
fi

[ -x "$DEPLOYER" ] && [ -x "$BACKUP" ] || { echo "Installed deployment/backup commands are missing" >&2; exit 1; }
git_server fetch origin master
for migration in "${MIGRATIONS[@]}"; do
  git_server cat-file -e "$REQUESTED_SHA:$migration"
done

# A pending attempt always wins over a complete marker from an interrupted write.
if [ -f "$STATE/complete" ] && [ ! -f "$STATE/pending" ]; then
  trap - EXIT INT TERM
  exec sudo -u "$DEPLOY_USER" -- "$DEPLOYER"
fi

mkdir -p "$STATE"
chmod 700 "$STATE"
printf '%s\n' "$REQUESTED_SHA" > "$STATE/pending"

arm_failure_trap

# Keep prior artifacts outside the installed deployer's release-retention cleanup.
if [ ! -f "$STATE/prior-backend.complete" ]; then
  mkdir -p "$STATE/prior-backend"
  cp -a "$RELEASES/backend/." "$STATE/prior-backend/"
  touch "$STATE/prior-backend.complete"
fi
if [ ! -f "$STATE/prior-db.complete" ]; then
  mkdir -p "$STATE/prior-db"
  cp -a "$RELEASES/db/." "$STATE/prior-db/"
  touch "$STATE/prior-db.complete"
fi

stop_writers
app_containers > "$STATE/stopped-containers"

# The first backup remains the pre-migration snapshot across forward-only retries.
if [ ! -s "$STATE/before.dump" ]; then
  dump="$("$BACKUP")"
  [ -s "$dump" ]
  cp -p "$dump" "$STATE/before.dump.tmp"
  mv "$STATE/before.dump.tmp" "$STATE/before.dump"
fi

sudo -u "$DEPLOY_USER" -- "$DEPLOYER"

tag="$(cat "$RELEASES/CURRENT")"
sha="${tag##*-}"
[[ "$sha" =~ ^[0-9a-f]{7,40}$ ]]
commit="$(git_server rev-parse "$sha^{commit}")"
git_server merge-base --is-ancestor "$REQUESTED_SHA" "$commit"
for migration in "${MIGRATIONS[@]}"; do git_server cat-file -e "$commit:$migration"; done
[ -s "$RELEASES/backend/$tag.jar" ]

# The installed deployer starts role activation asynchronously. A successful shell
# exit alone is insufficient: wait for those units, then inspect every live JAR.
deadline=$((SECONDS + WAIT_SECONDS))
while :; do
  pending=no
  units="$(role_units)"
  for unit in $units; do
    status="$(systemctl show -p ActiveState --value "$unit")"
    case "$status" in
      failed) echo "Role activation failed: $unit" >&2; exit 1 ;;
      inactive) ;;
      *) pending=yes ;;
    esac
  done
  [ "$pending" = no ] && break
  [ "$SECONDS" -lt "$deadline" ] || { echo "Role activation is still pending" >&2; exit 1; }
  sleep 1
done

inspect_live_release() {
main=no; arena=no; racing=no
infos="$(app_container_info)"
while IFS='|' read -r id name role mounts running restarting; do
  [ -n "$id" ] || continue
  [ "$running" = true ] || continue
  if grep -qxF "$id" "$STATE/stopped-containers"; then echo "Old application writer restarted: $id" >&2; exit 1; fi
  case " $mounts " in *" $RELEASES/backend/$tag.jar "*) ;; *) echo "Unexpected live application JAR: $name" >&2; exit 1 ;; esac
  case "$name|$role" in
    /seoulisland-backend-*'|'*|*'|main') main=yes ;;
    /seoulisland-arena-*'|'*|*'|arena') arena=yes ;;
    /seoulisland-racing-*'|'*|*'|racing') racing=yes ;;
  esac
done <<< "$infos"
}
inspect_live_release

# A previous attempt may have updated CURRENT before role activation failed.
# The installed deployer then skips unchanged artifacts, so resume them explicitly.
if [ "$main" = no ]; then "$ACTIVATE_MAIN" "$tag"; fi
if [ -f "$ROLES_CONF" ]; then
  if [ "$arena" = no ]; then "$ACTIVATE_ROLE" arena "$tag"; fi
  if [ "$racing" = no ]; then "$ACTIVATE_ROLE" racing "$tag"; fi
fi
inspect_live_release
[ "$main" = yes ]
if [ -f "$ROLES_CONF" ]; then [ "$arena" = yes ] && [ "$racing" = yes ]; fi
printf '%s %s\n' "$tag" "$commit" > "$STATE/complete.tmp"
mv "$STATE/complete.tmp" "$STATE/complete"
rm "$STATE/pending"
trap - EXIT INT TERM
echo "Casino cutover complete: $tag. Prior JARs and the pre-migration DB snapshot remain in $STATE."
