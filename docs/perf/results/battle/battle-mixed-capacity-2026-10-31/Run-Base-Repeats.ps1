[CmdletBinding()]
param([int]$DurationSeconds = 70, [int]$WarmupSeconds = 10, [int]$CooldownSeconds = 70)

$ErrorActionPreference = 'Stop'
$root = (git rev-parse --show-toplevel).Trim()
$output = Split-Path -Parent $MyInvocation.MyCommand.Path
$raw = Join-Path $output 'raw'
$logs = Join-Path $output 'logs'
$csv = Join-Path $raw 'base-repeats.csv'
New-Item -ItemType Directory -Force -Path $raw, $logs | Out-Null
if (-not (Test-Path $csv)) {
    'shape,repeat,players,teamOne,passed,reason,stateHz,maxGapMs,roomKBps,cpuMaxPct,systemCpuAvgPct,readiness' | Set-Content -Encoding UTF8 $csv
}
$shapes = @(
    @{ Name='1v4'; Players=5; TeamOne=1 },
    @{ Name='1v6'; Players=7; TeamOne=1 },
    @{ Name='3v4'; Players=7; TeamOne=3 },
    @{ Name='3v5'; Players=8; TeamOne=3 }
)

function Add-Row($row) {
    Add-Content -Encoding UTF8 -Path $csv -Value ($row | ConvertTo-Csv -NoTypeInformation | Select-Object -Skip 1)
}

foreach ($shape in $shapes) {
    foreach ($repeat in @(2, 3)) {
        $rooms = 4
        $label = "repeat-$($shape.Name)-r$rooms-s$repeat"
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
        if ($battle.stateHzPerConnection -lt 9.5) { $reason.Add("stateHz=$($battle.stateHzPerConnection)") }
        if ($battle.maxStateGapMs -ge 200) { $reason.Add("stateGap=$($battle.maxStateGapMs)ms") }
        if ($battle.apiFailures -or $battle.sendFailures -or $battle.unexpectedCloses) { $reason.Add('transport errors') }
        if (-not $readiness) { $reason.Add('readiness failed') }
        if ($result.server.cpuMaxPct -ge 90 -or $result.server.systemCpuAvgPct -ge 90) { throw "$label CPU safety threshold" }
        $roomKBps = [math]::Round($battle.receivedKBPerConnectionPerSec * $shape.Players, 2)
        Add-Row ([pscustomobject]@{
            shape=$shape.Name;repeat=$repeat;players=$shape.Players;teamOne=$shape.TeamOne;passed=($reason.Count -eq 0);reason=($reason -join '; ')
            stateHz=$battle.stateHzPerConnection;maxGapMs=$battle.maxStateGapMs;roomKBps=$roomKBps
            cpuMaxPct=$result.server.cpuMaxPct;systemCpuAvgPct=$result.server.systemCpuAvgPct;readiness=$readiness
        })
        Write-Host "RUN $label END pass=$($reason.Count -eq 0) gap=$($battle.maxStateGapMs) roomKBps=$roomKBps $(Get-Date -Format o)"
        if (-not ($shape -eq $shapes[-1] -and $repeat -eq 3)) { Start-Sleep -Seconds $CooldownSeconds }
    }
}
