# 처음부터 직접 확인하는 MVP2 검토 순서

목표는 회원가입 → 로그인 → 과일 10개 → 전달 → 100코인 → 중복 지급 방지 → 재접속 후 유지입니다.
이 문서는 **PowerShell에서 실제 백엔드 API**를 확인하는 절차입니다. 화면에서 검토하려면 [프론트·백엔드 연결 가이드](FRONTEND_REVIEW.md)를 먼저 읽으세요.
아래 코드는 순서대로 복사해서 실행하세요. API 요청은 실제 로컬 DB에 테스트 계정과 기록을 만듭니다.

## 1. 코드와 준비물 확인

Docker Desktop을 실행하고 Linux 컨테이너 엔진이 준비될 때까지 기다립니다.
PowerShell **터미널 A**에서 실행합니다.

```powershell
cd C:\Users\SSAFY\Desktop\S15P31B206
git branch --show-current
```

기존 백엔드는 `main`에 병합됐습니다. 이번 프론트 연결은 `feat/S15P31B206-52-frontend-backend-integration`에서 검토합니다. 브랜치를 바꾸기 전에는 본인 수정 사항을 보존하세요.

```powershell
cd C:\Users\SSAFY\Desktop\S15P31B206\backend
$env:JAVA_HOME = "$env:USERPROFILE\.jdks\jbr-21.0.11"
& "$env:JAVA_HOME\bin\java.exe" -version
docker version
```

Java `21`과 Docker의 Client·Server 정보가 나오면 준비됐습니다. 다른 PC에서는 설치한 JDK 21 경로로 바꿉니다.

## 2. DB와 서버 실행: 터미널 A

현재 이 PC에는 검증용 백그라운드 서버가 실행되어 있을 수 있습니다.
직접 실행 과정을 보려면 관리 중인 서버를 먼저 종료합니다. 이 명령은 DB를 지우지 않습니다.

```powershell
.\scripts\Stop-Background.ps1
.\scripts\Start-Local.ps1
```

`Start-Local.ps1`이 아래 과정을 순서대로 수행합니다.

1. 없으면 `backend/.env`에 로컬 DB 비밀번호 생성.
2. Docker PostgreSQL 실행, 준비될 때까지 대기.
3. Java 21로 Spring Boot 실행. 처음 실행 시 Flyway가 테이블·기본 퀘스트 생성.

