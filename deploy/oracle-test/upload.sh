#!/usr/bin/env bash
set -euo pipefail

host=ubuntu@161.33.196.255
options=(-i "$ORACLE_TEST_SSH_KEY" -o IdentitiesOnly=yes -o BatchMode=yes
         -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$ORACLE_TEST_KNOWN_HOSTS"
         -o ConnectTimeout=15)
incoming="$(ssh "${options[@]}" "$host" 'mktemp -d /srv/seoulisland-test/.incoming.XXXXXXXX')"
[[ "$incoming" =~ ^/srv/seoulisland-test/\.incoming\.[[:alnum:]]{8}$ ]]
trap 'ssh "${options[@]}" "$host" "rm -rf -- $incoming" || true' EXIT
scp "${options[@]}" oracle-test/{app.jar,dist.tar.gz} "$host:$incoming/"
ssh "${options[@]}" "$host" bash -s -- "$incoming" "$CI_PIPELINE_ID" < deploy/oracle-test/activate.sh
