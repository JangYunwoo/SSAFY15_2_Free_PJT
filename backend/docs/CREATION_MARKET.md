# MVP 4 창작 거래소 백엔드

초기 Backend 기준: 2026-10-20, main `88a4ec2`의 MVP 3 위에 추가했다. 최초 MR의 수정 범위는 `backend/`다.
main의 Flyway V1~V9를 유지하고 창작 거래소는 `V10__creation_market.sql`로 추가한다.

S15P31B206-82에서 사용자 요청으로 프론트 연동 범위를 추가했다. 회원 로그인 후 창작 거래소에서 등록·검수·판매·구매·적용·정산을 확인한다. [프론트 실행·검토 순서](../../frontend/docs/MARKET_INTEGRATION.md)를 따른다. 최신 main의 회원 프로필 저장 V11과 PNG 미리보기·윗옷 템플릿 V12도 보존한다. 관리자 검수 화면을 제공하므로 로컬 자동 승인 기본값은 `MARKET_AUTO_APPROVE_AFTER_MS=-1`이다.

브라우저 거래소 요청은 `X-Player-ID`를 보내며 실제 세션 플레이어와 다르면 409 `SESSION_CHANGED`로 거절한다. 기존 직접 API 도구의 헤더 생략은 허용하며, 모든 권한은 실제 세션으로 판단한다. 본인 디자인 응답에는 `listings`, 보유 대상 응답에는 `appliedAt`을 추가했다. 거래소 V9→V10 보존 테스트는 target=10으로 고정해 이후 migration과 분리한다.

## 결정과 범위

- 원본 디자인과 버전 파일은 불변이다. 구매자는 버전별 영구 개인 사용권을 얻는다. 양도·재판매·재허락 API는 없다.
- 동일 버전을 여러 사용자가 구매할 수 있다. 한 사용자는 버전당 한 번만 구매한다. 판매 중단·재등록 후에도 이 제약과 사용권이 유지된다.
- 자동차 L1/L2/L3, 의자, 모자 템플릿을 제공한다. 서버 템플릿이 기능·성능·슬롯·충돌·크기를 결정한다. 업로드 모델은 외형만 제공한다.
- 집 외형은 기술 테스트 전이므로 템플릿을 제공하지 않는다. 집 구매·배치, 의상·헤어, 소유권 판매, 경매, 선물, 현금 출금은 범위 밖이다.
- 기존 코인·JDBC 세션·원장을 재사용하고 거래소 상태 변경 경로에 CSRF 검사를 추가한다. 기존 main의 인증·퀘스트·생성 API CSRF 정책은 유지한다. 퀘스트와 거래소의 요청 재실행 처리는 `BusinessOperations`를 공유한다.

단순 원본 소유권 이전은 반복 판매·재사용 목표와 맞지 않아 채택하지 않았다. 외부 결제 서비스는 게임 코인 경제에 필요하지 않다.

## 상태와 원자성

`DRAFT → PENDING_REVIEW → APPROVED / REJECTED`.
거절 버전은 재제출할 수 있다. 승인 버전은 콘텐츠 신고가 접수되는 즉시 `SUSPENDED`로 전환되고, 관리자가 신고를 확인하면 정지를 유지하거나 기각하면 `APPROVED`로 복원한다.
관리자는 자신의 디자인을 검수할 수 없다. 역할은 매 요청 DB의 `accounts.role='ADMIN'`을 검사한다. 회원가입으로 관리자 역할을 설정할 수 없다.

구매는 `참여 player UUID 오름차순 잠금 → 디자인 버전 잠금 → 판매 글 잠금` 순서다.
검수·가격 변경·판매 중단은 버전 잠금 후 판매 글을 변경한다. 적용도 버전 잠금을 잡는다.
결제·구매 기록·사용권·구매자 원장·제작자 원장·플랫폼 수수료 원장·중복 요청 응답을 한 DB 트랜잭션으로 처리한다.
마지막 사용권 저장 실패 시 앞선 모든 변경이 롤백된다.

