#!/usr/bin/env bash
# Oracle test 서버 접속 공통 설정. stage.sh · upload.sh 가 source 한다.
# 빌드 결과는 GitLab artifact 로 넘기지 않는다 (SSAFY GitLab 이 dist · jar 크기를 413 으로 거절).
# 각 빌드 잡이 파이프라인 전용 폴더로 바로 보내고, deploy 잡은 그 폴더를 켜기만 한다.
set -euo pipefail

test -s "${ORACLE_TEST_SSH_KEY:?Set the SSH private key file variable}"
test -s "${ORACLE_TEST_KNOWN_HOSTS:?Set the known hosts file variable}"
[[ "${CI_PIPELINE_ID:?}" =~ ^[1-9][0-9]*$ ]]
command -v ssh >/dev/null || (apt-get update -qq && apt-get install -y -qq openssh-client >/dev/null)
normalized_key="$(mktemp "$ORACLE_TEST_SSH_KEY.XXXXXX")"
awk '{ sub(/\r$/, ""); print }' "$ORACLE_TEST_SSH_KEY" > "$normalized_key"
if ! ssh-keygen -y -P '' -f "$normalized_key" >/dev/null 2>&1; then
  rm -f -- "$normalized_key"
  echo "ORACLE_TEST_SSH_KEY must contain the complete unencrypted OpenSSH private key." >&2
  exit 1
fi
mv -f -- "$normalized_key" "$ORACLE_TEST_SSH_KEY"

host=ubuntu@161.33.196.255
options=(-i "$ORACLE_TEST_SSH_KEY" -o IdentitiesOnly=yes -o BatchMode=yes
         -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$ORACLE_TEST_KNOWN_HOSTS"
         -o ConnectTimeout=15)
incoming="/srv/seoulisland-test/.incoming.pipeline-$CI_PIPELINE_ID"
