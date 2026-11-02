[CmdletBinding()]
param(
    [int[]]$RoomLevels = @(1, 2, 3, 4, 5, 6, 8, 10, 12, 16),
    [int]$DurationSeconds = 70,
    [int]$WarmupSeconds = 10
)

$ErrorActionPreference = 'Stop'
$RepositoryRoot = (git rev-parse --show-toplevel).Trim()
$OutputDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
$RawDirectory = Join-Path $OutputDirectory 'raw'
$LogDirectory = Join-Path $OutputDirectory 'logs'
$Csv = Join-Path $RawDirectory 'production-runs.csv'
New-Item -ItemType Directory -Force -Path $RawDirectory, $LogDirectory | Out-Null
if (Test-Path $Csv) { throw "Refusing to overwrite $Csv" }

'rooms,seed,scenario,label,passed,critical,reason,accounts,connections,stateHz,maxGapMs,ackLag,receivedBytes,created,started,finished,apiFailures,sendFailures,unexpectedCloses,processCpuMaxPct,systemCpuAvgPct,heapMaxMB,gcPauseCount,readiness,elapsedS' | Set-Content -Encoding UTF8 $Csv

$Base = 'https://k15b206.p.ssafy.io'
$MetricsBase = 'http://localhost:18091'
$orders = @(
    @{ Seed = 910; Kinds = @('A', 'B') },
    @{ Seed = 911; Kinds = @('B', 'A') },
    @{ Seed = 912; Kinds = @('A', 'B') }
)

function Add-CsvRow($Row) {
    $line = $Row | ConvertTo-Csv -NoTypeInformation | Select-Object -Skip 1
    Add-Content -Encoding UTF8 -Path $Csv -Value $line
}

function Test-Readiness {
    try { return (Invoke-RestMethod -TimeoutSec 5 "$MetricsBase/actuator/health/readiness").status -eq 'UP' }
    catch { return $false }
}