`Tomcat started on port 8080`이 나오면 서버가 켜진 것입니다. **터미널 A는 켜 둡니다.**
스크립트 실행이 정책으로 차단되면 다음처럼 이번 프로세스에만 허용합니다.

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Start-Local.ps1
```

## 3. 요청 준비: 새 터미널 B

이후 회원가입부터 재접속 확인까지는 **같은 터미널 B**에서 실행합니다.
아래 도우미는 쿠키를 유지하고, JSON을 전송하고, 실제 HTTP 상태가 예상과 같은지 보여줍니다.
도우미가 회원가입·수집·보상을 대신 실행하지는 않습니다. 각 요청은 아래에서 직접 실행합니다.

```powershell
cd C:\Users\SSAFY\Desktop\S15P31B206\backend
docker compose -p seoulisland -f compose.yml ps
. .\scripts\Review-Api.ps1
Update-ReviewCsrf
```

두 번째 명령에서 DB가 `healthy`, 마지막 요청에서 `HTTP 200`이면 정상입니다.
불러오기 명령 맨 앞의 **점 + 공백**(`. .\scripts...`)을 빼지 마세요.
실행 정책에 막히면 터미널 B를 `powershell -ExecutionPolicy Bypass`로 연 다음 3단계부터 실행합니다.

`CSRF 토큰`은 POST 요청의 확인 값입니다. 도우미가 헤더에 넣어 줍니다.
`Idempotency-Key`는 요청 번호입니다. **새 동작에는 새 키, 같은 동작의 재전송에는 같은 키**를 씁니다.
도우미가 예상하지 못한 응답으로 중단되면 다음 단계로 넘어가기 전에 메시지를 확인하세요.

## 4. 회원가입

```powershell
$loginId = 'review_' + [guid]::NewGuid().ToString('N').Substring(0,12)
$password = 'LocalReview123!'
$signup = Invoke-ReviewApi -Method POST -Path '/auth/signup' -Expected 201 -Body @{
    loginId = $loginId
    password = $password
    nickname = $loginId
}
$signup | ConvertTo-Json -Depth 10
```

**기대 결과:** `HTTP 201`. 매번 고유한 아이디를 만들어 기존 계정과 충돌하지 않습니다.
회원가입은 계정 생성이며, 로그인은 다음 요청에서 따로 합니다.
이 비밀번호는 로컬 테스트 예시입니다. 실제 서비스 비밀번호를 넣을 필요가 없습니다.

## 5. 로그인

```powershell
$me = Invoke-ReviewApi -Method POST -Path '/auth/login' -Body @{
    loginId = $loginId
    password = $password
}
$me | ConvertTo-Json -Depth 10
Update-ReviewCsrf
Invoke-ReviewApi -Method GET -Path '/me' | ConvertTo-Json -Depth 10
```

**기대 결과:** 로그인과 내 정보 조회가 `HTTP 200`. `player.id`와 초기 코인 `0`을 확인합니다.
로그인하면서 세션이 바뀌므로 `Update-ReviewCsrf`로 토큰을 새로 받습니다.
로그인 쿠키는 터미널 B의 도우미가 자동으로 보냅니다.

## 6. 퀘스트 확인·수락

```powershell
Invoke-ReviewApi -Method GET -Path '/quests' | ConvertTo-Json -Depth 10
$acceptKey = [guid]::NewGuid().ToString()
$run = Invoke-ReviewApi -Method POST -Path '/quests/FRUIT_DELIVERY_001/accept' -Expected 201 -Key $acceptKey
$run | ConvertTo-Json -Depth 10
$spawns = @(Invoke-ReviewApi -Method GET -Path '/collectibles')
$spawns | Format-Table spawnCode, id, available
```

**기대 결과:** 과일 목표 `10`, 보상 `100`, 수락 `HTTP 201`, `status: ACCEPTED`.
`questRunId`는 이번 퀘스트 진행 기록 번호입니다. 과일 목록은 새 계정 기준 10개이고 `available: True`입니다.

## 7. 과일 9개 수집 → 보상 거절 확인

```powershell
for ($i = 0; $i -lt 9; $i++) {
    Start-Sleep -Milliseconds 350
    $collected = Invoke-ReviewApi -Method POST -Path "/collectibles/$($spawns[$i].id)/collect" -Body @{
        questRunId = $run.questRunId
    } -Key ([guid]::NewGuid().ToString())
    $collected | ConvertTo-Json -Depth 10
}
Invoke-ReviewApi -Method GET -Path '/me/inventory' | ConvertTo-Json -Depth 10
$claimKey = [guid]::NewGuid().ToString()
Invoke-ReviewApi -Method POST -Path "/quest-runs/$($run.questRunId)/claim" -Key $claimKey -Expected 422 |
    ConvertTo-Json -Depth 10
Invoke-ReviewApi -Method GET -Path '/me/wallet' | ConvertTo-Json -Depth 10
```

**기대 결과:** 수집은 각각 `HTTP 200`, 과일 `quantity: 9`.
보상은 **`HTTP 422`가 정상**입니다. 과일이 부족하므로 코인은 여전히 `0`입니다.
수집 간 350ms를 기다리는 이유는 서버의 최소 간격 300ms를 지키기 위해서입니다.

## 8. 10번째 과일 수집 → 전달·100코인 받기

```powershell
Start-Sleep -Milliseconds 350
Invoke-ReviewApi -Method POST -Path "/collectibles/$($spawns[9].id)/collect" -Body @{
    questRunId = $run.questRunId
} -Key ([guid]::NewGuid().ToString()) | ConvertTo-Json -Depth 10

