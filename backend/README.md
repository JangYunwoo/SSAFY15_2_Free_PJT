# 백엔드 로컬 실행 가이드

회원가입부터 과일 수집·중복 보상 방지까지 요청을 하나씩 직접 실행하려면
[처음부터 직접 확인하는 검토 순서](docs/MANUAL_REVIEW.md)를 따라 하세요.

팀 협업 규칙은 [Git](../docs/convention/GIT_CONVENTION.md),
[Jira](../docs/convention/JIRA_CONVENTION.md), [MR 작성](../docs/convention/MR_CONVENTION.md)을 참고하세요.
화면에서 확인하려면 [프론트·백엔드 실행 및 검토 가이드](docs/FRONTEND_REVIEW.md)를 따라 하세요.

## 이번에 만드는 흐름

회원가입 → 로그인 → 퀘스트 수락 → 과일 10개 수집 → NPC에게 전달 요청 → 과일 10개 차감 + 100코인 지급.
과일 개수·퀘스트 상태·코인·변경 이력은 PostgreSQL에 저장됩니다. 다시 로그인해도 이어집니다.
한 퀘스트 진행 기록에는 보상이 한 번만 지급됩니다. 반복 수락하면 `attemptNo`가 증가한 **새 진행 기록**이 생깁니다.

Jira `S15P31B206-52`에서 프론트 화면을 기존 `/api/v1` 계약에 연결했습니다. 세션·CSRF를 유지하며 회원의 퀘스트·잔액은 서버를 사용합니다. 손님 체험 저장은 분리하고 미연동 회원 보상·구매는 제한합니다.
경동시장 보리·과일 배치는 V3에서 갱신하며 기존 UUID·회원·진행·원장은 보존합니다.
기존 ERD와 달라진 테이블·관계·제약조건은 [ERD 변경 브리핑](docs/ERD_CHANGES.md)에서 확인할 수 있습니다.

## 먼저 알아두면 좋은 용어

| 용어 | 이번 프로젝트에서 하는 일 |
|---|---|
| 백엔드 서버 | 요청을 받아 과일·보상 규칙을 검사하는 Spring Boot 프로그램 |
| DB | 서버가 꺼져도 회원·아이템·코인을 보관하는 PostgreSQL |
| Docker 컨테이너 | PostgreSQL을 PC에 직접 설치하지 않고 실행하는 공간 |
| 볼륨 | 컨테이너를 다시 만들어도 DB 파일이 남는 저장 공간 |
| 세션 | 로그인 성공 정보를 서버에 보관한 기록 |
| 쿠키 | 브라우저가 자기 세션을 찾도록 요청마다 보내는 작은 식별표 |
| CSRF 토큰 | 다른 사이트가 내 로그인 상태를 이용해 임의의 요청을 보내는 것을 막는 확인 값 |
| 트랜잭션 | 과일 차감·코인 지급·기록 저장을 모두 성공시키거나 모두 취소하는 단위 |
| 원장 | 언제, 어떤 이유로 아이템·코인이 변했는지 남기는 이력 |
| Idempotency-Key | 네트워크 문제로 같은 동작을 재전송할 때 중복 실행을 막는 요청 번호 |
| Flyway | DB 테이블 생성·변경 SQL을 순서대로 적용하고 이력을 기록하는 도구 |

## 1. 준비물

- Docker Desktop: 실행하고 Linux 컨테이너 엔진이 준비될 때까지 기다립니다.
- **Java 21 JDK**: JRE만으로는 빌드할 수 없습니다.
- PowerShell 터미널. Node.js·Python은 백엔드 실행과 아래 PowerShell 검증에 필요하지 않습니다.

이 PC에는 Java 17 기본 경로와 별도로 Java 21이 있어, 아래처럼 Java 21 경로를 지정합니다.
다른 PC라면 본인이 설치한 JDK 21 경로로 바꾸세요. 이 설정은 현재 터미널에만 적용됩니다.

```powershell
cd C:\Users\SSAFY\Desktop\S15P31B206\backend
$env:JAVA_HOME = "$env:USERPROFILE\.jdks\jbr-21.0.11"
& "$env:JAVA_HOME\bin\java.exe" -version
docker version
```

출력에 Java `21`이 나오면 됩니다. Gradle은 저장소의 `gradlew.bat`이 자동으로 내려받습니다.

## 2. DB와 백엔드를 한 번에 켜기

이번 작업에서 실행해 둔 서버는 백그라운드로 동작합니다. `http://localhost:8080`이 응답한다면 그대로 3단계 테스트를 실행하면 됩니다.
직접 실행하는 방식으로 바꾸려면 먼저 `backend` 폴더에서 `.\scripts\Stop-Background.ps1`로 기존 서버를 종료하세요.
백그라운드 서버 로그는 `.runtime/server.log`입니다.

