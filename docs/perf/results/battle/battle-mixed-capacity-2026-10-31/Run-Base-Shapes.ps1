[CmdletBinding()]
param([int]$DurationSeconds = 70, [int]$WarmupSeconds = 10, [int]$CooldownSeconds = 70)

$ErrorActionPreference = 'Stop'
$root = (git rev-parse --show-toplevel).Trim()
$output = Split-Path -Parent $MyInvocation.MyCommand.Path
$raw = Join-Path $output 'raw'
$logs = Join-Path $output 'logs'
$csv = Join-Path $raw 'base-shapes.csv'
New-Item -ItemType Directory -Force -Path $raw, $logs | Out-Null
if (-not (Test-Path $csv)) {
    'shape,players,teamOne,rooms,passed,reason,connections,stateHz,maxGapMs,receivedKBpsPerConnection,roomKBps,cpuMaxPct,systemCpuAvgPct,heapMaxMB,gcPauseCount,readiness,elapsedS' | Set-Content -Encoding UTF8 $csv
}

$shapes = @(
    @{ Name='1v1'; Players=2; TeamOne=1 },
    @{ Name='1v2'; Players=3; TeamOne=1 },
    @{ Name='1v3'; Players=4; TeamOne=1 }, @{ Name='2v2'; Players=4; TeamOne=2 },
    @{ Name='1v4'; Players=5; TeamOne=1 }, @{ Name='2v3'; Players=5; TeamOne=2 },
    @{ Name='1v5'; Players=6; TeamOne=1 }, @{ Name='2v4'; Players=6; TeamOne=2 }, @{ Name='3v3'; Players=6; TeamOne=3 },
    @{ Name='1v6'; Players=7; TeamOne=1 }, @{ Name='2v5'; Players=7; TeamOne=2 }, @{ Name='3v4'; Players=7; TeamOne=3 },
    @{ Name='1v7'; Players=8; TeamOne=1 }, @{ Name='2v6'; Players=8; TeamOne=2 }, @{ Name='3v5'; Players=8; TeamOne=3 }, @{ Name='4v4'; Players=8; TeamOne=4 }
)

function Add-Row($row) {
    $line = $row | ConvertTo-Csv -NoTypeInformation | Select-Object -Skip 1
    Add-Content -Encoding UTF8 -Path $csv -Value $line
}

foreach ($shape in $shapes) {
    $rooms = 4
    $label = "base-$($shape.Name)-r$rooms"
    $json = Join-Path $raw "$label.json"
    $log = Join-Path $logs "$label.log"
    if (Test-Path $json) { Write-Host "SKIP $label"; continue }
    $args = @(
        'tools/perf/loadtest.mjs', '--base', 'https://k15b206.p.ssafy.io', '--scenario', 'A', '--users', '0',
        '--duration', "$DurationSeconds", '--warmup', "$WarmupSeconds", '--metrics-base', 'http://localhost:18093', '--live',
        '--label', $label, '--out', $json, '--battle-network', "$rooms", '--battle-visibility', 'private',
        '--battle-players-per-room', "$($shape.Players)", '--battle-game-mode', 'team', '--battle-team-one', "$($shape.TeamOne)",
        '--bot-prefix', 'b31z', '--login-per-min', '50'
    )
    Write-Host "RUN $label START $(Get-Date -Format o)"
    Push-Location $root
    try { & node @args *> $log; $exitCode = $LASTEXITCODE } finally { Pop-Location }
    if ($exitCode -ne 0 -or -not (Test-Path $json)) { throw "$label failed: exit=$exitCode" }
    $result = Get-Content -Raw $json | ConvertFrom-Json
    $battle = $result.battleNetwork
    $readiness = $false
    try { $readiness = (Invoke-RestMethod -TimeoutSec 5 'http://localhost:18093/actuator/health/readiness').status -eq 'UP' } catch {}
    $reason = [System.Collections.Generic.List[string]]::new()
    if ($battle.invalidReason) { $reason.Add("invalid=$($battle.invalidReason)") }
    if ($battle.started -lt $rooms) { $reason.Add("started=$($battle.started)/$rooms") }
    if ($battle.connectionsOpened -lt $rooms * $shape.Players) { $reason.Add("connections=$($battle.connectionsOpened)/$($rooms * $shape.Players)") }
    if ($battle.stateHzPerConnection -lt 9.5) { $reason.Add("stateHz=$($battle.stateHzPerConnection)") }
    if ($battle.maxStateGapMs -ge 200) { $reason.Add("stateGap=$($battle.maxStateGapMs)ms") }
    if ($battle.apiFailures -or $battle.sendFailures -or $battle.unexpectedCloses) { $reason.Add("errors api=$($battle.apiFailures) send=$($battle.sendFailures) close=$($battle.unexpectedCloses)") }
    if (-not $readiness) { $reason.Add('readiness failed') }
    if ($result.server.cpuMaxPct -ge 90 -or $result.server.systemCpuAvgPct -ge 90) { throw "$label CPU safety threshold" }
    $roomKBps = [math]::Round($battle.receivedKBPerConnectionPerSec * $shape.Players, 2)
    Add-Row ([pscustomobject]@{
        shape=$shape.Name;players=$shape.Players;teamOne=$shape.TeamOne;rooms=$rooms;passed=($reason.Count -eq 0);reason=($reason -join '; ')
        connections=$battle.connectionsOpened;stateHz=$battle.stateHzPerConnection;maxGapMs=$battle.maxStateGapMs
        receivedKBpsPerConnection=$battle.receivedKBPerConnectionPerSec;roomKBps=$roomKBps
        cpuMaxPct=$result.server.cpuMaxPct;systemCpuAvgPct=$result.server.systemCpuAvgPct;heapMaxMB=$result.server.heapMaxMB
        gcPauseCount=$result.server.gcPauseCount;readiness=$readiness;elapsedS=$result.elapsedS
    })
    Write-Host "RUN $label END pass=$($reason.Count -eq 0) gap=$($battle.maxStateGapMs) roomKBps=$roomKBps $(Get-Date -Format o)"
    if ($shape -ne $shapes[-1]) {
        Write-Host "COOLDOWN ${CooldownSeconds}s"
        Start-Sleep -Seconds $CooldownSeconds
    }
}
