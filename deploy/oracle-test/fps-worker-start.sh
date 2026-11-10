#!/usr/bin/env bash
set -euo pipefail
release="$(readlink -f /srv/seoulisland-test/fps-current)"
exec "$release/runtime/node" "$release/frontend/server/fps-server.mjs"