구매가 = 제작자 수익 + 플랫폼 수수료.
`MARKET_FEE_BPS` 기본값은 500(5%)이며 0~10000만 허용한다. 수수료는 `floor(price*bps/10000)`이다.
가격은 1~1,000,000,000코인이다. 0코인 원장 행은 만들지 않는다.
적용된 수수료율과 금액은 구매 기록에 고정된다. 설정 변경은 과거 거래에 영향을 주지 않는다.

## API 계약

아래 거래소 경로는 모두 `/api/v1` 아래이며 GET을 포함해 세션 로그인이 필요하다.
세션 쿠키 이름은 `SEOULISLAND_SESSION`이다. 로그인 응답은 `{player:{...}}`이며 계정 ID는 `GET /api/v1/me`의 `account.id`에서 읽는다.
`GET /api/v1/auth/csrf`는 로그인 전에도 호출할 수 있고 `{headerName,token}`을 반환한다. 같은 쿠키를 유지한 채 로그인한 후 토큰을 다시 조회한다.
아래 거래소 변경 요청에는 CSRF 토큰과 `Idempotency-Key`가 필요하다. 같은 API 유형·키의 다른 입력은 409 `IDEMPOTENCY_KEY_REUSED`다.
추가 CSRF 검사 대상은 `/market/`, `/designs`, `/me/design-applications/`, `/reports`, `/admin/design-versions`, `/admin/players/`의 상태 변경 경로다. 가입·로그인·로그아웃·퀘스트·기존 생성 API에 토큰 요구를 새로 적용하지 않는다.
본문에 정의되지 않은 필드가 들어오면 400이다. 사용자·가격·판매자·성능을 구매 요청으로 제출할 수 없다.

| 메서드·경로 | 입력·결과 |
|---|---|
| GET `/design-templates` | 활성 템플릿·슬롯·서버 기능 규칙 |
| POST `/designs` | `{title,description?}` → 디자인 초안 |
| POST `/designs/{id}/versions` | multipart `templateId`, `file`(GLB) → 불변 버전·checksum |
| GET `/me/designs` | 본인 디자인과 각 버전의 검사·검수 상태 |
| GET `/me/design-drafts` | 본인 디자인 목록. 검수 상태로 필터링하지 않음 |
| POST `/designs/{id}/submit?versionId={id}` | 본문 없음. versionId 생략 시 최신 버전 제출 |
| GET `/admin/design-versions` | 관리자 검수 대기열 |
| GET `/design-versions/{id}/artifact` | 제작자·관리자 또는 사용 가능한 구매자만 GLB 다운로드 |
| POST `/market/listings` | `{designVersionId,price}` → 검수 승인된 본인 버전 판매 |
| GET `/market/listings` | `q`, `category`, `templateId`, `cursor`, `size` 검색 |
| GET `/market/listings/{id}` | 상세 + `ETag: "1"` 등 판매 글 버전 |
| PATCH `/market/listings/{id}` | `{price}` + `If-Match` → 가격 변경·버전 증가 |
| DELETE `/market/listings/{id}` | 본문 없음 + `If-Match` → 판매 중단·버전 증가 |
| POST `/market/listings/{id}/purchase` | 본문 없음 + `If-Match` → 결제·사용권 발급 |
| GET `/me/market/purchases` | 본인 구매 내역 |
| GET `/me/market/sales` | 본인 판매 내역 |
| GET `/me/market/earnings` | 판매 수·총 매출·제작자 순수익·수수료 합계 |
| GET `/me/licenses` | 본인 사용권, 버전·템플릿·현재 `usable` |
| GET `/me/design-targets` | 본인 대상 자산·서버 규칙·적용된 버전·`designUsable` |
| PUT `/me/design-applications/{targetType}/{targetId}` | `{designVersionId}` → 보유 자산에 외형 적용 |
| DELETE `/me/design-applications/{targetType}/{targetId}` | 본문 없음 → 적용 해제 |
| POST `/reports` | `{designVersionId,reason}` → 공개되거나 구매한 디자인 신고, 즉시 사용 중지, `{id,status,contentStatus}` 반환 |
| GET `/admin/content-reports` | 신고 목록 |
| POST `/admin/design-versions/{id}/moderation` | `{status,reason,reportId?}` → 승인·거절·정지·복원, 감사 기록 |
| POST `/admin/players/{playerId}/design-targets` | `{templateId}` → 관리자 전용 보유 대상 지급 |
| GET `/admin/market/metrics` | 거래 정합성·수익·성공 작업 수와 처리 시간 |

