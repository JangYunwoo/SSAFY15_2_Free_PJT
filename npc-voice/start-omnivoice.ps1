param(
    [Parameter(Mandatory = $true)][string]$PythonPath,
    [Parameter(Mandatory = $true)][string]$ModelPath,
    [Parameter(Mandatory = $true)][string]$HomeEnvFile,
    [string]$ReferencesPath = '',
    [switch]$ExclusiveGpu,
    [switch]$CheckOnly,
    [int]$ReadyTimeoutSeconds = 300
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$serverScript = Join-Path $PSScriptRoot 'omnivoice_server.py'
$relayScript = Join-Path $root 'npc-relay/relay.py'
$bundledReferences = Join-Path $PSScriptRoot 'reference-voices/voices.json'
if (-not $ReferencesPath -and (Test-Path -LiteralPath $bundledReferences -PathType Leaf)) { $ReferencesPath = $bundledReferences }

if (-not $ExclusiveGpu) { throw 'Confirm exclusive GPU use with -ExclusiveGpu.' }
if ($ReadyTimeoutSeconds -lt 1) { throw 'ReadyTimeoutSeconds must be positive.' }
foreach ($file in @($PythonPath, $HomeEnvFile, $serverScript, $relayScript)) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Required file missing: $file" }
}
if (-not (Test-Path -LiteralPath $ModelPath -PathType Container)) { throw 'Model directory missing.' }
if ($ReferencesPath -and -not (Test-Path -LiteralPath $ReferencesPath -PathType Leaf)) { throw 'References file missing.' }

$settings = @{}
foreach ($line in Get-Content -LiteralPath $HomeEnvFile) {
    if ($line -match '^\s*(NPC_RELAY_SERVER|WORKER_CREDENTIALS|NPC_RELAY_NAME|NPC_RELAY_BACKUP)\s*=\s*(.*?)\s*$') {
        $settings[$Matches[1]] = $Matches[2].Trim('"').Trim("'")
    }
}
foreach ($key in @('NPC_RELAY_SERVER', 'WORKER_CREDENTIALS')) {
    if ([string]::IsNullOrWhiteSpace($settings[$key])) { throw "Missing required setting: $key" }
}
foreach ($port in @(8794, 8792)) {
    $socket = New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Loopback, $port)
    try { $socket.Start() } catch { throw "Local port $port is already in use." } finally { $socket.Stop() }
}
if ($CheckOnly) { Write-Output 'Configuration and local ports are available.'; return }

$runtime = Join-Path $root 'tmp/omnivoice-runtime'
New-Item -ItemType Directory -Force -Path $runtime | Out-Null
$env:NPC_OMNI_EXCLUSIVE_GPU = '1'
$env:NPC_OMNI_MODEL = (Resolve-Path -LiteralPath $ModelPath).Path
$env:NPC_OMNI_REFERENCES = if ($ReferencesPath) { (Resolve-Path -LiteralPath $ReferencesPath).Path } else { '' }
$env:NPC_RELAY_SERVER = $settings['NPC_RELAY_SERVER']
$env:WORKER_CREDENTIALS = $settings['WORKER_CREDENTIALS']
$env:NPC_RELAY_BACKUP = if ($settings['NPC_RELAY_BACKUP']) { $settings['NPC_RELAY_BACKUP'] } else { '' }
$name = if ($settings['NPC_RELAY_NAME']) { $settings['NPC_RELAY_NAME'] } else { $env:COMPUTERNAME }
$name = ($name -replace '[^A-Za-z0-9._-]', '')
if (-not $name) { $name = 'relay' }
$env:NPC_RELAY_NAME = $name.Substring(0, [Math]::Min(30, $name.Length)) + '-OmniVoice'
$env:NPC_RELAY_TTS = 'http://127.0.0.1:8794'
$env:NPC_RELAY_VOICE = 'http://127.0.0.1:8790'
$env:NPC_RELAY_CHAT_WORKERS = '0'
$env:NPC_RELAY_EMBED_WORKERS = '0'
$env:NPC_RELAY_VOICE_WORKERS = '1'
$env:NPC_RELAY_VOICE_SLOTS = '1'
$env:NPC_RELAY_LOCK_PORT = '8792'
$env:NPC_RELAY_SLOTS = '0'
$serverOut = Join-Path $runtime 'omnivoice.stdout.log'
$serverErr = Join-Path $runtime 'omnivoice.stderr.log'
$relayOut = Join-Path $runtime 'relay.stdout.log'
$relayErr = Join-Path $runtime 'relay.stderr.log'
$server = Start-Process -FilePath $PythonPath -ArgumentList ('"' + $serverScript + '"') -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $serverOut -RedirectStandardError $serverErr -PassThru
try {
    $deadline = (Get-Date).AddSeconds($ReadyTimeoutSeconds)
    $ready = $false
    while ((Get-Date) -lt $deadline) {
        $server.Refresh()
        if ($server.HasExited) { throw 'OmniVoice process exited before readiness.' }
        try {
            $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8794/health' -TimeoutSec 2
            if ($health.backend -eq 'omnivoice' -and $health.tts -eq $true) { $ready = $true; break }
            if ($health.ttsState -eq 'failed') { throw 'OmniVoice model failed to load.' }
        } catch {
            if ($_.Exception.Message -eq 'OmniVoice model failed to load.') { throw }
        }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'OmniVoice readiness timed out.' }
    $relay = Start-Process -FilePath $PythonPath -ArgumentList ('"' + $relayScript + '"') -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $relayOut -RedirectStandardError $relayErr -PassThru
    Start-Sleep -Seconds 1
    $relay.Refresh()
    if ($relay.HasExited) { throw 'Relay process exited during startup.' }
    Write-Output "OmniVoice PID: $($server.Id); relay PID: $($relay.Id)"
    Write-Output "Logs: $serverOut; $serverErr; $relayOut; $relayErr"
} catch {
    if ($relay) { Stop-Process -Id $relay.Id -ErrorAction SilentlyContinue }
    Stop-Process -Id $server.Id -ErrorAction SilentlyContinue
    throw
}
