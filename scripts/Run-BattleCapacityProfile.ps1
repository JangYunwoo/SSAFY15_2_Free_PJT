[CmdletBinding()]
param(
    [ValidateRange(0, 118)][int]$WarmupSeconds = 10,
    [ValidateRange(1, 119)][int]$MeasureSeconds = 60,
    [ValidateSet('mixed', 'open', 'spread')][string]$Layout = 'mixed',
    [string]$OutputDirectory,
    [switch]$Profile
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = Split-Path -Parent $PSScriptRoot
if (-not $OutputDirectory) {
    $date = Get-Date -Format 'yyyy-MM-dd'
    $OutputDirectory = Join-Path $repositoryRoot "docs/perf/results/battle/battle-capacity-profile-$date"
}
$OutputDirectory = [System.IO.Path]::GetFullPath($OutputDirectory)
$gradle = Join-Path $repositoryRoot 'backend/gradlew.bat'
$backend = Join-Path $repositoryRoot 'backend'
$initScript = Join-Path $repositoryRoot 'tools/perf/battle-capacity.init.gradle'

if (($WarmupSeconds + $MeasureSeconds) -ge 120) {
    throw 'WarmupSeconds + MeasureSeconds must be below 120 seconds.'
}
if ((Test-Path (Join-Path $OutputDirectory 'README.md')) -or (Test-Path (Join-Path $OutputDirectory 'raw/runs.csv'))) {
    throw "Refusing to overwrite existing results: $OutputDirectory"
}

$gradleArguments = @(
    '-p', $backend,
    '--init-script', $initScript,
    'battleCapacityRamp',
    "-PbattleWarmup=$WarmupSeconds",
    "-PbattleMeasure=$MeasureSeconds",
    "-PbattleLayout=$Layout",
    "-PbattleOutput=$OutputDirectory"
)
if ($Profile) {
    $profileDirectory = Join-Path $OutputDirectory 'profiles'
    New-Item -ItemType Directory -Force -Path $profileDirectory | Out-Null
    $recording = Join-Path $profileDirectory 'local-capacity-ramp.jfr'
    $gradleArguments += "-PbattleJfr=$recording"
}

Write-Host "Local in-process capacity run; no deployed server will be contacted."
Write-Host "Output: $OutputDirectory"
& $gradle @gradleArguments
if ($LASTEXITCODE -ne 0) { throw "Battle capacity runner exited with code $LASTEXITCODE" }
