[CmdletBinding()]
param(
    [int]$DurationSeconds = 70,
    [int]$WarmupSeconds = 10
)

$ErrorActionPreference = 'Stop'
$root = (git rev-parse --show-toplevel).Trim()
$output = Split-Path -Parent $MyInvocation.MyCommand.Path
$raw = Join-Path $output 'raw'
$logs = Join-Path $output 'logs'
$csv = Join-Path $raw 'screen.csv'
New-Item -ItemType Directory -Force -Path $raw, $logs | Out-Null
if (-not (Test-Path $csv)) {
    'shape,players,teamOne,rooms,passed,reason,connections,stateHz,maxGapMs,ackLag,apiFailures,sendFailures,unexpectedCloses,cpuMaxPct,systemCpuAvgPct,heapMaxMB,gcPauseCount,readiness,elapsedS' | Set-Content -Encoding UTF8 $csv
}

$base = 'https://k15b206.p.ssafy.io'
$metricsBase = 'http://localhost:18092'
$shapes = @(
    @{ Name='1v1'; Players=2; TeamOne=1; Levels=@(1,2,4,8,12,16); Prefix='bmx11' },
    @{ Name='2v2'; Players=4; TeamOne=2; Levels=@(1,2,4,6,8,12,16); Prefix='bmx22' },
    @{ Name='1v3'; Players=4; TeamOne=1; Levels=@(1,2,4,6,8,12,16); Prefix='bmx13' },
    @{ Name='4v4'; Players=8; TeamOne=4; Levels=@(1,2,3,4,6,8); Prefix='bmx44' }
)

function Add-Row($row) {
    $line = $row | ConvertTo-Csv -NoTypeInformation | Select-Object -Skip 1
    Add-Content -Encoding UTF8 -Path $csv -Value $line
}

foreach ($shape in $shapes) {
    foreach ($rooms in $shape.Levels) {
        $label = "screen-$($shape.Name)-r$rooms"
        $json = Join-Path $raw "$label.json"
        $log = Join-Path $logs "$label.log"
        if (Test-Path $json) { Write-Host "SKIP $label"; continue }
        $args = @(
            'tools/perf/loadtest.mjs', '--base', $base,
            '--scenario', 'A', '--users', '0',
            '--duration', "$DurationSeconds", '--warmup', "$WarmupSeconds",
            '--metrics-base', $metricsBase, '--live',
            '--label', $label, '--out', $json,
            '--battle-network', "$rooms", '--battle-visibility', 'private',
            '--battle-players-per-room', "$($shape.Players)", '--battle-game-mode', 'team',
            '--battle-team-one', "$($shape.TeamOne)",
            '--bot-prefix', "$($shape.Prefix)", '--login-per-min', '50'
        )
        Write-Host "RUN $label START $(Get-Date -Format o)"
        Push-Location $root
        try { & node @args *> $log; $exitCode = $LASTEXITCODE }
        finally { Pop-Location }
        if ($exitCode -ne 0 -or -not (Test-Path $json)) { throw "$label failed: exit=$exitCode" }

        $result = Get-Content -Raw $json | ConvertFrom-Json
        $battle = $result.battleNetwork
        $readiness = $false
        try { $readiness = (Invoke-RestMethod -TimeoutSec 5 "$metricsBase/actuator/health/readiness").status -eq 'UP' } catch {}
        $reason = [System.Collections.Generic.List[string]]::new()
        if ($battle.invalidReason) { $reason.Add("invalid=$($battle.invalidReason)") }
        if ($battle.started -lt $rooms) { $reason.Add("started=$($battle.started)/$rooms") }
        if ($battle.connectionsOpened -lt $rooms * $shape.Players) { $reason.Add("connections=$($battle.connectionsOpened)/$($rooms * $shape.Players)") }
        if ($battle.stateHzPerConnection -lt 9.5) { $reason.Add("stateHz=$($battle.stateHzPerConnection)") }
        if ($battle.maxStateGapMs -ge 200) { $reason.Add("stateGap=$($battle.maxStateGapMs)ms") }
        if ($battle.apiFailures -or $battle.sendFailures -or $battle.unexpectedCloses) { $reason.Add("errors api=$($battle.apiFailures) send=$($battle.sendFailures) close=$($battle.unexpectedCloses)") }
        if (-not $readiness) { $reason.Add('readiness failed') }
        if ($result.server.cpuMaxPct -ge 90 -or $result.server.systemCpuAvgPct -ge 90) { throw "$label CPU safety threshold" }
        Add-Row ([pscustomobject]@{
            shape=$shape.Name;players=$shape.Players;teamOne=$shape.TeamOne;rooms=$rooms;passed=($reason.Count -eq 0);reason=($reason -join '; ')
            connections=$battle.connectionsOpened;stateHz=$battle.stateHzPerConnection;maxGapMs=$battle.maxStateGapMs;ackLag=$battle.maxAckLag
            apiFailures=$battle.apiFailures;sendFailures=$battle.sendFailures;unexpectedCloses=$battle.unexpectedCloses
            cpuMaxPct=$result.server.cpuMaxPct;systemCpuAvgPct=$result.server.systemCpuAvgPct;heapMaxMB=$result.server.heapMaxMB
            gcPauseCount=$result.server.gcPauseCount;readiness=$readiness;elapsedS=$result.elapsedS
        })
        Write-Host "RUN $label END pass=$($reason.Count -eq 0) reason=$($reason -join '; ') $(Get-Date -Format o)"
    }
}

Write-Host "SCREEN COMPLETE $csv"
