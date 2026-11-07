#!/usr/bin/env bash
set -euo pipefail

root=/srv/seoulisland-test
incoming="$1"
pipeline_id="$2"
[[ "$incoming" =~ ^/srv/seoulisland-test/\.incoming\.pipeline-[1-9][0-9]*$ ]]
[[ "$pipeline_id" =~ ^[1-9][0-9]*$ ]]
cd "$root"
exec 9>.deploy.lock
flock 9
if [[ -f .deploy-pipeline ]] && (( pipeline_id < $(<.deploy-pipeline) )); then
  echo 'Skipping an older Oracle test deployment.'
  exit 0
fi

test -s "$incoming/app.jar"
test -s "$incoming/dist.tar.gz"
test -s "$incoming/fps.tar.gz"
test -s app.jar
tar -xzf "$incoming/dist.tar.gz" -C "$incoming"
test -s "$incoming/dist/index.html"
fps_release="$(mktemp -d "$root/fps-release.XXXXXXXX")"
tar -xzf "$incoming/fps.tar.gz" -C "$fps_release"
test -x "$fps_release/runtime/node"
(cd "$fps_release" && runtime/node --input-type=module -e "await import('./frontend/server/fps-server.mjs')")
chmod -R a+rX "$incoming/dist" "$fps_release"
sudo -n bash "$fps_release/deploy/oracle-test/fps-bootstrap.sh" "$fps_release"

previous_fps="$(readlink -f fps-current 2>/dev/null || true)"
cp -p app.jar "$incoming/previous-app.jar"
printf '%s\n' "$pipeline_id" > "$incoming/pipeline"
mv -f "$incoming/pipeline" .deploy-pipeline
worker_switched=false
app_switched=false
rollback() {
  code=$?
  trap - ERR
  if "$app_switched"; then mv -f "$incoming/previous-app.jar" app.jar; sudo -n systemctl restart seoulisland-test || true; fi
  if "$worker_switched"; then
    if [[ -n "$previous_fps" && -d "$previous_fps" ]]; then
      ln -s "$previous_fps" "$incoming/previous-fps"
      mv -Tf "$incoming/previous-fps" fps-current
      sudo -n systemctl restart seoulisland-fps-test || true
    else
      sudo -n systemctl disable --now seoulisland-fps-test || true
      rm -f -- fps-current
    fi
  fi
  echo 'Activation failed; previous frontend, backend, and FPS service were restored when available.' >&2
  exit "$code"
}
trap rollback ERR
ln -s "$fps_release" "$incoming/next-fps"
mv -Tf "$incoming/next-fps" fps-current
worker_switched=true
sudo -n systemctl restart seoulisland-fps-test
for attempt in {1..30}; do
  if curl --noproxy '*' --fail --silent --max-time 2 http://127.0.0.1:5280/fps-api/health | grep -Fq '"ok":true'; then break; fi
  if (( attempt == 30 )); then echo 'FPS worker readiness failed.' >&2; false; fi
  sleep 1
done
sudo -n systemctl is-active --quiet seoulisland-fps-test
curl --noproxy '*' --fail --silent --max-time 4 --resolve 161.33.196.255:443:127.0.0.1 https://161.33.196.255/fps-api/health | grep -Fq '"ok":true'
mv -f "$incoming/app.jar" app.jar
app_switched=true
sudo -n systemctl restart seoulisland-test
for attempt in {1..60}; do
  if curl --fail --silent --max-time 2 http://127.0.0.1:8080/actuator/health/readiness >/dev/null; then
    release="$(mktemp -d "$root/frontend-release.XXXXXXXX")"
    chmod a+rx "$release"
    mv "$incoming/dist" "$release/dist"
    ln -s "$release/dist" "$incoming/next-dist"
    previous="$(readlink -f dist || true)"
    if [[ -d dist && ! -L dist ]]; then mv dist "dist.manual.$pipeline_id"; fi
    mv -Tf "$incoming/next-dist" dist
    trap - ERR
    if [[ "$previous" =~ ^/srv/seoulisland-test/frontend-release\.[[:alnum:]]{8}/dist$ ]]; then rm -rf -- "${previous%/dist}"; fi
    exit 0
  fi
  sleep 2
done
echo 'Backend readiness check timed out.' >&2
false
