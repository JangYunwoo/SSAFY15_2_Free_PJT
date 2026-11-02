param([ValidateRange(1024,65535)][int]$Port=8080,[switch]$Rebuild)
$ErrorActionPreference='Stop'
$backendRoot=Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $backendRoot
foreach($line in Get-Content -LiteralPath '.env') {
    if($line -match '^([A-Z_][A-Z0-9_]*)=(.*)$') { [Environment]::SetEnvironmentVariable($Matches[1],$Matches[2],'Process') }
}
$dbName='seoulisland_roulette_e2e'
$exists=& docker exec seoulisland-postgres psql -U seoulisland -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$dbName'"
if($LASTEXITCODE -ne 0) { throw 'The existing local PostgreSQL container must be running.' }
if(-not ($exists -match '1')) {
    & docker exec seoulisland-postgres createdb -U seoulisland $dbName
    if($LASTEXITCODE -ne 0) { throw 'Could not create the isolated roulette review database.' }
}
$env:DB_URL="jdbc:postgresql://localhost:5432/$dbName"
$runtime=Join-Path $backendRoot '.runtime/roulette-e2e'
New-Item -ItemType Directory -Path $runtime -Force | Out-Null
$runtimeJar=Join-Path $runtime 'server.jar'
$pidFile=Join-Path $runtime 'server.pid'
if(Test-Path -LiteralPath $pidFile) {
    $reviewProcessId=[int](Get-Content -LiteralPath $pidFile)
    $existing=Get-CimInstance Win32_Process -Filter "ProcessId=$reviewProcessId"
    if($existing) {
        if(-not $existing.CommandLine -or $existing.CommandLine.Replace('/','\').IndexOf($runtimeJar.Replace('/','\'),[StringComparison]::OrdinalIgnoreCase) -lt 0) {
            throw 'The saved PID belongs to a different process.'
        }
        Stop-Process -Id $reviewProcessId
        Wait-Process -Id $reviewProcessId -Timeout 15 -ErrorAction SilentlyContinue
    }
}
if($Rebuild) {
    & ./gradlew.bat bootJar --console=plain
    if($LASTEXITCODE -ne 0) { throw 'Backend build failed.' }
}
Copy-Item -LiteralPath 'build/libs/seoul-island-backend-1.0.0.jar' -Destination $runtimeJar -Force
$arguments=@('-jar',('"'+$runtimeJar+'"'),"--server.port=$Port",'--spring.profiles.active=local',
    '--app.worker.autostart=false','--app.npc.warmup=false',
    '--app.cors.allowed-origins=http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,http://localhost:5182,http://127.0.0.1:5182')
$java=Join-Path $env:USERPROFILE '.jdks/jbr-21.0.11/bin/java.exe'
$process=Start-Process -FilePath $java -ArgumentList $arguments -WorkingDirectory $backendRoot -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput "$runtime/server.log" -RedirectStandardError "$runtime/server-error.log"
$process.Id | Set-Content -LiteralPath $pidFile -Encoding ascii
$deadline=[DateTime]::UtcNow.AddSeconds(90)
while([DateTime]::UtcNow -lt $deadline) {
    if($process.HasExited) { throw 'Review backend exited. Inspect .runtime/roulette-e2e/server.log.' }
    try {
        $response=Invoke-WebRequest -Uri "http://localhost:$Port/api/v1/auth/csrf" -UseBasicParsing -TimeoutSec 2
        if($response.StatusCode -eq 200) {
            Write-Output "Roulette backend ready on port $Port, PID $($process.Id), isolated database $dbName."
            return
        }
    } catch { Start-Sleep -Milliseconds 500 }
}
throw 'Backend readiness timed out.'