`backend` 폴더에서 실행합니다.

```powershell
.\scripts\Start-Local.ps1
```

스크립트가 처음에 `backend/.env`에 임의의 로컬 DB 비밀번호를 만들고, Docker DB가 준비되면 서버를 실행합니다.
`.env`는 Git에 올라가지 않습니다. 이 파일을 바꾸는 것만으로 이미 생성된 DB 사용자의 비밀번호가 바뀌지는 않습니다.
이미 루트 Compose로 같은 이름의 컨테이너를 만든 경우에는 **그 DB 비밀번호와 같은 값**을 `backend/.env`에 넣으세요.

처음 실행은 Gradle·라이브러리·PostgreSQL 이미지 다운로드 때문에 시간이 걸립니다.
`Tomcat started on port 8080`이 나오면 준비 완료입니다. 해당 터미널은 켜 둡니다.

PowerShell 실행 정책 때문에 스크립트가 차단되면 시스템 정책을 바꾸는 대신 이번 실행에만 다음을 사용합니다.

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Start-Local.ps1
```

주소를 확인하려면 새 터미널에서 실행합니다.

```powershell
Invoke-RestMethod http://localhost:8080/api/v1/auth/csrf
```

`token`, `headerName`이 나오면 서버가 응답하는 상태입니다. 루트 주소 `/`에는 테스트 화면을 만들지 않았습니다.

## 3. 전체 흐름을 자동으로 확인하기

**서버 터미널은 그대로 두고 새 터미널**을 열어 실행하세요.

```powershell
cd C:\Users\SSAFY\Desktop\S15P31B206\backend
.\scripts\Smoke-Test.ps1
```

실제로 HTTP 요청을 보내 다음을 확인합니다.

1. 새 테스트 회원가입·세션 로그인.
2. 퀘스트 수락 후 과일 9개 수집. 보상 요청은 `422`로 거절.
3. 10번째 과일 수집 후 전달. 과일은 0개, 코인은 100.
4. 같은 키로 보상 재요청 시 기존 결과 반환. 다른 키로 재요청 시 `409`.
5. 로그아웃·재로그인 후 같은 진행 기록과 100코인 확인.

모든 줄이 `PASS`면 정상입니다. 실행할 때마다 별도의 테스트 회원이 생깁니다.
재확인용 세션 쿠키만 `backend/.runtime/smoke-state.json`에 저장합니다. 이 파일도 Git에서 제외되며 다른 사람과 공유하지 않습니다.

## 4. 재시작해도 남는지 확인하기

먼저 3단계 스크립트를 한 번 실행한 상태여야 합니다.

```powershell
# backend 폴더, DB 재시작 (데이터 유지)
docker compose -p seoulisland -f compose.yml restart postgres
docker compose -p seoulisland -f compose.yml ps

# 같은 저장 결과 재확인
.\scripts\Smoke-Test.ps1 -VerifySaved
```

백엔드도 `Ctrl+C`로 종료한 다음 `Start-Local.ps1`로 다시 켜고 `-VerifySaved`를 실행해 보세요.
이번에 실행해 둔 백그라운드 서버는 `Ctrl+C` 대신 `Stop-Background.ps1`로 종료합니다.
세션 유효시간(기본 12시간) 안이면 로그인 세션까지 복원됩니다. 시간이 지나 로그인이 풀려도 회원·과일·코인은 삭제되지 않으며 다시 로그인하면 됩니다.

DB 컨테이너를 내렸다 다시 올려도 볼륨이 유지됩니다.

```powershell
docker compose -p seoulisland -f compose.yml down
docker compose -p seoulisland -f compose.yml up -d --wait
```

데이터를 보관하려면 `down`에 `-v`를 붙이지 마세요. 볼륨 삭제 옵션입니다.

## 5. 요청을 직접 이해하기

프론트가 해야 하는 요청 순서는 다음과 같습니다. 회원가입은 계정 생성만 하므로, 이어서 로그인해야 합니다.

| 순서 | 요청 | 의미 |
|---|---|---|
| 1 | `GET /api/v1/auth/csrf` | 쿠키와 CSRF 토큰 준비 |
| 2 | `POST /api/v1/auth/signup` | `{ "loginId":"player01", "password":"TestPassword123!", "nickname":"모카" }` |
| 3 | `POST /api/v1/auth/login` | `{ "loginId":"player01", "password":"TestPassword123!" }` |
| 4 | `GET /api/v1/auth/csrf` | 로그인 후 새 CSRF 토큰 조회 |
| 5 | `GET /api/v1/quests` | NPC 정보와 퀘스트 규칙 조회 |
| 6 | `POST /api/v1/quests/FRUIT_DELIVERY_001/accept` | 본문 없이 수락. 응답의 `questRunId` 보관 |
| 7 | `GET /api/v1/collectibles` | 과일 ID·좌표·현재 수집 가능 여부 조회 |
| 8 | `POST /api/v1/collectibles/{spawnId}/collect` | `{ "questRunId":"수락 응답의 UUID" }`, 서로 다른 과일 10개 |
| 9 | `POST /api/v1/quest-runs/{runId}/claim` | NPC에게 전달하는 동작. 본문 없이 요청 |
| 10 | `GET /api/v1/me/wallet` | 100코인과 지급 원장 확인 |
| 11 | `GET /api/v1/me/inventory` | 과일 0개 확인 |

모든 POST 요청에는 `X-CSRF-TOKEN: 조회한 토큰`을 넣습니다.
수락·수집·보상 요청에는 추가로 `Idempotency-Key` 헤더를 넣습니다.
새 동작마다 새 UUID를 쓰고, **실패 여부가 불확실해서 같은 동작을 재전송할 때에는 원래 키**를 씁니다.
보상·가격·사용자 ID를 요청에 넣지 않습니다. 다른 필드를 보내거나 보상 청구에 본문을 넣으면 `400`입니다.

```javascript
// 세션과 CSRF를 사용하는 요청 예시. 실제 공통 처리는 frontend/src/api/v1.js 참고.
const apiBase = 'http://localhost:8080';
const csrf = await fetch(`${apiBase}/api/v1/auth/csrf`, {
  credentials: 'include',
}).then(r => r.json());

