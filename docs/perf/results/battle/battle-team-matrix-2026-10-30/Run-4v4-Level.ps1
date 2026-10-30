[CmdletBinding()]
param([Parameter(Mandatory=$true)][int]$Rooms, [int]$DurationSeconds = 70, [int]$WarmupSeconds = 10)

$ErrorActionPreference = 'Stop'
if ($Rooms -lt 1 -or $Rooms -gt 16) { throw 'Rooms must be 1..16' }
$root = (git rev-parse --show-toplevel).Trim()
$output = Split-Path -Parent $MyInvocation.MyCommand.Path
$raw = Join-Path $output 'raw'
$logs = Join-Path $output 'logs'
$csv = Join-Path $raw 'boundary.csv'
if (-not (Test-Path $csv)) {
    'shape,seed,players,teamOne,rooms,passed,reason,connections,stateHz,maxGapMs,ackLag,apiFailures,sendFailures,unexpectedCloses,cpuMaxPct,systemCpuAvgPct,heapMaxMB,gcPauseCount,readiness,elapsedS' | Set-Content -Encoding UTF8 $csv
}

foreach ($seed in @(930,931,932)) {
    $label = "boundary-4v4-r$Rooms-s$seed"
    $json = Join-Path $raw "$label.json"
    $log = Join-Path $logs "$label.log"
    if (Test-Path $json) { Write-Host "SKIP $label"; continue }
    $args = @(
        'tools/perf/loadtest.mjs', '--base', 'https://k15b206.p.ssafy.io', '--scenario', 'A', '--users', '0',
        '--duration', "$DurationSeconds", '--warmup', "$WarmupSeconds", '--metrics-base', 'http://localhost:18092', '--live',
        '--label', $label, '--out', $json, '--battle-network', "$Rooms", '--battle-visibility', 'private',
        '--battle-players-per-room', '8', '--battle-game-mode', 'team', '--battle-team-one', '4',
        '--bot-prefix', 'bmxf', '--login-per-min', '50'
    )
    Write-Host "RUN $label START $(Get-Date -Format o)"
    Push-Location $root
    try { & node @args *> $log; $exitCode = $LASTEXITCODE } finally { Pop-Location }
    if ($exitCode -ne 0 -or -not (Test-Path $json)) { throw "$label failed: exit=$exitCode" }
    $result = Get-Content -Raw $json | ConvertFrom-Json
    $battle = $result.battleNetwork
    $readiness = $false
    try { $readiness = (Invoke-RestMethod -TimeoutSec 5 'http://localhost:18092/actuator/health/readiness').status -eq 'UP' } catch {}
    $reason = [System.Collections.Generic.List[string]]::new()
    if ($battle.invalidReason) { $reason.Add("invalid=$($battle.invalidReason)") }
    if ($battle.started -lt $Rooms) { $reason.Add("started=$($battle.started)/$Rooms") }
    if ($battle.connectionsOpened -lt $Rooms * 8) { $reason.Add("connections=$($battle.connectionsOpened)/$($Rooms * 8)") }
    if ($battle.stateHzPerConnection -lt 9.5) { $reason.Add("stateHz=$($battle.stateHzPerConnection)") }
    if ($battle.maxStateGapMs -ge 200) { $reason.Add("stateGap=$($battle.maxStateGapMs)ms") }
    if ($battle.apiFailures -or $battle.sendFailures -or $battle.unexpectedCloses) { $reason.Add("errors api=$($battle.apiFailures) send=$($battle.sendFailures) close=$($battle.unexpectedCloses)") }
    if (-not $readiness) { $reason.Add('readiness failed') }
    if ($result.server.cpuMaxPct -ge 90 -or $result.server.systemCpuAvgPct -ge 90) { throw "$label CPU safety threshold" }
    $row = [pscustomobject]@{
        shape='4v4';seed=$seed;players=8;teamOne=4;rooms=$Rooms;passed=($reason.Count -eq 0);reason=($reason -join '; ')
        connections=$battle.connectionsOpened;stateHz=$battle.stateHzPerConnection;maxGapMs=$battle.maxStateGapMs;ackLag=$battle.maxAckLag
        apiFailures=$battle.apiFailures;sendFailures=$battle.sendFailures;unexpectedCloses=$battle.unexpectedCloses
        cpuMaxPct=$result.server.cpuMaxPct;systemCpuAvgPct=$result.server.systemCpuAvgPct;heapMaxMB=$result.server.heapMaxMB
        gcPauseCount=$result.server.gcPauseCount;readiness=$readiness;elapsedS=$result.elapsedS
    }
    $line = $row | ConvertTo-Csv -NoTypeInformation | Select-Object -Skip 1
    Add-Content -Encoding UTF8 -Path $csv -Value $line
    Write-Host "RUN $label END pass=$($reason.Count -eq 0) reason=$($reason -join '; ') $(Get-Date -Format o)"
    Write-Host 'COOLDOWN 90s for finished-room eviction'
    Start-Sleep -Seconds 90
}
