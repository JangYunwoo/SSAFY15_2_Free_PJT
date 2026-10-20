$ErrorActionPreference='Stop'
$backendRoot=Split-Path $PSScriptRoot -Parent
$pidPath=Join-Path $backendRoot '.runtime/server.pid'
if (!(Test-Path -LiteralPath $pidPath)) { Write-Host '관리 중인 백그라운드 서버 PID가 없습니다.'; return }
$serverPidValue=[int](Get-Content -LiteralPath $pidPath)
$serverInfo=Get-CimInstance Win32_Process -Filter "ProcessId=$serverPidValue"
if (!$serverInfo) { Write-Host '이미 종료된 서버입니다.'; return }
$runtimeJar=Join-Path $backendRoot '.runtime\server.jar'
if (!$serverInfo.CommandLine -or !$serverInfo.CommandLine.Contains($runtimeJar)) {
    throw 'PID의 실행 경로가 이 백엔드와 달라 종료하지 않았습니다.'
}
Stop-Process -Id $serverPidValue
Write-Host "백그라운드 서버를 종료했습니다. PID=$serverPidValue (DB 데이터는 유지됩니다.)"