const operationKey = crypto.randomUUID(); // 재전송할 때 재사용하도록 보관
const response = await fetch(`${apiBase}/api/v1/quests/FRUIT_DELIVERY_001/accept`, {
  method: 'POST',
  credentials: 'include', // 서버 로그인 쿠키를 함께 보냄
  headers: {
    [csrf.headerName]: csrf.token,
    'Idempotency-Key': operationKey,
  },
});
```

회원가입·로그인에도 CSRF 토큰이 필요하며, 로그인 성공·로그아웃 후 토큰을 다시 조회합니다.
`localhost`와 `127.0.0.1`을 섞지 않고 브라우저에서 같은 호스트 이름으로 접속하세요.

추가 조회 API:

| 요청 | 설명 |
|---|---|
| `GET /api/v1/me` | 내 계정·플레이어·코인 |
| `GET /api/v1/me/quest-runs?status=CLAIMED` | 내 퀘스트 목록, 상태 필터 선택 |
| `GET /api/v1/me/quest-runs/{runId}` | 내 퀘스트 상세, 다른 사람 기록은 404 |
| `GET /api/v1/me/coin-transactions?size=20` | 거래 이력, 다음 페이지는 응답의 `nextCursor` 사용 |
| `POST /api/v1/auth/logout` | 현재 세션 무효화, 204 응답 |

오류 응답은 `{ code, message, requestId, details }`입니다.
`400`은 형식·헤더 문제, `401`은 로그인 필요, `403`은 CSRF·접근 문제, `404`는 대상 없음,
`409`는 중복·충돌, `422`는 과일 부족, `429`는 너무 빠른 수집입니다.

## 6. 과일·NPC·반복 규칙

- `FRUIT_GUIDE` NPC는 경동시장 청과상 보리 `(34.9,0,-8.9)`입니다.
- 과일 10개는 경동시장 둘레에 배치합니다. 정확한 좌표는 [화면 검토 가이드](docs/FRONTEND_REVIEW.md)를 참고하세요.
- 과일은 **사용자별**로 수집합니다. 다른 사용자의 수집을 막지 않습니다.
- 각 과일의 재생성 시간은 300초입니다. 서버 시각을 기준으로 한 회차에서 한 번만 수집됩니다.
- 서로 다른 과일도 수집 간격 300ms보다 빠르면 `429`입니다.
- 10개를 모으면 `READY_TO_CLAIM`, 전달하면 `CLAIMED`입니다.
- 전달 후 다시 수락하면 새 기록이 생깁니다. 과일이 아직 재생성되지 않았다면 다음 회차를 기다립니다.
- 화면의 NPC 대화·수집을 API에 연결했습니다. API 자체의 캐릭터 거리 검증은 이번 범위에 없습니다.

## 7. DB 안의 데이터 보기

```powershell
docker compose -p seoulisland -f compose.yml exec postgres psql -U seoulisland -d seoulisland
```

psql 안에서 다음 SQL을 실행할 수 있습니다. 종료는 `\q`입니다.

```sql
SELECT nickname, coin_balance FROM players;
SELECT id, player_id, attempt_no, status, current_count, target_count FROM quest_runs;
SELECT player_id, quantity FROM inventory_stacks;
SELECT player_id, amount, balance_after, reason_type FROM coin_transactions;
SELECT player_id, quantity_delta, reason_type FROM item_transactions;
SELECT version, description, success FROM flyway_schema_history ORDER BY installed_rank;
```

`coin_transactions`는 코인 지급 근거, `item_transactions`는 수집 +1과 전달 -10의 근거입니다.
Spring Session의 `spring_session`·`spring_session_attributes`에는 로그인 세션을 저장합니다.
테이블 구조는 `src/main/resources/db/migration` SQL이 만듭니다. 이미 적용한 V1~V3 파일을 고치지 말고 다음 버전인 `V4__...sql`부터 추가하세요.

## 8. 개발자용 자동 테스트

일반 회귀 테스트는 H2를 사용하므로 Docker가 없어도 실행됩니다. 새 경제 API는 아래 PostgreSQL 통합 테스트로 검증합니다.

```powershell
$env:GRADLE_USER_HOME = "$PWD\.gradle"
.\gradlew.bat test

