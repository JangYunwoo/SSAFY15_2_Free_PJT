#!/usr/bin/env bash
set -euo pipefail
source_dir="${1:?release directory required}/deploy/oracle-test"
env=/etc/seoulisland-test-fps.env
site=/etc/nginx/sites-available/seoulisland-test
snippet=/etc/nginx/snippets/seoulisland-fps-test.conf
unit=/etc/systemd/system/seoulisland-fps-test.service
dropin=/etc/systemd/system/seoulisland-test.service.d/20-fps-env.conf
[[ "$source_dir" =~ ^/srv/seoulisland-test/fps-release\.[[:alnum:]]{8}/deploy/oracle-test$ ]]
test -s "$source_dir/fps.service"
test -s "$site"
if [[ ! -e "$env" ]]; then
  tmp="$(mktemp /etc/seoulisland-test-fps.env.XXXXXXXX)"
  umask 077
  printf 'FPS_BRIDGE_SECRET=%s\nFPS_ALLOWED_ORIGINS=https://161.33.196.255\nFPS_INTERNAL_URL=http://127.0.0.1:5281\n' "$(openssl rand -hex 32)" > "$tmp"
  chown root:root "$tmp"
  chmod 600 "$tmp"
  mv -n "$tmp" "$env"
  rm -f -- "$tmp"
fi
chown root:root "$env"
chmod 600 "$env"
install -D -m 644 "$source_dir/fps.service" "$unit"
backup_site="$(mktemp)"
backup_snippet="$(mktemp)"
cp -p "$site" "$backup_site"
had_snippet=false
if [[ -f "$snippet" ]]; then cp -p "$snippet" "$backup_snippet"; had_snippet=true; fi
restore_nginx() {
  cp -p "$backup_site" "$site"
  if "$had_snippet"; then cp -p "$backup_snippet" "$snippet"; else rm -f -- "$snippet"; fi
  rm -f -- "$backup_site" "$backup_snippet"
}
trap restore_nginx ERR
install -D -m 644 "$source_dir/fps-nginx.conf" "$snippet"
install -d -m 755 "$(dirname "$dropin")"
printf '[Service]\nEnvironmentFile=%s\n' "$env" > "$dropin"
if ! grep -Fqx '    include /etc/nginx/snippets/seoulisland-fps-test.conf;' "$site"; then
  test "$(grep -c '^[[:space:]]*location /ws/ {' "$site")" = 1
  sed -i '/^[[:space:]]*location \/ws\/ {/i\    include /etc/nginx/snippets/seoulisland-fps-test.conf;' "$site"
fi
nginx -t
systemctl daemon-reload
systemctl enable seoulisland-fps-test.service
systemctl reload nginx
trap - ERR
rm -f -- "$backup_site" "$backup_snippet"