`targetType`과 `category`: `VEHICLE`, `FURNITURE`, `ACCESSORY`.
템플릿 ID: `vehicle-l1-v1`, `vehicle-l2-v1`, `vehicle-l3-v1`, `chair-v1`, `hat-v1`.
템플릿은 슬롯·버전을 포함한 정확한 ID로 비교한다. L1 외형을 L2 자동차에 적용할 수 없다.
제작자는 원본 권한으로 자신의 승인 버전을 사용할 수 있다. 타인은 해당 버전의 구매 사용권이 필요하다.

판매 상세에서 받은 ETag를 큰따옴표까지 그대로 `If-Match`에 보낸다.
가격 변경 후 예전 ETag로 결제하면 412 `PRICE_CHANGED`, 누락은 428 `IF_MATCH_REQUIRED`다.
정지·복원도 판매 글 버전을 올린다. 이미 성공한 결제의 같은 키·같은 ETag 재전송은 최초 응답을 반환한다.
다른 키로 동일 버전 구매를 시도하면 409 `ALREADY_LICENSED`다.

페이지 응답은 `{items,nextCursor}`이며 기본 size=20, 최대 100이다. 생성 시각·UUID 내림차순의 커서 페이지다.
제작자·사용권 보유자 외에는 중단·정지된 판매 상세를 조회할 수 없다.
검수 정지는 신규 구매·사용권 적용·구매자의 파일 다운로드를 막는다. 사용권과 기존 적용 기록은 보존한다.
게임 클라이언트는 재접속 시 `/me/design-targets`를 조회하고 `designUsable=false`이면 기본 외형을 표시해야 한다.
판매 중단은 `designUsable`을 바꾸지 않는다.

## 루트 MVP 4 설계와 현재 구현의 차이

[루트 MVP 4 API 설계](../../docs/api/mvp4-marketplace-api.md)는 목표 계약이다. 현재 호출 계약은 위 표와 `MarketController`이며 다음 차이를 프런트 연동 전에 해소해야 한다.

| 항목 | 현재 Backend 구현 |
|---|---|
| 등록 입력·생성 연동 | `POST /designs`는 `{title,description?}`만 받는다. `sourceAssetId` 승격 대신 별도 multipart GLB 버전을 등록한다. 기존 MVP 3 생성·저장 파이프라인과 자동 연결하지 않는다. |
| 템플릿 | 문자열 ID의 배열을 반환하고 `rules`를 포함한다. `category`·`includeRetired` 필터는 구현하지 않는다. |
| 카테고리·적용 대상 | 둘 다 `VEHICLE`, `FURNITURE`, `ACCESSORY`다. `CHARACTER`·`HOUSE` 대상은 없다. |
| 보유 대상 | 관리자 지급 `design_targets`에 적용한다. MVP 3의 실제 자동차 인스턴스나 `owned_assets`를 자동 등록·변경하지 않는다. |
| 파일 제공 | 권한 검사 후 `/design-versions/{id}/artifact`에서 GLB 바이트를 제공한다. signed preview URL API가 아니다. |
| 상태·페이지 | 판매 상태는 `ACTIVE`/`CANCELLED`, 페이지 최대 size는 100이다. 판매 중단·적용 해제는 200 JSON 응답이다. |
| 오류·버전 | 가격 변경은 412 `PRICE_CHANGED`, If-Match 누락은 428 `IF_MATCH_REQUIRED`다. 본인 구매는 409 `OWN_DESIGN`, 미승인 버전은 409 `DESIGN_NOT_APPROVED`, 사용권 부족은 403 `LICENSE_REQUIRED`다. |
| 관리자·운영 | 매 요청 ACTIVE ADMIN 역할을 DB에서 검사한다. 최근 재인증, 거래소 kill switch, 사용권별 enforcement 상태는 구현하지 않았다. |

