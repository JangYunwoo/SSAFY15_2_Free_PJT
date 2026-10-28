#!/usr/bin/env bash
# Run on the existing EC2 shell runner. Bind only loopback; chat uses rules while warming up.
set -euo pipefail
# EC2's shell runner runs as ubuntu; use its existing non-interactive sudo access
# when the Docker socket is not accessible directly. Do not change groups or permissions.
if ! docker info >/dev/null 2>&1; then
  if sudo -n docker info >/dev/null 2>&1; then
    docker() { command sudo -n docker "$@"; }
  else
    echo 'Docker is inaccessible to this runner, including existing non-interactive sudo' >&2
    exit 1
  fi
fi
cd "$(dirname "$0")"
diagnose_backend() {
  [ -n "${CI_JOB_ID:-}" ] || return 0
  docker ps --format '{{.Names}} {{.Ports}}'
  for backend in seoulisland-backend-blue seoulisland-backend-green; do
    docker inspect --format 'backend={{.Name}} networks={{range $name, $net := .NetworkSettings.Networks}}{{$name}} {{end}}' "$backend" 2>/dev/null || continue
    docker logs --since 20m "$backend" 2>&1 | grep -E 'Laya unavailable|Laya HTTP endpoint' | tail -8 || true
  done
  docker inspect --format 'model status={{.State.Status}} restarts={{.RestartCount}} oom={{.State.OOMKilled}} network={{.HostConfig.NetworkMode}}' seoulisland-laya-prod || true
  docker logs --tail 50 seoulisland-laya-prod 2>&1 | grep -E 'GET /health|POST /v1/systemone|Serving trained' | tail -12 || true
  sudo -n journalctl -u seoulisland-backend-blue -u seoulisland-backend-green --since '15 minutes ago' --no-pager 2>/dev/null | grep -E 'Laya unavailable|Laya HTTP endpoint' | tail -8 || true
}
name=seoulisland-laya-prod
candidate=seoulisland-laya-candidate
image="seoulisland-laya:${CI_COMMIT_SHA:-local}"
cache=seoulisland-laya-cache
fingerprint=$(cat Dockerfile serve.py adapter/manifest.json adapter/rl_agent_config.json | sha256sum | cut -d " " -f 1)

# A leftover candidate is disposable; it has no data except the shared model cache.
if docker container inspect "$candidate" >/dev/null 2>&1; then docker rm -f "$candidate" >/dev/null; fi
connect_backend_network() {
  # Production blue/green backends run on this existing Compose network.
  # Keep the host listener on loopback, and expose the service only to the app network.
  docker network inspect backend_default >/dev/null
  attached=$(docker inspect --format '{{if index .NetworkSettings.Networks "backend_default"}}connected{{end}}' "$name")
  if [ "$attached" != connected ]; then
    docker network connect --alias laya backend_default "$name"
  fi
}
healthy() {
  docker exec "$1" python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8791/health', timeout=4)" >/dev/null 2>&1
}
# Every main pipeline checks this, so an obsolete/cancelled pipeline cannot skip the first model rollout.
current=$(docker inspect --format '{{index .Config.Labels "seoulisland.laya-build"}}' "$name" 2>/dev/null || true)
if [ "$current" = "$fingerprint" ] && healthy "$name"; then
  connect_backend_network
  echo 'Current trained chat model is already healthy'
  diagnose_backend || true
  exit 0
fi
docker build --tag "$image" .
wait_model() {
  for _ in $(seq 1 120); do
    if healthy "$1"; then return 0; fi
    if [ "$(docker inspect --format '{{.State.Running}}' "$1")" != true ]; then break; fi
    sleep 5
  done
  docker logs --tail 30 "$1"
  return 1
}
start_model() {
  docker run -d --name "$1" --label "seoulisland.laya-build=$fingerprint" --restart unless-stopped --cpus=2 --memory=3g \
    -e LAYA_THREADS=2 -e OMP_NUM_THREADS=2 -v "$cache:/root/.cache/huggingface" "${@:2}" "$image" >/dev/null
}
cleanup() { docker rm -f "$candidate" >/dev/null 2>&1 || true; }
trap cleanup EXIT
start_model "$candidate"
wait_model "$candidate"
# Verify that the custom checkpoint, rather than the base alias, can answer real requests.
docker exec -i "$candidate" python - <<'PY'
import json, urllib.request
from pathlib import Path
questions=json.loads(Path('/app/adapter/questions.json').read_text())
for text, abusive in [('안녕하세요! 같이 게임해요',False),('슈발',True)]:
    payload=json.dumps({'model':'seoulisland-chat','state':{'message':text},'questions':questions}).encode()
    req=urllib.request.Request('http://127.0.0.1:8791/v1/systemone',data=payload,headers={'Content-Type':'application/json'})
    answer=json.load(urllib.request.urlopen(req,timeout=20))['answers']['abuse']
    assert not answer.get('abstained') and (answer['noul']>=0.9)==abusive, (text,answer)
print('Trained chat checkpoint smoke passed')
PY
# Keep the previous container for rollback. Never replace an unrelated listener on port 8791.
had_previous=false
if docker container inspect "$name" >/dev/null 2>&1; then
  docker stop "$name" >/dev/null
  had_previous=true
  if docker container inspect "$name-previous" >/dev/null 2>&1; then docker rm "$name-previous" >/dev/null; fi
  docker rename "$name" "$name-previous"
fi
if ! start_model "$name" -p 127.0.0.1:8791:8791 || ! wait_model "$name" || ! connect_backend_network; then
  docker rm -f "$name" >/dev/null 2>&1 || true
  if [ "$had_previous" = true ]; then docker rename "$name-previous" "$name"; docker start "$name" >/dev/null; fi
  exit 1
fi
echo 'Trained Laya chat model is healthy on 127.0.0.1:8791'
diagnose_backend || true
