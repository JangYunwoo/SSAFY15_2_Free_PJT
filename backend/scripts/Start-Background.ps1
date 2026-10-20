param([ValidateRange(1024,65535)][int]$Port=8080,[switch]$Rebuild,[ValidatePattern('^[a-z][a-z0-9_]{0,62}$')][string]$DbName='seoulisland',[switch]$MarketReviewOnly)
$ErrorActionPreference='Stop'
$backendRoot=Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $backendRoot
if (!(Test-Path -LiteralPath '.env')) { throw '먼저 scripts/Start-Local.ps1로 로컬 DB 설정을 준비해 주세요.' }
foreach($line in Get-Content -LiteralPath '.env') {
    if($line -match '^([A-Z_][A-Z0-9_]*)=(.*)$') { [Environment]::SetEnvironmentVariable($Matches[1],$Matches[2],'Process') }
}
$javaHomePath=Join-Path $env:USERPROFILE '.jdks/jbr-21.0.11'
if($env:JAVA_HOME -and (Test-Path -LiteralPath "$env:JAVA_HOME/bin/java.exe")) { $javaHomePath=$env:JAVA_HOME }
$javaExecutable=Join-Path $javaHomePath 'bin/java.exe'
if (!(Test-Path -LiteralPath $javaExecutable)) { throw 'Java 21 JDK를 JAVA_HOME에 지정해 주세요.' }
$env:JAVA_HOME=$javaHomePath
if (!$env:GRADLE_USER_HOME) { $env:GRADLE_USER_HOME=Join-Path $env:USERPROFILE '.gradle' }
& docker compose -p seoulisland -f compose.yml up -d --wait
if($LASTEXITCODE -ne 0) { throw 'PostgreSQL 시작에 실패했습니다.' }
$expectedUrl="jdbc:postgresql://localhost:5432/$DbName"
if ($env:DB_URL -and $env:DB_URL -ne $expectedUrl) { throw "이 로컬 도우미의 DB_URL은 $expectedUrl 이어야 합니다. 같은 DB를 -DbName으로 지정해 주세요." }
$env:DB_URL=$expectedUrl
# 이전 MVP2와 최신 main의 Flyway 이력은 다르다. 기존 DB를 repair/clean하지 않는다.
$history=& docker exec seoulisland-postgres psql -U seoulisland -d $DbName -v ON_ERROR_STOP=1 -tAc "SELECT to_regclass('public.flyway_schema_history');"
if($LASTEXITCODE -ne 0) { throw "새 별도 DB를 먼저 생성하고 -DbName으로 지정해 주세요: $DbName" }
if (($history -join '').Trim()) {
    $baseline=& docker exec seoulisland-postgres psql -U seoulisland -d $DbName -v ON_ERROR_STOP=1 -tAc "SELECT script FROM flyway_schema_history WHERE version='1' AND success=true;"
    if($LASTEXITCODE -ne 0 -or ($baseline -join '').Trim() -ne 'V1__foundation.sql') { throw '이 DB는 최신 main과 다른 Flyway 이력입니다. 기존 DB는 보존하고 새 별도 DB를 사용하세요.' }
}
$builtJar=Join-Path $backendRoot 'build/libs/seoul-island-backend-1.0.0.jar'
if($Rebuild -or !(Test-Path -LiteralPath $builtJar)) {
    & ./gradlew.bat bootJar --console=plain
    if($LASTEXITCODE -ne 0) { throw '백엔드 JAR 빌드에 실패했습니다.' }
}
$runtime=Join-Path $backendRoot '.runtime'
New-Item -ItemType Directory -Force -Path $runtime | Out-Null
$runtimeJar=Join-Path $runtime 'server.jar'
$classDirectory=Join-Path $backendRoot 'build\classes\java\main'
# 실제 포트 소유자만 확인한다. 다른 프로젝트/프로그램이면 자동 종료하지 않는다.
$listeners=@(& netstat -ano -p tcp | ForEach-Object {
    $parts=$_.Trim() -split '\s+'
    if($parts.Count -eq 5 -and $parts[0] -eq 'TCP' -and $parts[1] -match ":$Port`$" -and $parts[3] -eq 'LISTENING') { [int]$parts[4] }
} | Select-Object -Unique)
foreach($listener in $listeners) {
    $info=Get-CimInstance Win32_Process -Filter "ProcessId=$listener"
    $command=$info.CommandLine
    $owned=$command -and ($command.IndexOf($runtimeJar,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or
        ($command.IndexOf($classDirectory,[StringComparison]::OrdinalIgnoreCase) -ge 0 -and $command.Contains('com.ssafy.seoulisland.SeoulIslandApplication')))
    if(!$owned) { throw "$Port 포트를 다른 프로그램이 사용하고 있습니다. -Port로 빈 포트를 지정해 주세요." }
    Stop-Process -Id $listener
    Wait-Process -Id $listener -Timeout 15 -ErrorAction SilentlyContinue
}
Copy-Item -LiteralPath $builtJar -Destination $runtimeJar -Force
$arguments=@('-jar',('"{0}"' -f $runtimeJar),"--server.port=$Port",'--spring.profiles.active=local')
if($MarketReviewOnly) {
    # 거래소 API/화면 검토 전용. 기본 local GPU 필수 정책과 실제 생성 경로는 바꾸지 않는다.
    $arguments+='--app.worker.autostart=false'
    Write-Host '거래소 검토 전용: AI 생성 Worker는 실행하지 않습니다.'
}
$process=Start-Process -FilePath $javaExecutable -ArgumentList $arguments -WorkingDirectory $backendRoot -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $runtime 'server.log') -RedirectStandardError (Join-Path $runtime 'server-error.log')
$process.Id | Set-Content -LiteralPath (Join-Path $runtime 'server.pid') -Encoding ascii
$deadline=[DateTime]::UtcNow.AddSeconds(90)
while([DateTime]::UtcNow -lt $deadline) {
    if($process.HasExited) { throw '백엔드가 종료되었습니다. backend/.runtime/server.log와 server-error.log를 확인해 주세요.' }
    try {
        $response=Invoke-WebRequest -Uri "http://localhost:$Port/api/v1/auth/csrf" -UseBasicParsing -TimeoutSec 2
        if($response.StatusCode -eq 200) {
            Write-Host "서버 준비 완료: http://localhost:$Port (PID=$($process.Id))"
            Write-Host "로그: $(Join-Path $runtime 'server.log')"
            return
        }
    } catch { Start-Sleep -Milliseconds 500 }
}
throw '서버 준비 대기 시간이 초과되었습니다. backend/.runtime/server.log를 확인해 주세요.'
