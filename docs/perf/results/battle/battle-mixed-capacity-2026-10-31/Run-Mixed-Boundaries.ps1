[CmdletBinding()]
param(
    [int]$DurationSeconds = 70,
    [int]$WarmupSeconds = 10,
    [int]$CooldownSeconds = 70,
    [string[]]$Only = @(),
    [string]$Suffix = ''
)

$ErrorActionPreference = 'Stop'
$root = (git rev-parse --show-toplevel).Trim()
$output = Split-Path -Parent $MyInvocation.MyCommand.Path
$raw = Join-Path $output 'raw'
$logs = Join-Path $output 'logs'
$csv = Join-Path $raw 'mixed-boundaries.csv'
New-Item -ItemType Directory -Force -Path $raw, $logs | Out-Null
if (-not (Test-Path $csv)) {
    'case,mix,rooms,players,score,predicted,passed,reason,connections,stateHz,maxGapMs,receivedKBpsPerConnection,cpuMaxPct,systemCpuAvgPct,readiness' | Set-Content -Encoding UTF8 $csv
}

$cases = @(
    @{ Name='large5'; Mix='1v7=5'; Rooms=5; Players=40; Score=2029.60 },
    @{ Name='large6'; Mix='1v7=6'; Rooms=6; Players=48; Score=2435.52 },
    @{ Name='small10-large4'; Mix='1v1=10,1v7=4'; Rooms=14; Players=52; Score=2159.08 },
    @{ Name='small10-large5'; Mix='1v1=10,1v7=5'; Rooms=15; Players=60; Score=2565.00 },
    @{ Name='small5-large5'; Mix='1v1=5,1v7=5'; Rooms=10; Players=50; Score=2297.30 },
    @{ Name='small6-large5'; Mix='1v1=6,1v7=5'; Rooms=11; Players=52; Score=2350.84 },
    @{ Name='three7-large4'; Mix='1v2=7,1v7=4'; Rooms=11; Players=53; Score=2294.84 },
    @{ Name='three8-large4'; Mix='1v2=8,1v7=4'; Rooms=12; Players=56; Score=2390.72 },
    @{ Name='mid-safe'; Mix='1v3=5,1v5=3,1v7=2'; Rooms=10; Players=54; Score=2309.42 },
    @{ Name='mid-edge'; Mix='1v1=1,1v3=5,1v5=3,1v7=2'; Rooms=11; Players=56; Score=2362.96 },
    @{ Name='all-sizes-once'; Mix='1v1=1,1v2=1,1v3=1,1v4=1,1v5=1,1v6=1,1v7=1'; Rooms=7; Players=35; Score=1474.55 },
    @{ Name='all-sizes-twice'; Mix='1v1=2,1v2=2,1v3=2,1v4=2,1v5=2,1v6=2,1v7=2'; Rooms=14; Players=70; Score=2949.10 }
)
$budget = 2190.0
if ($Only.Count) { $cases = @($cases | Where-Object { $_.Name -in $Only }) }
if (-not $cases.Count) { throw 'No mixed boundary cases selected' }

function Add-Row($row) {
    Add-Content -Encoding UTF8 -Path $csv -Value ($row | ConvertTo-Csv -NoTypeInformation | Select-Object -Skip 1)
}

foreach ($case in $cases) {
    $caseName = if ($Suffix) { "$($case.Name)-$Suffix" } else { $case.Name }
    $label = "mixed-$caseName"
    $json = Join-Path $raw "$label.json"
    $log = Join-Path $logs "$label.log"
    if (Test-Path $json) { Write-Host "SKIP $label"; continue }
    $args = @(
        'tools/perf/loadtest.mjs', '--base', 'https://k15b206.p.ssafy.io', '--scenario', 'A', '--users', '0',
        '--duration', "$DurationSeconds", '--warmup', "$WarmupSeconds", '--metrics-base', 'http://localhost:18093', '--live',
        '--label', $label, '--out', $json, '--battle-network-mix', $case.Mix, '--battle-visibility', 'private',
        '--bot-prefix', 'b31z', '--login-per-min', '50'
    )
    Write-Host "RUN $label mix=$($case.Mix) score=$($case.Score) predicted=$($case.Score -le $budget) START $(Get-Date -Format o)"
    Push-Location $root
    try { & node @args *> $log; $exitCode = $LASTEXITCODE } finally { Pop-Location }
    if ($exitCode -ne 0 -or -not (Test-Path $json)) { throw "$label failed: exit=$exitCode" }
    $result = Get-Content -Raw $json | ConvertFrom-Json
    $battle = $result.battleNetwork
    $readiness = $false
    try { $readiness = (Invoke-RestMethod -TimeoutSec 5 'http://localhost:18093/actuator/health/readiness').status -eq 'UP' } catch {}
    $reason = [System.Collections.Generic.List[string]]::new()
    if ($battle.invalidReason) { $reason.Add("invalid=$($battle.invalidReason)") }
    if ($battle.started -lt $case.Rooms) { $reason.Add("started=$($battle.started)/$($case.Rooms)") }
    if ($battle.connectionsOpened -lt $case.Players) { $reason.Add("connections=$($battle.connectionsOpened)/$($case.Players)") }
    if ($battle.stateHzPerConnection -lt 9.5) { $reason.Add("stateHz=$($battle.stateHzPerConnection)") }
    if ($battle.maxStateGapMs -ge 200) { $reason.Add("stateGap=$($battle.maxStateGapMs)ms") }
    if ($battle.apiFailures -or $battle.sendFailures -or $battle.unexpectedCloses) { $reason.Add('transport errors') }
    if (-not $readiness) { $reason.Add('readiness failed') }
    if ($result.server.cpuMaxPct -ge 90 -or $result.server.systemCpuAvgPct -ge 90) { throw "$label CPU safety threshold" }
    Add-Row ([pscustomobject]@{
        case=$caseName;mix=$case.Mix;rooms=$case.Rooms;players=$case.Players;score=$case.Score;predicted=($case.Score -le $budget)
        passed=($reason.Count -eq 0);reason=($reason -join '; ');connections=$battle.connectionsOpened;stateHz=$battle.stateHzPerConnection
        maxGapMs=$battle.maxStateGapMs;receivedKBpsPerConnection=$battle.receivedKBPerConnectionPerSec
        cpuMaxPct=$result.server.cpuMaxPct;systemCpuAvgPct=$result.server.systemCpuAvgPct;readiness=$readiness
    })
    Write-Host "RUN $label END pass=$($reason.Count -eq 0) gap=$($battle.maxStateGapMs) cpu=$($result.server.cpuMaxPct) $(Get-Date -Format o)"
    if ($case -ne $cases[-1]) { Start-Sleep -Seconds $CooldownSeconds }
}
