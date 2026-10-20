# 거래소 직접 확인 순서

아래 명령은 PowerShell에서 실행한다. 프론트 화면 대신 실행 중인 백엔드 API를 확인한다.
전용 제작자·구매자·관리자 계정을 사용한다. 실행 위치는 현재 후보 checkout의 `backend` 디렉터리다. 원본 workspace의 서버·DB·데모 기록과 구분한다.

## 1. 서버

아래 예제는 새 DB `seoulisland_market`와 `http://localhost:8081`을 사용해 기존 8080 서버를 보존한다. 현재 후보 프로세스의 포트와 DB를 확인한다.
브라우저에서 `http://localhost:8081/api/v1/auth/csrf`를 열면 `headerName`, `token` JSON이 나온다.
루트 `/`는 거래소 웹 화면이 아니며 접근이 차단될 수 있다.

현재 후보는 main `88a4ec2`의 V1~V9 위에 거래소 V10을 적용한다. 이전 원본 V1~V4 DB는 현재 migration history와 호환되지 않는다.
기존 DB를 재사용하거나 Flyway `repair`·`clean`·history 수동 변경을 하지 않는다. 기존 DB·볼륨을 보존하고 새 별도 DB를 준비한다.
새 DB 접속 환경과 실행 명령은 [Backend README](../README.md#수동-서버-실행)를 따른다. `.env`가 새 DB를 가리키는지 확인한 뒤 백그라운드 실행을 사용할 수 있다:

```powershell
# 현재 후보 checkout의 backend 디렉터리에서 실행
.\scripts\Start-Background.ps1 -DbName seoulisland_market -Port 8081 -Rebuild
```

소스 수정 후에도 같은 `-DbName seoulisland_market -Port 8081 -Rebuild`로 빌드하고 재시작한다.
이 저장소의 백엔드가 점유한 지정 포트만 재시작한다. 다른 프로그램이 8081을 점유하면 자동 종료하지 않는다.
종료: `.\scripts\Stop-Background.ps1`. 서버 로그: `backend/.runtime/server.log`, `server-error.log`.
이후 재시작에서도 동일한 새 DB를 사용한다.

## 2. 준비

```powershell
$review = @{ BaseUrl='http://localhost:8081'; DbName='seoulisland_market'; DemoName='candidate-review' }
.\scripts\Review-Market.ps1 @review -Step Prepare
```

이후 명령은 같은 PowerShell의 `$review`를 사용한다. 새 터미널에서는 같은 설정을 다시 선언한다.

전용 계정 3개, `chair-v1`에 맞춘 검증용 의자 GLB, 구매자 100코인을 준비한다.
구매자는 기존 과일 퀘스트를 실제 API로 완료해 100코인을 얻는다.
관리자 역할은 이 스크립트가 만든 계정 하나에만 로컬 Docker DB 운영 경로로 부여한다.
일반 회원의 관리자 승격·코인 지급 API는 추가하지 않았다.

`Prepare`의 관리자 승격 SQL은 `-DbName`으로 지정한 DB를 사용한다. API 서버와 동일한 새 DB를 지정하고 Docker 컨테이너·사용자와 서버의 `DB_URL`도 대조한다. 기본 `seoulisland`가 이전 원본 DB인 경우 그 DB에서 실행하지 않는다.

계정별 아이디·비밀번호와 작업 ID는 Git 제외 파일인
`backend/.runtime/market-demo-candidate-review/state.json`에 저장된다. GLB는 같은 폴더의 `chair.glb`다.
이 파일은 직접 만든 단순 API 검증용 의자이며 AI 생성물이나 최종 게임 아트가 아니다.
반복 Prepare는 저장한 계정을 재사용하며 코인 보상을 다시 지급하지 않는다.

## 3. 등록부터 적용까지

각 명령은 하나씩 실행하고 출력의 `PASS`, 상태, ID를 확인한다.
세션 쿠키·로그인 후 CSRF 갱신·요청 키·ETag 처리는 스크립트가 담당한다.
세션 쿠키 이름은 `SEOULISLAND_SESSION`이다. 로그인 응답의 `player.id`와 `GET /api/v1/me`의 `account.id`를 사용한다.

| 순서 | PowerShell 명령 | 실제 API와 확인할 결과 |
|---|---|---|
| 1. 등록 | `.\scripts\Review-Market.ps1 @review -Step Register` | `POST /designs`, `POST /designs/{id}/versions`: `scanStatus=PASSED`, `moderationStatus=DRAFT` |
| 2. 검수 요청 | `.\scripts\Review-Market.ps1 @review -Step Submit` | `POST /designs/{id}/submit`: `PENDING_REVIEW` |
| 3. 관리자 승인 | `.\scripts\Review-Market.ps1 @review -Step Approve` | 별도 관리자 로그인, `GET /admin/design-versions`, `POST .../moderation`: `APPROVED` |
| 4. 판매·검색 | `.\scripts\Review-Market.ps1 @review -Step List` | `POST /market/listings`: 100코인 판매, `GET /market/listings`: 검색 결과에 포함 |
| 5. 구매 | `.\scripts\Review-Market.ps1 @review -Step Purchase` | 구매자 로그인, 상세의 ETag를 If-Match로 전송해 결제, 사용권 발급 |
| 6. 적용 | `.\scripts\Review-Market.ps1 @review -Step Apply` | 관리자 의자 대상 지급, 구매자가 `PUT /me/design-applications/FURNITURE/{id}` 실행 |
| 7. 복원·정합성 | `.\scripts\Review-Market.ps1 @review -Step Verify` | 새 로그인 후 적용 버전·사용권·구매/판매 내역 복원, 원장 불일치 0 |

기본 수수료율 5%에서 구매 후 예상 결과:

- 구매자: 100 → **0코인**.
- 제작자: 0 → **95코인**.
- 플랫폼 수수료: **5코인**.
- 구매 내역 1건, 판매 내역 1건, 사용권 1개.
- 적용 대상의 `designVersionId`가 구매한 버전과 일치하고 `designUsable=true`.

Purchase 단계는 같은 요청 키로 재전송해 같은 구매 기록을 받는지 확인하고,
다른 키의 중복 구매가 409 `ALREADY_LICENSED`로 차단되는지도 확인한다.
수수료 설정을 변경했다면 제작자 수익과 수수료는 서버가 반환한 실제 값을 사용한다.

## 4. 원본 JSON과 ID 확인

```powershell
# 지갑·디자인·사용권·적용 상태·구매/판매 내역의 실제 JSON
.\scripts\Review-Market.ps1 @review -Step Inspect

# 현재 데모의 디자인·버전·판매 글·사용권·대상 ID
.\scripts\Review-Market.ps1 @review -Step Status
```

Postman 등을 사용하려면 `state.json`의 계정으로 로그인한다.
가입 시 닉네임은 1~8자다. `GET /api/v1/auth/csrf` → 쿠키 유지한 `POST /api/v1/auth/login` → 다시 CSRF 조회 → `GET /api/v1/me` 순서로 준비한다.
거래소 쓰기 요청에는 `X-CSRF-TOKEN`, `Idempotency-Key`를 보낸다. 가입·로그인·로그아웃·퀘스트·기존 생성 API는 main의 기존 CSRF 정책을 유지한다.
구매 시에는 `GET /market/listings/{id}`의 ETag를 큰따옴표까지 그대로 `If-Match`에 넣고 본문은 비운다.
상세 계약은 [CREATION_MARKET.md](CREATION_MARKET.md)를 참고한다.

단계를 재실행하면 같은 요청 키의 저장된 응답을 재사용한다. 예를 들어 승인 후 Register 재실행의 DRAFT 출력은 최초 응답이다.
현재 상태는 Inspect로 확인한다. 새로운 거래를 처음부터 보려면 모든 명령에 같은 새 이름을 붙인다:

```powershell
$review.DemoName = 'second-review'
.\scripts\Review-Market.ps1 @review -Step All
```

이 명령은 새 계정으로 전체 순서를 자동 실행한다. 기존 데모를 삭제하거나 초기화하지 않는다.

## 5. 서버 재시작 후 복원

```powershell
.\scripts\Start-Background.ps1 -DbName seoulisland_market -Port 8081
.\scripts\Review-Market.ps1 @review -Step Verify
```

서버를 재시작한 뒤에도 같은 사용권과 적용 상태가 조회돼야 한다.
이 검토는 DB/API의 적용 상태를 확인한다. 적용 대상은 별도 `design_targets`이며 MVP 3 자동차 인스턴스와 자동 연결되지 않는다.
실제 렌더러·차량 주행·가구 배치·앉기·모자 장착과 연결하는 프런트·도메인 작업은 후속 범위다. 목표 계약과 현재 Backend 계약의 차이는 [CREATION_MARKET.md](CREATION_MARKET.md#루트-mvp-4-설계와-현재-구현의-차이)에 정리했다.

## 검증 기록

이전 원본 서버에서 실행한 데모 결과는 현재 후보의 증거로 사용하지 않는다. 현재 후보에서 검토했다면 checkout·DB·포트·DemoName·실행 명령과 결과를 함께 기록한다.
자동 테스트는 Docker가 준비된 상태에서 후보 `backend`의 `.\gradlew.bat test postgresTest --console=plain`으로 실행한다. `PostgresInitializer`가 새 Testcontainers PostgreSQL DB를 만들므로 개발 DB 생성이나 `TEST_DB_URL` 지정은 필요하지 않다.
최종 통과 수는 현재 후보의 `build/reports/tests/test/index.html`과 `build/reports/tests/postgresTest/index.html`로 확인한다.
