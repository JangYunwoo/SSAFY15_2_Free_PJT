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
  echo "Skipping an older Oracle test deployment."
  exit 0
fi

test -s "$incoming/app.jar"
tar -xzf "$incoming/dist.tar.gz" -C "$incoming"
test -s "$incoming/dist/index.html"
chmod -R a+rX "$incoming/dist"

# Record the ID before changing the running service so an older job cannot undo migrations.
printf '%s\n' "$pipeline_id" > "$incoming/pipeline"
mv -f "$incoming/pipeline" .deploy-pipeline
mv -f "$incoming/app.jar" app.jar
sudo -n systemctl restart seoulisland-test

for attempt in {1..60}; do
  if curl --fail --silent --max-time 2 http://127.0.0.1:8080/actuator/health/readiness >/dev/null; then
    release="$(mktemp -d "$root/frontend-release.XXXXXXXX")"
    chmod a+rx "$release"
    mv "$incoming/dist" "$release/dist"
    ln -s "$release/dist" "$incoming/next-dist"
    previous="$(readlink -f dist || true)"
    if [[ -d dist && ! -L dist ]]; then
      mv dist "dist.manual.$pipeline_id"
    fi
    mv -Tf "$incoming/next-dist" dist
    if [[ "$previous" =~ ^/srv/seoulisland-test/frontend-release\.[[:alnum:]]{8}/dist$ ]]; then
      rm -rf -- "${previous%/dist}"
    fi
    exit 0
  fi
  sleep 2
done

echo "Backend readiness check timed out. The previous frontend is still active." >&2
exit 1
