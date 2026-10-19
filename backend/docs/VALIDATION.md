# MVP 2 검증 기록

검증일: 2026-10-19 (한국 시간)

이 문서는 최초 구현 및 발행 전 검증의 이력입니다. 아래 실행 결과·작업 범위·미수행 사항은
당시 시점의 기록이며, 이후 커밋·컨벤션 수정·MR 발행 상태와 최신 검증 결과는 각 MR 본문에서 확인합니다.

## 실행 환경

- Java 21.0.11, Spring Boot 4.0.8, Gradle Wrapper 9.1.0.
- Docker `postgres:16`, 컨테이너 안 실제 버전 PostgreSQL 16.15.
- 로컬 개발 DB `seoulisland`, 별도 통합 테스트 DB `seoulisland_test`.
- Flyway V1 스키마 + V2 과일·NPC·퀘스트 데이터 적용, Hibernate `validate` 통과.
- 백엔드는 `http://localhost:8080`, DB는 `127.0.0.1:5432`.
- DB named volume `seoulisland-postgres-data`, 컨테이너 상태 `healthy` 확인.
- 최종 실행 jar SHA-256: `23D4BF08B6E8FC1FA0A810C6939C1793C536717D935CC7F2EAEEE2750EB409E8`.

## 자동 테스트

최종 코드에서 실행:

```powershell
.\gradlew.bat test postgresTest --rerun-tasks --console=plain
```

최초 빌드는 `test postgresTest bootJar`로 완료했다. 이후 명세 대조 과정에서는 위 명령으로 캐시 없이 재실행했다.
최신 결과: **BUILD SUCCESSFUL**, 총 **24개 통과**, 실패·오류 0.

| 테스트 | 개수 | 결과 |
|---|---:|---|
| 기존 주민·기록 API | 7 | 통과 |
| 기존 상점 API | 6 | 통과 |
| 기존 WebSocket | 4 | 통과 |
| 신규 PostgreSQL·실제 HTTP 통합 시나리오 | 7 | 통과 |

기존 테스트는 테스트 프로필에서만 데모 경로를 허용한다. 로컬 기본 프로필은 데모 경로를 차단한다.

신규 시나리오에서 확인한 것:

- 회원가입·BCrypt 비밀번호 해시 저장·실제 HTTP 쿠키 로그인·세션 ID 교체.
- 과일 9개인 경우 422, 10개인 경우 `READY_TO_CLAIM`.
- 전달 시 과일 10개 차감, 100코인 지급, 아이템 원장 11건·코인 원장 1건.
- 같은 키 재시도는 JSON 결과가 동일, 다른 키로 이미 청구한 기록 재청구 시 409.
- 같은 키로 다른 대상 요청 시 409, 키 누락·잘못된 키·알 수 없는 필드·보상값 제출 시 400.
- 동일 스폰 회차 재수집 시 409, 수집 속도 제한 429, 타인 퀘스트 접근은 404.
- 로그아웃 후 401, 재로그인 후 잔액·퀘스트 복원.
- 반복 수락은 새 UUID·2번째 시도 기록 생성. 테스트 회차를 과거로 조정한 fixture에서 두 번째 보상 후 200코인.
- 두 보상 기록을 size=1 커서 페이지로 조회했을 때 중복·누락 없음.
- 서로 다른 키 8개로 동시 청구: 201은 1건, 나머지는 409. 실제 코인 원장은 1건.
- 같은 키 8개로 동시 청구: 모든 요청이 저장된 성공 응답을 받고, 실제 코인 원장은 1건.
- 실제 HTTP 8개 동시 수락: 진행 기록 1건. 8개 동시 동일 과일 수집: 과일 증가·수집 원장 1건.
- 실제 HTTP 8개 동시 보상 청구: 성공 1건·중복 거절 7건. 성공한 키로 동시 재전송하면 동일 응답, 추가 지급 없음.
- HTTP 쿠키의 HttpOnly·SameSite=Lax, 브라우저 CORS 사전 요청·쿠키 허용, 퀘스트 목록·스폰 조회 검증.
- MR 검토에서 보완한 지갑 `REPEATABLE_READ`와 동시 보상 도중 지갑 조회 25회의 잔액·원장 합계 일치 검증.
- 기본 프로필의 기존 `/api/games` 차단(403)도 검증했다. 이는 기존 프론트 호환성이 유지된다는 뜻이 아니다.
- 지급 단계에서 DB 숫자 범위 오류를 유도했을 때 과일 차감·업무 작업까지 전체 롤백. 테스트 잔액 수정 후 같은 키 재시도 성공.
- CSRF 없는 변경 요청은 403, 잘못된 비밀번호는 401, 5개 계정의 플레이어 ID·데이터 분리.

