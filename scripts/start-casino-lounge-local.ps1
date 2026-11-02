$ErrorActionPreference='Stop'
$project=Split-Path $PSScriptRoot -Parent
$backend=Join-Path $project 'backend'
$runtime=Join-Path $backend '.runtime/casino-lounge'
New-Item -ItemType Directory -Path $runtime -Force | Out-Null
foreach($line in Get-Content -LiteralPath (Join-Path $backend '.env')) {
 if($line -match '^([A-Z_][A-Z0-9_]*)=(.*)$'){[Environment]::SetEnvironmentVariable($Matches[1],$Matches[2],'Process')}
}
$env:DB_URL='jdbc:postgresql://127.0.0.1:5432/seoulisland_roulette_e2e'
$env:DB_USERNAME='seoulisland'
$env:APP_CORS_ORIGINS='http://127.0.0.1:5182,http://localhost:5182,http://127.0.0.1:5174,http://localhost:5174,http://127.0.0.1:5173,http://localhost:5173'
$listener=Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue
if($listener){
 $proc=Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
 if($proc.CommandLine -notmatch 'roulette-e2e|casino-lounge'){throw 'Port8080 is owned by another runtime; refusing to stop it.'}
 Stop-Process -Id $listener.OwningProcess
 Start-Sleep -Seconds 2
}
$jar=Join-Path $runtime ('server-'+[DateTime]::UtcNow.ToString('yyyyMMddHHmmssfff')+'.jar')
Copy-Item -LiteralPath (Join-Path $backend 'build/libs/seoul-island-backend-1.0.0.jar') -Destination $jar
$java=Join-Path $env:USERPROFILE '.jdks/jbr-21.0.11/bin/java.exe'
$server=Start-Process -FilePath $java -ArgumentList @('-jar',('"'+$jar+'"'),'--server.port=8080','--app.worker.autostart=false') -WorkingDirectory $backend -WindowStyle Hidden -RedirectStandardOutput (Join-Path $runtime 'server.log') -RedirectStandardError (Join-Path $runtime 'server-error.log') -PassThru
Set-Content -LiteralPath (Join-Path $runtime 'server.pid') -Value $server.Id
Write-Output "Lounge test server PID $($server.Id), isolated database seoulisland_roulette_e2e"
