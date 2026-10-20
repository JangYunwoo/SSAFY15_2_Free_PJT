# 백엔드 실행·검증 가이드

현재 후보는 main `88a4ec2`의 MVP 3 백엔드 위에 창작 거래소를 추가한다. main의 Flyway V1~V9는 유지하고 `V10__creation_market.sql`을 추가한다.

과일 퀘스트는 수락 → 과일 10개 수집 → 전달 → 과일 차감·100코인 지급을 제공한다. 거래소는 디자인·GLB 등록 → 관리자 검수 → 판매 → 버전별 영구 개인 사용권 구매 → 별도 보유 대상에 적용하는 Backend API를 제공한다.
거래소의 실제 계약은 [CREATION_MARKET.md](docs/CREATION_MARKET.md), 수동 검토 순서는 [MARKET_REVIEW.md](docs/MARKET_REVIEW.md)를 참고한다.
루트 [MVP 4 API 설계](../docs/api/mvp4-marketplace-api.md)와 현재 구현의 차이도 거래소 문서에 기록했다.
가구 다중 구매·적용·재로그인의 실제 실행 기록과 검증 버전은 [2026-10-20 가구 검증](docs/MARKET_FURNITURE_QA_20261020.md)을 참고한다.

## DB 이력과 기존 데이터

이전 원본 구현의 V1~V4가 적용된 DB는 현재 main의 V1~V9와 migration history가 다르다. 버전 번호가 같아도 같은 스키마가 아니다.
원본 DB를 이 후보에 재사용하거나 Flyway `repair`·`clean`·history 수동 수정으로 맞추지 않는다. 원본 DB·Docker 볼륨을 보존하고 새 별도 DB를 사용한다.
같은 main V1~V9가 정상 적용된 DB는 V10만 추가하는 대상이다. 마이그레이션은 [SQL 디렉터리](src/main/resources/db/migration)에서 확인한다.

기존 원본 서버의 `.env`, `.runtime` 데모 기록, JAR, 테스트 결과를 현재 후보의 증거로 재사용하지 않는다. 후보 checkout의 `backend` 디렉터리에서 작업하고 접속 DB를 명시한다.

## 준비물과 자동 테스트

Java 21 JDK, Docker Desktop의 Linux 엔진, PowerShell이 필요하다. Gradle wrapper를 사용한다.

```powershell
# 현재 후보 checkout의 backend 디렉터리에서 실행
$env:JAVA_HOME = "$env:USERPROFILE\.jdks\jbr-21.0.11"
$env:GRADLE_USER_HOME = "$PWD\.gradle"
& "$env:JAVA_HOME\bin\java.exe" -version
docker version
.\gradlew.bat test postgresTest --console=plain
```

다른 PC에서는 설치된 JDK 21 경로를 사용한다. 첫 실행에는 Gradle 의존성과 PostgreSQL 이미지 다운로드가 필요할 수 있다.
`test`와 `postgresTest`의 DB 통합 테스트는 `PostgresInitializer`의 PostgreSQL 16 Testcontainers를 사용한다. 일반 `test`에도 DB 통합 테스트가 있으므로 Docker가 필요하다.
JVM마다 새 컨테이너 DB에서 Flyway를 적용하고, 같은 JVM 안에서는 테스트들이 컨테이너를 공유한다. 개발 DB나 `seoulisland_test`를 수동으로 만들거나 DB 비밀번호를 로드할 필요가 없다. `TEST_DB_URL`은 이 initializer의 접속 설정이 아니다.

`test`는 postgres 태그를 제외하고 `postgresTest`는 해당 태그를 실행한다. 거래소 테스트는 다섯 템플릿, 권한·호환성·파일 검증, 중복 요청, 동시 구매, 가격·정지 경합, 결제 롤백, V9→V10 데이터 보존과 서버 컨텍스트 재기동 후 세션·구매·적용 상태를 확인한다.
최종 결과는 현재 후보의 실행 결과로 기록한다. 리포트는 다음 경로에 생성된다.

- `build/reports/tests/test/index.html`
- `build/reports/tests/postgresTest/index.html`

JAR가 필요하면 같은 디렉터리에서 `.\gradlew.bat bootJar --console=plain`을 실행한다. 산출물은 `build/libs/seoul-island-backend-1.0.0.jar`다.

## 수동 서버 실행

새 별도 PostgreSQL DB를 먼저 준비한다. 다음 예제는 로컬 `seoulisland-postgres` 컨테이너와 `seoulisland` DB 사용자를 기준으로 한다. `seoulisland_market`가 아직 없을 때 한 번만 생성하며 기존 DB·볼륨은 유지한다. 다른 구성에서는 해당 컨테이너·사용자·접속 주소로 바꾼다.

```powershell
docker exec seoulisland-postgres psql -U seoulisland -d postgres -v ON_ERROR_STOP=1 -c 'CREATE DATABASE seoulisland_market'
```

```powershell
# 새 별도 DB를 준비한 다음, 후보 backend에서 실행
$env:DB_URL = 'jdbc:postgresql://localhost:5432/seoulisland_market'
$env:DB_USERNAME = 'seoulisland'
# DB_PASSWORD는 해당 DB 사용자의 실제 비밀번호를 프로세스 환경으로 설정
$env:SPRING_PROFILES_ACTIVE = 'local'
$env:SERVER_PORT = '8081'
.\gradlew.bat bootRun --console=plain
```