S15P31B206-82는 `design_targets`의 최근 적용 외형을 실제 자동차·캐릭터 모자·윗옷·내 집 의자 렌더러에 연결한다. 자동차의 기존 성능·좌석·충돌 템플릿은 유지한다. `vehicle_instances`와 대상 모델 통합, 가구 자유 배치·앉기는 후속 범위다.

## 파일과 생성 경계

GLB 원본은 PostgreSQL BYTEA에 저장하며 공개 정적 경로에 쓰지 않는다. 최대 10MiB, SHA-256 checksum을 서버가 계산한다.
첫 버전의 템플릿에서 디자인 카테고리를 정하며, 이후 버전도 같은 카테고리여야 한다.
GLB 2.0 헤더·청크·내장 BIN·참조 범위·POSITION 실수값·템플릿 경계를 검사한다.
외부 URI, 확장, 스킨, 애니메이션, 임의 노드 변환을 거절한다. 정점은 최대 20만, 노드는 최대 500, 메시 최대 100이다. 노드 인스턴스를 합산한 draw 정점 수는 최대 60만이며 같은 scene의 루트 중복도 거절한다.
내장 이미지는 PNG/JPEG, 가로·세로 최대 4096, 총 16,777,216픽셀만 허용한다. 파일명과 MIME 선언을 신뢰하지 않는다.
업로드 전에 생성 파이프라인에서 좌표·원점·크기를 보정해야 하며, 맞지 않으면 422다. 실패를 기본 디자인 성공으로 바꾸지 않는다.

`scanStatus=PASSED`는 위 GLB 구조 검사 통과를 뜻한다. **백신 검사나 전체 Khronos 적합성 검증을 뜻하지 않는다.**
외형 품질·저작권·콘텐츠와 렌더러 호환은 관리자가 격리된 검수 환경에서 확인한 후 승인해야 한다.
main의 이미지 업로드·생성 worker·오브젝트 스토리지는 거래소 GLB 등록 경로와 자동 연결하지 않았다. 거래소용 AI/OSS 생성·백신 연동도 후속 범위다.
등록 실패 파일은 저장하지 않는다. 승인/구매한 버전과 거래 원장은 삭제 API를 제공하지 않는다.

## 실행·검토

새 DB에는 main `88a4ec2`의 V1~V9와 거래소 V10을 순서대로 적용한다. 같은 V1~V9 이력을 가진 최신 main DB는 V10 추가 대상이다.
이전 원본 구현의 V1~V4가 적용된 DB는 이름이 같아도 현재 migration history와 호환되지 않는다. 해당 DB를 재사용하거나 `repair`·`clean`·history 수동 변경으로 맞추지 않는다. 원본 DB·볼륨을 보존하고 새 별도 DB를 사용한다.
수동 실행은 새 DB의 `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`를 명시한 후 빌드·실행한다. 기본 Compose DB에 이전 이력이 있는 상태로 `Start-Local.ps1`을 실행하지 않는다. 자세한 명령은 [Backend README](../README.md)를 참고한다.
관리자 계정은 운영자가 신뢰할 수 있는 DB 운영 경로로 승격한다. 자동 관리자 생성·공개 승격 API는 없다.
대상 자산 지급은 관리 API이며, 향후 자동차 구매·가구 구매 기능에서 같은 보유 자산 모델로 연결할 수 있다.

```powershell
$env:JAVA_HOME = "$env:USERPROFILE/.jdks/jbr-21.0.11"
$env:GRADLE_USER_HOME = "$PWD/.gradle"
.\gradlew.bat test postgresTest --console=plain
```