$stopHigher = $false
foreach ($rooms in $RoomLevels) {
    if ($stopHigher) { break }
    $levelPassed = $true
    Write-Host "LEVEL $rooms START $(Get-Date -Format o)"
    foreach ($order in $orders) {
        $seed = $order.Seed
        foreach ($kind in $order.Kinds) {
            $label = "official-$kind-r$rooms-s$seed"
            $json = Join-Path $RawDirectory "$label.json"
            $log = Join-Path $LogDirectory "$label.log"
            $stopFile = Join-Path $OutputDirectory "$label.stop"
            if (Test-Path $json) { throw "Refusing to overwrite $json" }
            if (Test-Path $stopFile) { Remove-Item -LiteralPath $stopFile }

            $arguments = @(
                'tools/perf/loadtest.mjs', '--base', $Base,
                '--scenario', 'A', '--users', '0',
                '--duration', "$DurationSeconds", '--warmup', "$WarmupSeconds",
                '--metrics-base', $MetricsBase, '--live',
                '--label', $label, '--stop-file', $stopFile, '--out', $json
            )
            if ($kind -eq 'A') {
                $arguments += @('--battle', "$rooms", '--bot-prefix', 'bcapa', '--id-from', '0', '--bot-name', 'bcapa', '--bot-from', '1', '--login-per-min', '50')
            } else {
                $arguments += @('--battle-network', "$rooms", '--battle-visibility', 'private', '--bot-prefix', 'bcapb', '--id-from', '0', '--bot-name', 'bcapb', '--bot-from', '1', '--login-per-min', '50')
            }

            Write-Host "RUN $label START $(Get-Date -Format o)"
            Push-Location $RepositoryRoot
            try { & node @arguments *> $log; $exitCode = $LASTEXITCODE }
            finally { Pop-Location }

            $readiness = Test-Readiness
            $reason = [System.Collections.Generic.List[string]]::new()
            $critical = $false
            if ($exitCode -ne 0 -or -not (Test-Path $json)) { $reason.Add("process exit $exitCode"); $critical = $true }
            if (-not $readiness) { $reason.Add('readiness failed'); $critical = $true }
            if ($critical -and -not (Test-Path $json)) {
                Add-CsvRow ([pscustomobject]@{ rooms=$rooms;seed=$seed;scenario=$kind;label=$label;passed=$false;critical=$true;reason=($reason -join '; ');accounts='';connections='';stateHz='';maxGapMs='';ackLag='';receivedBytes='';created='';started='';finished='';apiFailures='';sendFailures='';unexpectedCloses='';processCpuMaxPct='';systemCpuAvgPct='';heapMaxMB='';gcPauseCount='';readiness=$readiness;elapsedS='' })
                throw "CRITICAL ${label}: $($reason -join '; ')"
            }

            $result = Get-Content -Raw $json | ConvertFrom-Json
            $cpu = $result.server.cpuMaxPct
            $systemCpu = $result.server.systemCpuAvgPct
            if ($null -eq $cpu -or $null -eq $systemCpu) { $reason.Add('CPU metric missing'); $critical = $true }
            if ($cpu -ge 90 -or $systemCpu -ge 90) { $reason.Add("CPU safety threshold: process=$cpu system=$systemCpu"); $critical = $true }

            if ($kind -eq 'A') {
                $battle = $result.battle
                if ($battle.failed -ne 0) { $reason.Add("battle failures $($battle.failed)") }
                if ($battle.created -lt $rooms) { $reason.Add("created $($battle.created)/$rooms") }
                if ($battle.started -lt $rooms) { $reason.Add("started $($battle.started)/$rooms") }
                if ($battle.msgs -le 0) { $reason.Add('no battle states') }
                $accounts = $rooms; $connections = $rooms; $stateHz = ''; $gap = ''; $ackLag = ''; $bytes = $battle.bytes
                $created = $battle.created; $started = $battle.started; $finished = $battle.finished
                $apiFailures = $result.api.'(전체)'.fail; $sendFailures = 0; $closes = 0
            } else {
                $battle = $result.battleNetwork
                if ($battle.invalidReason) { $reason.Add("invalid: $($battle.invalidReason)"); $critical = $true }
                if ($battle.failed -ne 0 -or $battle.apiFailures -ne 0 -or $battle.sendFailures -ne 0) { $reason.Add("failures=$($battle.failed) api=$($battle.apiFailures) send=$($battle.sendFailures)"); $critical = $true }
                if ($battle.unexpectedCloses -ne 0) { $reason.Add("unexpected closes $($battle.unexpectedCloses)"); $critical = $true }
                if ($battle.connectionsOpened -lt 8 * $rooms) { $reason.Add("connections $($battle.connectionsOpened)/$(8 * $rooms)") }
                if ($battle.started -lt $rooms) { $reason.Add("started $($battle.started)/$rooms") }
                if ($battle.stateHzPerConnection -lt 9.5) { $reason.Add("state Hz $($battle.stateHzPerConnection)") }
                if ($battle.maxStateGapMs -ge 200) { $reason.Add("state gap $($battle.maxStateGapMs)ms") }
                $accounts = $battle.accounts; $connections = $battle.connectionsOpened; $stateHz = $battle.stateHzPerConnection
                $gap = $battle.maxStateGapMs; $ackLag = $battle.maxAckLag; $bytes = $battle.bytes
                $created = $battle.created; $started = $battle.started; $finished = $battle.finished
                $apiFailures = $battle.apiFailures; $sendFailures = $battle.sendFailures; $closes = $battle.unexpectedCloses
            }

            $passed = $reason.Count -eq 0
            if (-not $passed) { $levelPassed = $false }
            Add-CsvRow ([pscustomobject]@{
                rooms=$rooms;seed=$seed;scenario=$kind;label=$label;passed=$passed;critical=$critical;reason=($reason -join '; ')
                accounts=$accounts;connections=$connections;stateHz=$stateHz;maxGapMs=$gap;ackLag=$ackLag;receivedBytes=$bytes
                created=$created;started=$started;finished=$finished;apiFailures=$apiFailures;sendFailures=$sendFailures;unexpectedCloses=$closes
                processCpuMaxPct=$cpu;systemCpuAvgPct=$systemCpu;heapMaxMB=$result.server.heapMaxMB;gcPauseCount=$result.server.gcPauseCount
                readiness=$readiness;elapsedS=$result.elapsedS
            })
            Write-Host "RUN $label END passed=$passed critical=$critical reason=$($reason -join '; ') $(Get-Date -Format o)"
            if ($critical) { throw "CRITICAL ${label}: $($reason -join '; ')" }
        }
    }
    if (-not $levelPassed) {
        $stopHigher = $true
        Write-Host "LEVEL $rooms FAILED; higher levels blocked"
    } else {
        Write-Host "LEVEL $rooms PASSED observable gates"
    }
}

Write-Host "RAMP COMPLETE $(Get-Date -Format o) CSV=$Csv"