`DB_PASSWORD`가 설정되어 있어야 한다. `bootRun`은 이 DB에 V1~V10을 적용한다. 기존 원본 V1~V4 DB를 가리키지 않는지 실행 전에 확인한다.
`Start-Local.ps1`·`Start-Background.ps1`은 후보 `backend/.env`를 읽는다. 이 파일의 `DB_URL`도 위 새 DB로 맞추고 `DB_PASSWORD`를 설정한다. `.env`는 Git에 저장하지 않는다.
백그라운드 실행은 `.\scripts\Start-Background.ps1 -DbName seoulisland_market -Port 8081 -Rebuild`를 사용한다. `-DbName`이 서버 DB_URL을 지정한다. 기본값 `seoulisland`를 그대로 사용하지 않는다.
8081 포트 예제는 기존 8080 서버를 보존한다. `Start-Background.ps1`은 선택 DB의 기존 Flyway foundation 이력을 검사하며 호환되지 않으면 기존 서버를 종료하기 전에 거절한다. 이 검사는 이전 DB를 변환하지 않는다.

```powershell
Invoke-RestMethod http://localhost:8081/api/v1/auth/csrf
```

`{headerName,token}`이 반환되면 API가 응답하는 상태다. 루트 `/`에는 거래소 UI가 없다. 거래소 검토 스크립트는 [MARKET_REVIEW.md](docs/MARKET_REVIEW.md)의 DB 조건을 확인하고 사용한다.

## 인증과 요청 계약

세션은 PostgreSQL `spring_session`·`spring_session_attributes`에 저장하며 쿠키 이름은 `SEOULISLAND_SESSION`이다. 기본 세션 유효시간은 7일이고 `SESSION_TIMEOUT`으로 설정한다. 운영 프로필 쿠키는 HTTPS에서 사용한다.

회원가입은 `{loginId,password,nickname}`을 받고 계정만 생성한다. 아이디는 영문·숫자·밑줄 4~20자, 비밀번호는 8~64자, 닉네임은 1~8자다.
로그인은 `{loginId,password}`를 받고 `{player:{id,nickname,coinBalance}}`와 세션 쿠키를 반환한다. 계정 ID는 로그인 응답의 `accountId`가 아니라 `GET /api/v1/me`의 `account.id`에서 읽는다. 브라우저 요청은 `credentials: 'include'`로 쿠키를 유지한다.

거래소의 상태 변경 경로에 CSRF 검사를 추가했다. 같은 쿠키로 `GET /api/v1/auth/csrf`를 호출하고 로그인 후 다시 조회한 토큰을 응답의 `headerName` 헤더에 넣는다. 거래소 변경 요청에는 `Idempotency-Key`도 필요하다.
가입·로그인·로그아웃, 퀘스트와 기존 생성 API는 main의 기존 CSRF 정책을 유지한다. 모든 POST가 CSRF 토큰을 요구한다고 해석하지 않는다.
퀘스트 수락·수집·보상에는 `Idempotency-Key`가 필요하며, 새 동작에는 새 키를 쓰고 결과가 불확실한 재전송에는 원래 키를 쓴다.

판매 상세 응답의 ETag를 큰따옴표까지 그대로 `If-Match`에 넣어 가격 변경·판매 중단·구매를 요청한다. 오래된 ETag는 412 `PRICE_CHANGED`, 누락은 428 `IF_MATCH_REQUIRED`다. 거래소 API 목록·오류·페이지 형식은 [현재 계약](docs/CREATION_MARKET.md)을 참고한다.

## 프런트·도메인 후속 작업

초기 Backend API 검토의 적용 대상은 관리자 API가 지급하는 별도 `design_targets`였다. 그 API 검토 자체는 MVP 3의 실제 자동차 인스턴스, 기존 보유 자산, 렌더러의 자동 연결까지 검증하지 않았다.
차량 주행·좌석·가구 배치·앉기·모자 장착, 기존 생성 결과의 거래소 등록, 재접속 시 외형 복원과 `designUsable=false`일 때 기본 외형을 표시하는 프런트 연결은 당시 API 검토의 범위 밖이었다. 이후 연결 범위는 [프런트 거래소 연동](../frontend/docs/MARKET_INTEGRATION.md)과 [상점 동선 수정](../frontend/docs/MARKET_SHOP_REPAIR.md)을 참고한다. 개별 QA 기록은 각 문서에 명시된 버전과 시나리오만 검증한다.
Backend 테스트 통과만으로 실제 게임 화면의 렌더링이나 전체 MVP 4 완료를 선언하지 않는다.

위 후속 작업 설명의 원본 GLB 대상 적용과 구분하여, 구매 PNG를 사용하는 개인 그림차·윗옷 경로의 구매·주행·착용·재로그인 실행 결과는 [2026-10-20 자동차·옷 검증](docs/MARKET_CAR_CLOTHES_QA_20261020.md)에 기록했다. 검증한 버전과 마우스 탑승 포커스 문제도 함께 확인한다.

팀 협업 규칙은 [Git](../docs/convention/GIT_CONVENTION.md), [Jira](../docs/convention/JIRA_CONVENTION.md), [MR 작성](../docs/convention/MR_CONVENTION.md)을 참고한다.
