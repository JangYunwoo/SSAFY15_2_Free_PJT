param([switch]$SkipDatabase)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if (!(Test-Path -LiteralPath '.env')) {
    $localPassword = [guid]::NewGuid().ToString('N')
    Set-Content -LiteralPath '.env' -Value "DB_PASSWORD=$localPassword" -Encoding ascii
    Write-Host 'backend/.env에 로컬 DB 비밀번호를 생성했습니다. 이 파일은 Git에서 제외됩니다.'
}
foreach ($line in Get-Content -LiteralPath '.env') {
    if ($line -match '^([A-Z_][A-Z0-9_]*)=(.*)$') {
        [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process')
    }
}
if (!$env:JAVA_HOME) {
    $jdkCandidates = @("$env:USERPROFILE/.jdks/jbr-21.0.11", 'C:/Program Files/Java/jdk-21')
    foreach ($candidate in $jdkCandidates) {
        if (Test-Path -LiteralPath "$candidate/bin/java.exe") { $env:JAVA_HOME = $candidate; break }
    }
}
if (!$env:JAVA_HOME) { throw 'Java 21 JDK를 설치하고 JAVA_HOME을 JDK 폴더로 지정해 주세요. README.md 참고.' }
if (!$SkipDatabase) {
    docker compose -p seoulisland -f compose.yml up -d --wait
    if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop이 실행 중인지 확인해 주세요.' }
}
$env:GRADLE_USER_HOME = "$PWD/.gradle"
./gradlew.bat bootRun --console=plain
if ($LASTEXITCODE -ne 0) { throw '백엔드 실행에 실패했습니다. 위 로그를 확인해 주세요.' }
