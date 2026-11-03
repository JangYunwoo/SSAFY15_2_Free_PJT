$ErrorActionPreference = 'Stop'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('omni-launcher-test-' + [guid]::NewGuid())
try {
    $voice = Join-Path $fixture 'npc-voice'
    $relay = Join-Path $fixture 'npc-relay'
    $model = Join-Path $fixture 'model'
    New-Item -ItemType Directory -Path $voice, $relay, $model | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'start-omnivoice.ps1') -Destination $voice
    foreach ($file in @('npc-voice/omnivoice_server.py', 'npc-relay/relay.py', 'python.exe')) {
        New-Item -ItemType File -Path (Join-Path $fixture $file) | Out-Null
    }
    $envFile = Join-Path $fixture 'relay.env'
    Set-Content -LiteralPath $envFile -Value @('NPC_RELAY_SERVER=https://example.invalid', 'WORKER_CREDENTIALS=test:fixture')
    $script = Join-Path $voice 'start-omnivoice.ps1'
    $parameters = @{ PythonPath = (Join-Path $fixture 'python.exe'); ModelPath = $model; HomeEnvFile = $envFile; ExclusiveGpu = $true; CheckOnly = $true }
    & $script @parameters | Out-Null
    $failed = $false
    try { & $script @parameters -ReferencesPath (Join-Path $fixture 'missing.json') } catch { $failed = $true }
    if (-not $failed) { throw 'Missing references must fail.' }
    Set-Content -LiteralPath $envFile -Value 'NPC_RELAY_SERVER=https://example.invalid'
    $failed = $false
    try { & $script @parameters } catch { $failed = $true }
    if (-not $failed) { throw 'Missing credentials must fail.' }
    Set-Content -LiteralPath $envFile -Value @('NPC_RELAY_SERVER=https://example.invalid', 'WORKER_CREDENTIALS=test:fixture')
    $socket = New-Object System.Net.Sockets.TcpListener ([Net.IPAddress]::Loopback, 8794)
    $socket.Start()
    try {
        $failed = $false
        try { & $script @parameters } catch { $failed = $true }
        if (-not $failed) { throw 'Occupied port must fail.' }
    } finally { $socket.Stop() }
    $parameters.ExclusiveGpu = $false
    $failed = $false
    try { & $script @parameters } catch { $failed = $true }
    if (-not $failed) { throw 'Missing exclusive GPU acknowledgement must fail.' }
    Write-Output 'Launcher checks passed.'
} finally {
    if (Test-Path -LiteralPath $fixture) {
        $resolvedFixture = (Resolve-Path -LiteralPath $fixture).ProviderPath
        $expectedFixture = [IO.Path]::GetFullPath($fixture)
        if ($resolvedFixture -ne $expectedFixture -or -not $resolvedFixture.StartsWith([IO.Path]::GetFullPath([IO.Path]::GetTempPath()), [StringComparison]::OrdinalIgnoreCase)) { throw 'Refusing to clean an unexpected fixture path.' }
        Remove-Item -LiteralPath $resolvedFixture -Recurse -Force
    }
}
