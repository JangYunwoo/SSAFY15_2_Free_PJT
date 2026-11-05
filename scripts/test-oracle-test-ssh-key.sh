#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
export ORACLE_TEST_SSH_KEY="$scratch/ci-key"
export ORACLE_TEST_KNOWN_HOSTS="$scratch/known-hosts"
export CI_PIPELINE_ID=123
printf 'unused in this test\n' > "$ORACLE_TEST_KNOWN_HOSTS"

ssh-keygen -q -t ed25519 -N '' -f "$scratch/original"
awk 'NR > 1 { printf "%s\r\n", previous } { previous = $0 } END { printf "%s", previous }' \
  "$scratch/original" > "$ORACLE_TEST_SSH_KEY"
(
  source "$root/deploy/oracle-test/remote.sh"
  cmp "$ORACLE_TEST_SSH_KEY" "$scratch/original"
)

printf 'invalid key' > "$ORACLE_TEST_SSH_KEY"
if (source "$root/deploy/oracle-test/remote.sh") 2>"$scratch/error"; then
  echo "Malformed Oracle SSH key was accepted" >&2
  exit 1
fi
grep -Fq 'must contain the complete unencrypted OpenSSH private key' "$scratch/error"
echo "Oracle CI SSH key checks passed"
