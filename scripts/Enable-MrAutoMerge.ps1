param(
    [Parameter(Position = 0)]
    [string]$MergeRequest
)

$ErrorActionPreference = "Stop"
# glab prints UTF-8; without this, Windows PowerShell decodes Korean MR text with the ANSI code page and ConvertFrom-Json fails.
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$mrArgs = @("mr", "view")
if ($MergeRequest) {
    $mrArgs += $MergeRequest
}
$mrArgs += @("--output", "json")
$mr = (& glab @mrArgs | ConvertFrom-Json)
$project = (& glab repo view --output json | ConvertFrom-Json)
$pipelineStatus = $mr.head_pipeline.status

if ($pipelineStatus -notin @("pending", "running", "success")) {
    throw "Refusing auto-merge: MR !$($mr.iid) pipeline status is '$pipelineStatus'."
}

& glab api -X PUT "projects/$($project.id)/merge_requests/$($mr.iid)/merge" `
    -f "merge_when_pipeline_succeeds=true" `
    -f "sha=$($mr.sha)" | Out-Null

Write-Output "MR !$($mr.iid) will merge after pipeline success."
