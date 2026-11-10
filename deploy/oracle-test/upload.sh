#!/usr/bin/env bash
# deploy 잡: 빌드 잡들이 보내 둔 이 파이프라인 폴더(app.jar · dist.tar.gz)를 켠다.
set -euo pipefail
source "$(dirname "$0")/remote.sh"

trap 'ssh "${options[@]}" "$host" "rm -rf -- $incoming" || true' EXIT
# 실패해서 deploy 까지 못 온 예전 파이프라인 폴더는 하루 지나면 지운다.
ssh "${options[@]}" "$host" "find /srv/seoulisland-test -maxdepth 1 -name '.incoming.pipeline-*' -mmin +1440 -exec rm -rf -- {} +" || true
ssh "${options[@]}" "$host" bash -s -- "$incoming" "$CI_PIPELINE_ID" < deploy/oracle-test/activate.sh
