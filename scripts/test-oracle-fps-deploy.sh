#!/usr/bin/env bash
set -euo pipefail
source_root="$(cd "$(dirname "$0")/.." && pwd)"
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
root="$scratch/deploy"
mkdir -p "$root" "$scratch/bin" "$scratch/fps/runtime" "$scratch/fps/deploy/oracle-test" "$scratch/front/dist"
cat > "$scratch/bin/sudo" <<'EOF'
#!/usr/bin/env bash
shift
if [[ "$1" = bash ]]; then exit 0; fi
exec "$@"
EOF
cat > "$scratch/bin/systemctl" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
cat > "$scratch/bin/sleep" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
cat > "$scratch/bin/curl" <<'EOF'
#!/usr/bin/env bash
if [[ "$*" = *actuator* && "${BACKEND_FAIL:-0}" = 1 ]]; then exit 1; fi
if [[ "$*" = *5280* && "${FPS_FAIL:-0}" = 1 ]]; then exit 1; fi
if [[ "$*" = *fps-api/health* ]]; then printf '{"ok":true}'; fi
exit 0
EOF
cat > "$scratch/fps/runtime/node" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
printf 'mock bootstrap\n' > "$scratch/fps/deploy/oracle-test/fps-bootstrap.sh"
chmod +x "$scratch/bin/"* "$scratch/fps/runtime/node"
export PATH="$scratch/bin:$PATH"
mkdir -p "$root/fps-release.previous/frontend" "$root/previous-dist"
printf previous > "$root/app.jar"
ln -s "$root/fps-release.previous" "$root/fps-current"
ln -s "$root/previous-dist" "$root/dist"
printf 'old frontend\n' > "$root/previous-dist/index.html"
printf 'new frontend\n' > "$scratch/front/dist/index.html"
sed "s|/srv/seoulisland-test|$root|g" "$source_root/deploy/oracle-test/activate.sh" > "$scratch/activate.sh"
for scenario in worker backend success; do
  incoming="$root/.incoming.pipeline-1"
  mkdir -p "$incoming"
  printf new > "$incoming/app.jar"
  tar -czf "$incoming/fps.tar.gz" -C "$scratch/fps" .
  tar -czf "$incoming/dist.tar.gz" -C "$scratch/front" dist
  if [[ "$scenario" = worker ]]; then export FPS_FAIL=1 BACKEND_FAIL=0
  elif [[ "$scenario" = backend ]]; then export FPS_FAIL=0 BACKEND_FAIL=1
  else export FPS_FAIL=0 BACKEND_FAIL=0; fi
  if bash "$scratch/activate.sh" "$incoming" 1; then
    [[ "$scenario" = success ]]
    [[ "$(cat "$root/app.jar")" = new ]]
    [[ "$(cat "$root/dist/index.html")" = 'new frontend' ]]
    [[ "$(readlink -f "$root/fps-current")" != "$root/fps-release.previous" ]]
  else
    [[ "$scenario" != success ]]
    [[ "$(cat "$root/app.jar")" = previous ]]
    [[ "$(cat "$root/dist/index.html")" = 'old frontend' ]]
    [[ "$(readlink -f "$root/fps-current")" = "$root/fps-release.previous" ]]
  fi
  rm -rf -- "$incoming"
done
printf 'Worker and backend failure restore old release; healthy activation publishes new release.\n'
