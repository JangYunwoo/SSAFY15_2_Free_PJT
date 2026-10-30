#!/usr/bin/env bash
set -euo pipefail

mr_ref="${1:-}"
if [[ -n "$mr_ref" ]]; then
  mr_json="$(glab mr view "$mr_ref" --output json)"
else
  mr_json="$(glab mr view --output json)"
fi

readarray -t mr_fields < <(printf '%s' "$mr_json" | node -e '
let input = "";
process.stdin.on("data", chunk => input += chunk);
process.stdin.on("end", () => {
  const mr = JSON.parse(input);
  console.log(mr.iid);
  console.log(mr.sha);
  console.log(mr.head_pipeline?.status ?? "none");
});
')

project_json="$(glab repo view --output json)"
project_id="$(printf '%s' "$project_json" | node -e '
let input = "";
process.stdin.on("data", chunk => input += chunk);
process.stdin.on("end", () => console.log(JSON.parse(input).id));
')"

mr_iid="${mr_fields[0]}"
mr_sha="${mr_fields[1]}"
pipeline_status="${mr_fields[2]}"

case "$pipeline_status" in
  pending|running|success) ;;
  *)
    echo "Refusing auto-merge: MR !$mr_iid pipeline status is '$pipeline_status'." >&2
    exit 1
    ;;
esac

glab api -X PUT "projects/$project_id/merge_requests/$mr_iid/merge" \
  -f merge_when_pipeline_succeeds=true \
  -f sha="$mr_sha" >/dev/null

echo "MR !$mr_iid will merge after pipeline success."
