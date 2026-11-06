#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
out="${1:?output path required}"
cd "$root"
test "$(uname -m)" = x86_64
test "$(node -p 'process.versions.node.split(".")[0]')" -ge 22
for file in frontend/server/fps-server.mjs frontend/src/game/fps/core.js frontend/src/game/minigames/battleTerrain.js frontend/node_modules/three/package.json frontend/node_modules/@dimforge/rapier3d-compat/package.json shared/battle-rules.json shared/battle-terrain.json shared/battle-player-rules.json; do test -s "$file"; done
temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT
mkdir -p "$temp/runtime"
cp "$(command -v node)" "$temp/runtime/node"
tar -czf "$out" -C "$temp" runtime -C "$root" frontend/package.json frontend/server frontend/src/game/fps frontend/src/game/minigames/battleTerrain.js frontend/node_modules/three frontend/node_modules/@dimforge/rapier3d-compat shared/battle-rules.json shared/battle-terrain.json shared/battle-player-rules.json deploy/oracle-test/fps-bootstrap.sh deploy/oracle-test/fps-worker-start.sh deploy/oracle-test/fps.service deploy/oracle-test/fps-nginx.conf deploy/oracle-test/fps-check-env.mjs