Invoke-ReviewApi -Method GET -Path "/me/quest-runs/$($run.questRunId)" | ConvertTo-Json -Depth 10
$claim = Invoke-ReviewApi -Method POST -Path "/quest-runs/$($run.questRunId)/claim" -Key $claimKey -Expected 201
$claim | ConvertTo-Json -Depth 10
Invoke-ReviewApi -Method GET -Path '/me/inventory' | ConvertTo-Json -Depth 10
Invoke-ReviewApi -Method GET -Path '/me/wallet' | ConvertTo-Json -Depth 10
```

**기대 결과:** 10번째 수집 후 `READY_TO_CLAIM`. 전달은 `HTTP 201`이고:

- `questRunStatus: CLAIMED`
- `grantedCoins: 100`, `coinBalance: 100`
- 인벤토리 과일 `quantity: 0`
- 지갑 `recentTransactions`에 보상 1건

`claim` 요청이 NPC에게 과일을 전달하는 동작입니다. 현재 API에서는 캐릭터 위치·NPC 대화창은 검증하지 않습니다.
7단계의 실패는 DB에 반영되지 않았으므로 같은 `$claimKey`로 성공 요청을 보낼 수 있습니다.

## 9. 보상 중복 지급 방지 확인

먼저 **같은 키**로 다시 보냅니다.

```powershell
$replay = Invoke-ReviewApi -Method POST -Path "/quest-runs/$($run.questRunId)/claim" -Key $claimKey -Expected 201
$replay | ConvertTo-Json -Depth 10
$replay.operationId -eq $claim.operationId
```

**기대 결과:** `HTTP 201`, 비교 결과 `True`. 저장된 첫 응답을 다시 돌려준 것입니다.
`grantedCoins: 100`이 다시 보여도 코인을 추가 지급한 뜻이 아닙니다.

이번에는 **다른 키**로 다시 보냅니다.

```powershell
Invoke-ReviewApi -Method POST -Path "/quest-runs/$($run.questRunId)/claim" -Key ([guid]::NewGuid().ToString()) -Expected 409 |
    ConvertTo-Json -Depth 10
$wallet = Invoke-ReviewApi -Method GET -Path '/me/wallet'
$wallet | ConvertTo-Json -Depth 10
"coinBalance=$($wallet.coinBalance), rewardEntries=$(@($wallet.recentTransactions).Count)"
```

**기대 결과:** **`HTTP 409`가 정상**입니다. 이미 끝난 진행 기록이므로 거절합니다.
마지막 출력은 `coinBalance=100, rewardEntries=1`이어야 합니다.

## 10. 로그아웃·재로그인해도 유지되는지 확인

```powershell
Invoke-ReviewApi -Method POST -Path '/auth/logout' -Expected 204
Invoke-ReviewApi -Method GET -Path '/me' -Expected 401 | ConvertTo-Json -Depth 10
Update-ReviewCsrf
$again = Invoke-ReviewApi -Method POST -Path '/auth/login' -Body @{
    loginId = $loginId
    password = $password
}
Update-ReviewCsrf
$again.player.id -eq $me.player.id
Invoke-ReviewApi -Method GET -Path '/me/wallet' | ConvertTo-Json -Depth 10
Invoke-ReviewApi -Method GET -Path '/me/inventory' | ConvertTo-Json -Depth 10
Invoke-ReviewApi -Method GET -Path "/me/quest-runs/$($run.questRunId)" | ConvertTo-Json -Depth 10
```

**기대 결과:** 로그아웃 `204`, 로그아웃 상태 조회 `401`, 재로그인 `200`.
같은 플레이어 비교는 `True`, 코인 `100`, 과일 `0`, 상태 `CLAIMED`가 유지됩니다.

## 11. 서버·DB를 재시작해도 유지되는지 확인

1. 터미널 A에서 `Ctrl+C`로 서버를 종료합니다. 백그라운드 실행 중이면 `Stop-Background.ps1`을 사용합니다.
2. 터미널 B에서 DB를 재시작하고 준비를 기다립니다.

```powershell
docker compose -p seoulisland -f compose.yml restart postgres
docker compose -p seoulisland -f compose.yml up -d --wait
```

3. 터미널 A에서 `.\scripts\Start-Local.ps1`을 실행하고 시작 로그를 기다립니다.
4. **기존 터미널 B를 유지한 채** 아래를 실행합니다. 도우미를 다시 불러오면 메모리 쿠키가 새로 생성되므로 그대로 사용하세요.

```powershell
Invoke-ReviewApi -Method GET -Path '/me' | ConvertTo-Json -Depth 10
Invoke-ReviewApi -Method GET -Path '/me/wallet' | ConvertTo-Json -Depth 10
Invoke-ReviewApi -Method GET -Path '/me/inventory' | ConvertTo-Json -Depth 10
Update-ReviewCsrf
$afterRestart = Invoke-ReviewApi -Method POST -Path "/quest-runs/$($run.questRunId)/claim" -Key $claimKey -Expected 201
$afterRestart.operationId -eq $claim.operationId
Invoke-ReviewApi -Method POST -Path "/quest-runs/$($run.questRunId)/claim" -Key ([guid]::NewGuid().ToString()) -Expected 409 |
    ConvertTo-Json -Depth 10