# 테스트용 DB를 처음 한 번만 생성 (이미 있으면 다시 만들 필요 없음)
docker compose -p seoulisland -f compose.yml exec postgres createdb -U seoulisland seoulisland_test

# 현재 PowerShell에 DB 비밀번호 로드. 출력·하드코딩하지 않음
foreach ($line in Get-Content .env) {
    if ($line -match '^DB_PASSWORD=(.*)$') { $env:DB_PASSWORD = $Matches[1] }
}
.\gradlew.bat postgresTest
```

통합 테스트는 `seoulisland_test`에 무작위 테스트 계정을 생성하며 개발 DB를 초기화하지 않습니다.
다른 테스트 DB를 쓰려면 `TEST_DB_URL`을 지정하세요.
리포트는 `build/reports/tests/test/index.html`, `build/reports/tests/postgresTest/index.html`입니다.

## 9. 문제가 생기면

| 증상 | 먼저 확인할 것 |
|---|---|
| Docker 연결 실패 | Docker Desktop 실행 상태, Linux 엔진 준비 여부 |
| 5432 포트 사용 중 | 기존 PostgreSQL·컨테이너가 같은 포트를 쓰는지 확인 |
| DB 비밀번호 오류 | `backend/.env` 값과 컨테이너를 최초 생성한 비밀번호가 같은지 확인 |
| Java 21을 찾지 못함 | `JAVA_HOME`이 JDK 21 폴더인지 확인 |
| 8080 포트 사용 중 | 이미 실행 중인 백엔드가 있으면 그 서버를 사용하거나 종료 |
| 첫 다운로드 실패 | 인터넷·프록시 설정 확인 후 같은 Gradle 명령 재실행 |
| 로그인했는데 401 | 동일 브라우저 쿠키 유지, fetch `credentials: 'include'` 확인 |
| POST에 403 | 같은 세션으로 CSRF 조회, 로그인 후 새 토큰 사용 |
| 두 번째 과일 수집에 429 | 300ms 이상 기다린 후 같은 동작의 키로 재시도 |
| 기존 프론트가 오프라인 표시 | 손님은 로컬 체험으로 표시. 회원은 `/api/v1/me` 응답과 백엔드 실행 상태 확인 |

## 10. 나중에 EC2·OAuth로 갈 때

지금은 PC에서 Spring Boot와 PostgreSQL을 실행합니다. EC2가 준비되면 같은 백엔드에 운영용 DB 접속 정보를 환경 변수로 주입합니다.
배포 환경은 `SPRING_PROFILES_ACTIVE=prod`, HTTPS, 실제 프론트 주소의 `APP_CORS_ORIGINS`, 외부 비공개 DB 구성이 필요합니다.
운영 프로필은 쿠키 `Secure=true`이므로 HTTPS에서 사용합니다. 현재 Compose의 DB 포트는 로컬 루프백에만 공개됩니다.

OAuth를 추가할 때는 `auth_identities`에 제공자·고유 식별자를 저장하고 기존 `accounts`에 연결합니다.
인증 방식과 게임 데이터가 분리되어 있어 퀘스트·인벤토리·코인 테이블을 다시 만들 필요가 없습니다.
OAuth와 세션은 서로 대체 관계가 아닙니다. OAuth로 신원을 확인한 뒤에도 서버 세션으로 로그인 상태를 유지할 수 있습니다.
계정 연결은 사용자가 인증한 상태에서 명시적으로 수행해야 하며, 이메일이 같다는 이유로 자동 통합하지 않습니다.

이번에는 EC2 배포·OAuth 제공자 연결을 구현하지 않았습니다. 현재 검증 결과는 `docs/VALIDATION.md`, 설계 선택은 `docs/MVP2_DESIGN.md`를 참고하세요.
세션/CSRF 적용 방식은 [Spring Security 공식 문서](https://docs.spring.io/spring-security/reference/servlet/authentication/session-management.html)와
[CSRF 공식 문서](https://docs.spring.io/spring-security/reference/servlet/exploits/csrf.html)를 참고했습니다.