## 실제 로컬 서버 검증

Mock 요청이 아닌 실행 중인 서버에 PowerShell HttpClient로 요청했다.

```powershell
.\scripts\Smoke-Test.ps1
.\scripts\Smoke-Test.ps1 -VerifySaved
```

회원가입 → 로그인 → 수락 → 과일 9개 보상 거절 → 10개 보상 성공 → 로그아웃·재로그인 복원을 확인했다.
테스트 서버의 같은 세션 쿠키로 다음 재시작 후에도 아래 결과가 유지됨을 확인했다.

1. `docker compose ... restart postgres`로 PostgreSQL 재시작.
2. 백엔드 Java 프로세스 종료 후 새 프로세스로 기동.
3. `docker compose ... down` 후 `up -d --wait`로 **컨테이너 재생성**, 볼륨 유지.

관찰 결과:

- 이전과 같은 플레이어 ID로 세션 인증 성공.
- `coinBalance=100`, 과일 보유량 0, 퀘스트 상태 `CLAIMED`.
- 보상 원장 1건 유지.
- 재시작 이전의 키로 보상 재요청 시 같은 `operationId` 반환.
- 다른 키로 청구 시 409, 추가 코인 지급 없음.
- 최종 실행 서버에서 SQL 직접 조회: `coin_balance=100`, `fruit_quantity=0`, `coin_ledger_count=1`, `item_ledger_count=11`.

## 검증 도중 수정한 사항

- 초기 MockMvc 테스트는 JDBC 세션을 MockHttpSession으로 이어 쓰지 못해 CSRF 403이 발생했다.
  새 API 통합 테스트를 실제 서버·HTTP CookieManager로 전환해, 실제 세션 저장 경로를 검증했다.
- 기존 랭킹 테스트에서 주민 1명의 첫 기록이 간헐적으로 2등이 되는 현상을 확인했다.
  Java/DB 시각 정밀도가 달라도 자기 자신을 앞선 기록으로 집계하지 않도록 쿼리에서 본인 기록 ID를 제외했다.
- 실행 중인 jar를 재빌드하면 해당 프로세스의 클래스 로딩이 깨질 수 있어,
  최종 서버는 빌드 결과를 `.runtime/server.jar`에 복사한 뒤 실행했다. 개발용 `Start-Local.ps1`는 `bootRun`을 사용한다.

## 파일 범위와 남은 작업

- 구현·설정·테스트·설명서는 `backend` 안에서 변경했다.
- 최초 구현 단계의 범위 예외는 사용자가 별도로 요청한 `docs/convention/MR_CONVENTION.md` 생성이었다.
  이후 사용자 요청으로 Git·Jira·MR 컨벤션을 `main` 대상 흐름으로 통일했으며 별도 문서 MR에서 다룬다.
- `frontend`, `shared`, 루트 Compose·README는 수정하지 않았다.
- 기존 H2 데모 데이터의 자동 이전은 하지 않는다. 새 PostgreSQL 계정·퀘스트 데이터와 분리되어 있다.
- NPC 대화 UI, 3D 지형과 좌표 일치, 캐릭터 거리 기반 수집 판정은 미검증이다.
- OAuth·EC2 배포·외부 브라우저 프론트 연동은 이번 범위에 포함하지 않는다.
- 최초 검증 당시에는 커밋·푸시·실제 MR 생성을 수행하지 않았다. 이후 발행 상태는 각 MR을 기준으로 확인한다.

실행 방법과 오류 해결은 `../README.md`, 선택한 설계 규칙은 `MVP2_DESIGN.md`에서 확인할 수 있다.
명세의 항목별 대조와 차이점은 `SPEC_AUDIT.md`에 기록했다.

## 프론트 연결 후 검증

S15P31B206-52의 V3·프론트 연결 후 테스트 결과와 재시작·브라우저 검증은 [FRONTEND_VALIDATION.md](FRONTEND_VALIDATION.md)에 기록한다. 최신 화면 검토 순서는 [FRONTEND_REVIEW.md](FRONTEND_REVIEW.md)를 참고한다.
