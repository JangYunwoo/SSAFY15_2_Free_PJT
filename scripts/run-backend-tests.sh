#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mode="${1:-related}"

case "$mode" in
  full) plan="full" ;;
  related) plan="$("$root/scripts/backend-test-plan.sh")" ;;
  *) echo "Usage: $0 [related|full]" >&2; exit 2 ;;
esac

case "$plan" in
  none)
    echo "No backend tests are affected."
    ;;
  battle)
    echo "Running affected backend suite: battle"
    (cd "$root/backend" && ./gradlew --build-cache --no-daemon --max-workers=2 test --tests 'com.ssafy.seoulisland.survival.Battle*')
    ;;
  full)
    echo "Running full backend suite."
    (cd "$root/backend" && ./gradlew --build-cache --no-daemon --max-workers=2 test)
    ;;
  *)
    echo "Unknown backend test plan: $plan" >&2
    exit 2
    ;;
esac