Invoke-ReviewApi -Method GET -Path '/me/wallet' | ConvertTo-Json -Depth 10
```

**기대 결과:** 세션까지 유지되고 코인은 계속 `100`, 과일 `0`, 보상 원장 `1건`, 비교 `True`.
세션은 기본 12시간 만료됩니다. 만료되면 10단계의 로그인부터 다시 실행하세요. 회원·게임 데이터는 남습니다.
DB는 Docker 볼륨에 저장됩니다. **`docker compose down -v`는 볼륨을 삭제하므로 사용하지 마세요.**

## 12. 선택: DB에서 보상 1건 직접 확인

터미널 B에서 이번 진행 기록만 조회합니다.

```powershell
docker compose -p seoulisland -f compose.yml exec -T postgres psql -U seoulisland -d seoulisland -c "SELECT id, attempt_no, status, current_count FROM quest_runs WHERE id = '$($run.questRunId)'::uuid;"
docker compose -p seoulisland -f compose.yml exec -T postgres psql -U seoulisland -d seoulisland -c "SELECT reason_id, COUNT(*) AS reward_count, SUM(amount) AS total_coins FROM coin_transactions WHERE reason_id = '$($run.questRunId)'::uuid GROUP BY reason_id;"
```

**기대 결과:** 상태 `CLAIMED`, `reward_count: 1`, `total_coins: 100`.

## 13. 선택: 반복 수락 확인

```powershell
$nextRun = Invoke-ReviewApi -Method POST -Path '/quests/FRUIT_DELIVERY_001/accept' -Expected 201 -Key ([guid]::NewGuid().ToString())
$nextRun | ConvertTo-Json -Depth 10
$nextRun.questRunId -ne $run.questRunId
```

**기대 결과:** 비교 `True`, `attemptNo: 2`, 새 진행 기록은 `ACCEPTED`입니다.
과일 재생성은 300초 회차 기준이므로 다시 수집하려면 `/collectibles`의 `available`을 확인합니다.
새 퀘스트도 완료하면 추가 100코인을 받는 것이 정상입니다. 보상 1회 제한은 **계정 전체가 아니라 진행 기록별**입니다.

## 빠른 자동 검사와 종료

수동 검토 대신 전체 흐름을 빠르게 검사하려면 별도 테스트 계정을 생성하는 기존 스크립트를 사용합니다.
위 수동 계정과 다른 계정이므로 DB에서 테스트 회원이 여러 개 보이는 것은 정상입니다.

```powershell
.\scripts\Smoke-Test.ps1
# 위 스크립트 실행 후 서버·DB 재시작 시:
.\scripts\Smoke-Test.ps1 -VerifySaved
```

모두 `PASS`면 정상입니다. 동시 요청 검증 등 개발자 테스트는 [README](../README.md)의 8단계를 참고하세요.
검토를 마치면 터미널 A에서 `Ctrl+C`로 서버를 종료할 수 있습니다.
DB도 종료하려면 `docker compose -p seoulisland -f compose.yml stop postgres`를 사용합니다. 데이터는 남습니다.

| 막힌 지점 | 확인할 것 |
|---|---|
| Docker 연결 실패 | Docker Desktop이 켜져 있고 Linux 엔진이 준비됐는지 |
| 8080 포트 충돌 | 기존 서버를 사용하거나 `Stop-Background.ps1` 실행. 임의 프로세스는 종료하지 않음 |
| HTTP 403 | 같은 터미널에서 `Update-ReviewCsrf` 실행. 로그인·로그아웃 후에는 토큰 갱신 |
| HTTP 401 | 로그인 여부, 터미널 B 유지 여부, 세션 만료 여부 |
| 수집 HTTP 429 | 최소 300ms 이상 기다리고 같은 동작의 키로 재시도 |
| 예상 201인데 409 | 같은 계정에 이미 진행 중인 퀘스트가 있는지. 전체를 다시 검토하려면 4단계부터 새 계정 사용 |
| DB 비밀번호 오류 | `backend/.env`와 DB 최초 생성 비밀번호 일치 여부. 기존 볼륨을 삭제해서 해결하지 않음 |