HTTP 통합 테스트는 다섯 템플릿, 재로그인 후 복원, 판매 취소 후 사용권 유지, 가격 변경,
중복 결제·상호 구매 동시성, 파일 거절, 검수 우회·권한·호환성 차단, 수수료와 마지막 단계 롤백을 검증한다.

`test`와 `postgresTest`의 DB 통합 테스트는 `PostgresInitializer`가 띄운 PostgreSQL 16 Testcontainers를 사용한다. Docker가 필요하며 개발 DB나 수동 생성한 `seoulisland_test`에 접속하지 않는다. JVM마다 새 DB에서 Flyway 전체 이력을 적용한다.
PostgreSQL 검증에는 V9→V10 기존 데이터 보존, V4→V5 배치 변경 보존, 가격 변경·정지와 결제의 경합, 서버 컨텍스트 재기동 후 JDBC 세션 복원이 포함된다.
2026-10-20, main `88a4ec2`를 포함한 기능 커밋 `dedea05`에서 `test postgresTest bootJar --console=plain`을 실행했다.
일반 테스트 **183개**, PostgreSQL 테스트 **21개**, 합계 **204개**가 통과했고 실패·오류·건너뜀은 0이다. Java 21·PostgreSQL 16 Testcontainers를 사용했으며 로컬 AI worker 자동 실행은 껐다.
분리한 DB 기반 브랜치는 독립 컴파일, 등록·검수 브랜치는 독립 컴파일과 GLB 4개 테스트, 구매·정산 브랜치는 독립 컴파일에 통과했다.
별도 DB `seoulisland_market_mr1020`와 8081 서버에서 `Review-Market.ps1 -Step All` 및 서버 재시작 후 `-Step Verify`가 통과했다.
직접 SQL 조회로 구매 100·제작자 수익 95·수수료 5, 구매자/제작자 원장 -100/+95, 사용권·적용 각 1건과 Flyway V1~V10 성공을 확인했다.
기존 8080 서버와 이전 DB는 보존했다. GitLab CI 결과는 로컬 실행 결과와 별개이며, 현재 저장소는 `CI_ENABLED=true`일 때만 파이프라인을 생성한다.
이전 후보의 통과 기록과 JAR 해시는 현재 후보의 검증 증거로 사용하지 않는다.
리포트: `build/reports/tests/test/index.html`, `build/reports/tests/postgresTest/index.html`.

브라우저에서 실제 3D 렌더링·차량 주행·가구 앉기·모자 장착은 이번 백엔드 테스트의 증거가 아니다.
집 외형 기술 테스트와 AI 생성 파이프라인 통합을 완료하기 전에는 전체 MVP 4 Go를 선언할 수 없다.

`/admin/market/metrics`의 `inconsistentTrades`는 구매자/제작자/수수료 원장 및 사용권을 대조한다.
처리 시간은 완료된 DB 작업의 트랜잭션 구간 통계다. 실패율·3D 생성 완료율·브라우저 적용률과 전체 요청 지연은 외부 관측 연동이 필요하다.

다음 검토 행동: 세 계정(제작자·구매자·관리자)으로 의자 GLB 하나를 등록·검수·구매·적용하고,
구매자 재로그인 후 `/me/design-targets`와 양쪽 `/me/wallet`을 비교한다.

## 운영 시 기억할 점

Windows에서는 시스템 기본 Java 17 대신 `.jdks/jbr-21.0.11`을 지정한다.
Gradle의 로컬 데몬과 PostgreSQL/Docker 접속은 실행 환경의 로컬 통신 권한이 필요하다.
배치 마이그레이션 테스트는 V4→V5로 고정하고 거래소 추가는 별도 V9→V10 테스트로 검증한다.
임시 스키마 마이그레이션 테스트는 `finally`에서 JDBC 연결의 원래 스키마를 복원해야 한다.
복원 없이 커넥션 풀로 반환하면 다음 HTTP 세션·회원 요청이 삭제된 스키마를 조회할 수 있다.
