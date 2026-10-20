# MVP 3 오류 기록

- 대상: `docs/mvp3/IMPLEMENTATION_CHECKLIST.md` 1~7단계
- 기록 대상: **예상하지 못한** 빌드 실패, 테스트 실패, 예외, 데이터 불일치, 보안 문제
- 기록 제외: 설계된 음수 테스트 결과(400·403·404·409·422·429 등 정상 거부)
- 금지: 비밀번호·토큰·DB 접속 정보·개인정보를 본 문서에 적지 않는다. 값 대신 **환경 변수 이름**만 적는다.

## 기록 형식

```
## ERR-날짜-순번: 오류 제목

- 단계:
- 발생 시각:
- 심각도: P0 / P1 / P2 / P3
- 발생 명령 또는 요청:
- 기대 결과:
- 실제 결과:
- 원인:
- 수정 내용:
- 검증 방법:
- 상태: OPEN / RESOLVED / DEFERRED
- 관련 커밋 또는 PR:
```

심각도 기준
- **P0**: 데이터 손실·보안 사고·결제 오류. 즉시 중단하고 수정.
- **P1**: 단계 진행 불가. 해당 단계 MR 차단.
- **P2**: 우회 가능하지만 품질 저하. 단계 내 수정 권장.
- **P3**: 개선 과제. 다음 단계로 이월 가능.

---

## 요약

| ID | 제목 | 단계 | 심각도 | 상태 |
|---|---|---|---|---|
| ERR-20261019-001 | MVP2 백엔드 기반 부재로 MVP3 선행 조건 미충족 | 1 | P1 | RESOLVED |
| ERR-20261019-002 | CI 파이프라인 정의 파일 없음 | 1 | P2 | RESOLVED |
| ERR-20261019-003 | MR 생성·병합 자동화 수단 없음 | 전체 | P1 | OPEN |
| ERR-20261019-004 | Hunyuan3D-2mv 가중치·런타임 미설치 | 4 | P2 | DEFERRED |
| ERR-20261019-005 | Spring Boot 4 가 `context.initializer.classes` 를 적용하지 않음 | 1 | P1 | RESOLVED |
| ERR-20261019-006 | 로그인 500 — 세션 `principal_name` 길이 초과 | 1 | **P0** | RESOLVED |
| ERR-20261019-007 | Testcontainers 2.x 모듈 이름 변경 + 기동 제한시간 부족 | 1 | P1 | RESOLVED |
| ERR-20261019-008 | Boot 4 모듈 분리로 Flyway·Session 자동 설정 누락 | 1 | P1 | RESOLVED |
| ERR-20261019-009 | MinIO 이미지를 공개 레지스트리에서 받을 수 없음 | 1 | P2 | RESOLVED |
| ERR-20261019-010 | 새 인증 테스트의 닉네임 충돌로 2건 실패 | 1 | P2 | RESOLVED |
| ERR-20261019-011 | 작업 중 브랜치가 바뀌어 빈 MR 이 생성됨 | 1 | P1 | RESOLVED |
| ERR-20261019-012 | 스케줄러 자기호출로 임대 회수가 커밋되지 않음 | 4 | P1 | RESOLVED |
| ERR-20261019-013 | 내 자산 목록이 트랜잭션 밖 지연 로딩으로 500 | 6 | P1 | RESOLVED |
| ERR-20261019-014 | 마이그레이션 개수를 손으로 적은 테스트가 V5 추가에 깨짐 | 7 | P3 | RESOLVED |
| ERR-20261019-015 | 빈도 제한 테스트가 자기 로그인 요청에 막힘 | 7 | P3 | RESOLVED |
| ERR-20261019-016 | 테스트가 보낸 한글 헤더 값을 JDK HttpClient 가 거부 | 7 | P3 | RESOLVED |
| ERR-20261019-017 | 스토리지 장애가 500 으로 나가 재시도 가능함을 못 알림 | 7 | P2 | RESOLVED |
| ERR-20261019-018 | s3mock 재기동 후 버킷이 사라져 업로드가 404 | 7 | P4 | RESOLVED |
| ERR-20261019-019 | MR !32 가 대상 브랜치(main) 때문에 충돌로 막힘 | 8 | P2 | RESOLVED |
| ERR-20261019-020 | !40 이 Draft 라 스택된 MR 7개가 전부 병합 대기 | 병합 | P2 | RESOLVED |
| ERR-20261019-021 | CI 러너가 0대라 파이프라인이 영원히 멈춤 | 병합 | P2 | OPEN |

---

## ERR-20261019-001: MVP2 백엔드 기반 부재로 MVP3 선행 조건 미충족

- 단계: 1단계 (시작 전 점검)
- 발생 시각: 2026-10-19 (사전 조사)
- 심각도: P1
- 발생 명령 또는 요청:
  ```
  git ls-tree -r --name-only origin/main -- backend/src
  git diff --stat origin/develop...origin/main
  git diff --stat origin/develop...origin/feat/drive-car
  grep -ri "security|jwt|principal|HttpSession|/api/v1" backend/src
  ```
- 기대 결과: `docs/erd-api-design.md` §15 "MVP 2 구현 순서"가 끝나 있어야 함. 즉 PostgreSQL + Flyway + 인증(`accounts`/`auth_identities`/`players`) + 코인 원장(`coin_transactions`) + 멱등성(`business_operations`)이 백엔드에 존재해야 MVP3 `save` 트랜잭션과 소유권 검사를 구현할 수 있다.
- 실제 결과: 백엔드에 해당 구현이 **전무**했다.
  - `backend/build.gradle`에 PostgreSQL 드라이버·Flyway·Spring Security·Spring Session 의존성 없음.
  - `application.yml`은 H2 파일(local)·MySQL(prod), `ddl-auto: update`.
  - `db/migration` 디렉터리 없음. `/api/v1` 매핑 0개. 인증 필터·세션 없음.
  - `origin/main`(`a636bf9`)과 `origin/feat/drive-car`(`d97cb13`)의 변경은 **전부 `frontend/` 하위**였다.
  - 반대로 `frontend/src/api/authApi.js`는 이미 `/api/v1/auth/*`를 호출하고 있었다 → 프론트만 선행된 상태.
- 원인: MVP2가 프론트(로그인 화면·가방·퀘스트 수첩)만 병합되고 백엔드 구현이 진행되지 않았다. MVP3 설계는 MVP2 백엔드를 전제한다(`docs/mvp.md:1025-1029`).
- 수정 내용: 1단계 범위를 넓혀 **MVP3 가 실제로 의존하는 MVP2 기반만** 함께 구현했다.
  - 포함: `accounts`, `auth_identities`, `players`(UUID), `business_operations`, `coin_transactions`, `item_definitions`, `content_versions`, `worlds`, 세션 인증(`/api/v1/auth/*`, `/api/v1/me`), 공통 오류 형식.
  - 제외(이번 범위 아님): 퀘스트(`quest_definitions`/`quest_runs`), 인벤토리(`inventory_stacks`/`item_transactions`), 수집(`collectible_spawns`/`player_collect_events`).
  - 레거시 `/api` 데모(`player`,`player_item`,`game_record`,`island`)는 삭제하지 않고 `V3__legacy_demo.sql`로 같은 PostgreSQL 스키마에 이관했다.
- 검증 방법: `gradlew.bat test` 39/39 통과(기존 17개 포함). 실제 기동 후 `/api/v1/auth/signup → login → me → logout` 성공, 레거시 `/api/players` 동작 유지. `SMOKE_TEST.md` 1단계 참고.
- 상태: RESOLVED
- 관련 커밋 또는 PR: `feat/mvp3-db-storage-foundation` (1단계 MR)

---

## ERR-20261019-002: CI 파이프라인 정의 파일 없음

- 단계: 1단계 (시작 전 점검)
- 발생 시각: 2026-10-19 (사전 조사)
- 심각도: P2
- 발생 명령 또는 요청: `ls -a`, `cat .gitlab-ci.yml`, `ls -a .gitlab`
- 기대 결과: 작업 지시서 "PR/CI/병합" 절차가 CI 결과 확인을 요구하므로 파이프라인 정의가 있어야 한다.
- 실제 결과: `.gitlab-ci.yml` 없음. `.gitlab/` 디렉터리도 없어 MR 템플릿(`GIT_CONVENTION.md` 부록 A가 참조)도 부재.
- 원인: 저장소에 CI가 한 번도 구성되지 않았다.
- 수정 내용: `.gitlab-ci.yml`(backend `classes/testClasses` → `test`, JUnit 리포트 수집)과 `.gitlab/merge_request_templates/Default.md`를 추가했다. 통합 테스트가 Testcontainers 를 쓰므로 `docker:27-dind` 서비스를 붙였다.
- 검증 방법: 로컬에서 같은 명령(`gradlew.bat classes testClasses`, `gradlew.bat test`)이 통과함을 확인. **GitLab Runner 에서의 실제 실행 결과는 push 이후 확인이 필요하다** — ERR-003 참고.
- 상태: RESOLVED (로컬 기준). Runner 실행 확인은 ERR-003 에 종속.
- 관련 커밋 또는 PR: `feat/mvp3-db-storage-foundation` (1단계 MR)

---

## ERR-20261019-003: MR 생성·병합 자동화 수단 없음

- 단계: 전체 (PR/CI/병합)
- 발생 시각: 2026-10-19 (사전 조사)
- 심각도: P1
- 발생 명령 또는 요청:
  ```
  glab --version          # command not found
  gh --version            # command not found
  printenv GITLAB_TOKEN GL_TOKEN GITLAB_PRIVATE_TOKEN   # 모두 미설정
  git config --get credential.helper   # manager
  git push --dry-run origin HEAD       # Everything up-to-date (인증 통과)
  ```
- 기대 결과: 각 단계 종료 시 MR 생성 → CI 확인 → 병합까지 수행.
- 실제 결과:
  - `git push`는 Windows Credential Manager 자격 증명으로 **가능**.
  - GitLab API 토큰과 CLI가 없어 **MR 병합은 불가능**.
  - MR 생성은 `git push -o merge_request.create ...` push option 으로 가능.
- 원인: 실행 환경에 GitLab API 자격 증명이 제공되지 않았다.
- 수정 내용: 각 단계에서 규칙에 맞게 커밋하고 push option 으로 MR 을 만든 뒤, **MR URL 과 현재 상태를 보고한다. 병합을 성공으로 가정하지 않는다.** 사용자에게 필요한 조치(리뷰 승인·병합)를 정확히 전달한다.
- 검증 방법: push 출력의 MR URL 확인.
- 1단계 실측 결과:
  - `git push -o merge_request.create -o merge_request.target=develop ...` → MR 생성 **성공**
    - https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/40
  - CI 상태 조회 시도 (익명): `GET /api/v4/projects/s15-final%2FS15P31B206/pipelines` → `404`,
    MR 웹 페이지 → `302`(로그인 리다이렉트). **파이프라인 결과를 확인할 수 없다.**
  - 따라서 1단계의 "CI 결과 확인"·"병합" 항목은 체크하지 않았다.
- 사용자에게 필요한 조치:
  1. https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/40 에서 파이프라인 결과 확인 (Runner 가 없으면 `.gitlab-ci.yml` 의 `backend-test` 잡이 Docker 를 요구함 — ERR-002 참고)
  2. 리뷰 승인 후 `develop` 으로 병합
  3. 병합 완료를 알려 주면 `develop` 최신화 후 2단계를 시작한다
- 상태: OPEN — 사용자 조치 필요
- 관련 커밋 또는 PR: `7292dd5` / https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/40

---

## ERR-20261019-004: Hunyuan3D-2mv 가중치·런타임 미설치

- 단계: 4단계 (선기록)
- 발생 시각: 2026-10-19 (사전 조사)
- 심각도: P2
- 발생 명령 또는 요청:
  ```
  nvidia-smi --query-gpu=name,memory.total --format=csv
  printenv HF_HOME                # D:\hf-cache
  ls D:/hf-cache/hub              # Qwen2.5 / faster-whisper / wav2vec2 만 존재
  ls C:/Users/jngbn/Downloads/3-design/tools/hunyuan-local
  ```
- 기대 결과: 4단계 스모크 "실제 이미지 1장으로 GLB 생성"을 수행하려면 `tencent/Hunyuan3D-2mv`(`hunyuan3d-dit-v2-mv-turbo`) 가중치, `Hunyuan3D-2` 저장소 체크아웃(`hy3dgen`), CUDA PyTorch venv 가 필요하다.
- 실제 결과: GPU 는 있다(NVIDIA GeForce RTX 4060, 8188 MiB). 그러나 `D:\hf-cache\hub` 에 Hunyuan 계열 모델이 없고, `3-design` 에 `local-ai/`(체크아웃·venv)가 없다. `setup.ts` 가 아직 실행되지 않은 상태다.
- 원인: 참고 프로젝트의 1회성 설치(저장소 clone + CUDA torch 설치 + 가중치 prefetch, 수 GB)가 수행되지 않았다.
- 수정 내용: 4단계에서 Worker 계약 테스트와 fake provider 테스트를 완성하고, 실제 Hunyuan 실행 경로는 `3-design` 에서 이식해 코드로 제공한다. 설치 절차는 `ai-worker/README.md` 에 적는다.
- 검증 방법: fake provider 기반 계약 테스트. **실제 생성은 가중치 설치 전까지 성공으로 표시하지 않는다 (환경 제약).**
- 상태: DEFERRED — 4단계에서 처리
- 관련 커밋 또는 PR: 4단계 MR

---

## ERR-20261019-005: Spring Boot 4 가 `context.initializer.classes` 를 적용하지 않음

- 단계: 1단계 (검증)
- 발생 시각: 2026-10-19 18:37
- 심각도: P1
- 발생 명령 또는 요청: `cd backend && gradlew.bat test --console=plain`
- 기대 결과: `application-test.yml` 의 `context.initializer.classes` 로 등록한 `PostgresInitializer` 가 Testcontainers DB 접속 정보를 주입해 테스트 컨텍스트가 뜬다.
- 실제 결과: 33개 테스트 전부 실패.
  ```
  Unable to determine Dialect without JDBC metadata
  (please set 'jakarta.persistence.jdbc.url' ...)
  ```
  실패 메시지의 `WebMergedContextConfiguration` 에 `contextInitializerClasses = []` 로 찍혀 initializer 가 전혀 적용되지 않았음이 드러났다.
- 원인: Spring Boot 4 의 `@SpringBootTest` 컨텍스트 로더가 `context.initializer.classes` 속성(= `DelegatingApplicationContextInitializer` 경로)을 반영하지 않는다. 속성 기반 등록은 `SpringApplication` 기동 경로에서만 동작한다.
- 수정 내용: 속성 등록을 버리고 테스트 클래스마다 명시적으로 등록했다.
  `@ContextConfiguration(initializers = PostgresInitializer.class)` — `SeoulIslandApiTest`, `ShopApiTest`, `IslandSocketTest`, `MigrationAndConstraintTest`, `AuthFlowTest`. `application-test.yml` 의 `context:` 블록은 제거했다.
- 검증 방법: 같은 명령 재실행 → 컨테이너 기동 로그(`tc.postgres:16 -- Container is started`)와 컨텍스트 기동 확인. 최종 39/39 통과.
- 상태: RESOLVED
- 관련 커밋 또는 PR: `feat/mvp3-db-storage-foundation`

---

## ERR-20261019-006: 로그인 500 — 세션 `principal_name` 길이 초과

- 단계: 1단계 (스모크 테스트)
- 발생 시각: 2026-10-19 18:55
- 심각도: **P0** (인증이 완전히 동작하지 않음 → 모든 소유권 검사가 무의미)
- 발생 명령 또는 요청:
  ```
  curl -X POST -H "Content-Type: application/json" \
       -d '{"loginId":"...","password":"..."}' http://localhost:18080/api/v1/auth/login
  ```
- 기대 결과: `200 OK` + 세션 쿠키 발급, 이후 `GET /api/v1/me` 가 `200`.
- 실제 결과: `500 {"code":"INTERNAL_ERROR", ...}`. 서버 로그:
  ```
  DataIntegrityViolationException: PreparedStatementCallback;
  SQL [INSERT INTO SPRING_SESSION (PRI...];
  ERROR: value too long for type character varying(100)
  ```
  가입(`signup`)은 201 로 성공했으나 로그인 시 세션 저장에서 실패했다.
- 원인: `PlayerPrincipal` 이 `UsernamePasswordAuthenticationToken` 의 principal 로 들어가는데, `UserDetails` 도 `Principal` 도 아닌 평범한 record 였다. `AbstractAuthenticationToken.getName()` 은 이때 `principal.toString()` 을 돌려주므로 레코드 전체 문자열(`PlayerPrincipal[accountId=..., playerId=..., nickname=...]`, 100자 초과)이 Spring Session 의 `spring_session.principal_name VARCHAR(100)` 에 들어가 깨졌다.
  표면적으로는 "길이 제한"이지만 실제 문제는 **세션 인덱스에 식별자가 아니라 객체 덤프가 들어간 것**이다.
- 수정 내용: `PlayerPrincipal` 이 `org.springframework.security.core.AuthenticatedPrincipal` 을 구현하고 `getName()` 이 `playerId.toString()`(36자)을 돌려주게 했다. 닉네임은 사용자가 바꿀 수 있어 식별자로 쓰지 않는다. 컬럼 폭은 Spring Session 표준이므로 넓히지 않았다.
- 검증 방법:
  1. 재기동 후 `login → me → logout → me` 수동 확인: `200 / 200 / 204 / 401`.
  2. DB 확인: `SELECT principal_name, length(principal_name) FROM spring_session;` → playerId UUID, 길이 36.
  3. **회귀 테스트 추가**: `AuthFlowTest`(`@SpringBootTest(webEnvironment = RANDOM_PORT)` + JDK HttpClient). MockMvc 로는 Spring Session JDBC 저장 경로를 타지 않아 잡히지 않으므로 실제 서블릿 스택을 쓴다. 세션 행이 `principal_name = playerId` 로 1건 저장되는지 직접 확인한다.
- 상태: RESOLVED
- 관련 커밋 또는 PR: `feat/mvp3-db-storage-foundation`

---

## ERR-20261019-007: Testcontainers 2.x 모듈 이름 변경 + 기동 제한시간 부족

- 단계: 1단계 (검증)
- 발생 시각: 2026-10-19 18:30 ~ 18:45
- 심각도: P1
- 발생 명령 또는 요청: `gradlew.bat dependencies --configuration testCompileClasspath`, `gradlew.bat test`
- 기대 결과: Testcontainers 로 빈 PostgreSQL 을 띄워 테스트한다.
- 실제 결과: 두 단계로 실패했다.
  1. `org.testcontainers:junit-jupiter FAILED`, `org.testcontainers:postgresql FAILED` — 의존성 해석 실패.
     `testcontainers-bom:1.21.3` 을 쓰면 해석은 되지만 코어가 `1.21.3 -> 2.0.5` 로 덮여 버전이 어긋났다(Boot 4 BOM 이 코어를 2.0.5 로 관리).
  2. 2.0.5 로 맞춘 뒤 테스트 실행 시:
     ```
     ContainerLaunchException: Timed out waiting for log output matching
     '.*database system is ready to accept connections.*\s'
     ```
- 원인:
  1. Testcontainers 2.x 에서 모듈 artifactId 가 `testcontainers-junit-jupiter`, `testcontainers-postgresql` 로 바뀌었고 컨테이너 클래스도 `org.testcontainers.postgresql.PostgreSQLContainer` 로 옮겨졌다.
  2. 이 PC 의 Docker 가 느려 `postgres:16` 의 initdb 포함 준비 시간이 **실측 91초**였다. Testcontainers 기본 기동 제한시간 60초로는 부족했다.
     ```
     docker run -d --name tc-probe2 ... postgres:16   →  ready(x2) after 91s
     ```
- 수정 내용:
  - `build.gradle`: `testcontainers-bom:2.0.5` + `testcontainers-junit-jupiter` + `testcontainers-postgresql`.
  - `PostgresInitializer`: 이미지를 compose 와 같은 `postgres:16` 으로 맞추고 `withStartupTimeout(Duration.ofMinutes(5))` 적용. 근거 수치를 주석에 남김.
- 검증 방법: `gradlew.bat test` 재실행 → `tc.postgres:16 -- Container is started` 후 전 테스트 통과.
- 상태: RESOLVED
- 관련 커밋 또는 PR: `feat/mvp3-db-storage-foundation`

---

## ERR-20261019-008: Boot 4 모듈 분리로 Flyway·Session 자동 설정 누락

- 단계: 1단계 (검증)
- 발생 시각: 2026-10-19 18:45
- 심각도: P1
- 발생 명령 또는 요청: `gradlew.bat test --tests *MigrationAndConstraintTest -i`
- 기대 결과: 기동 시 Flyway 가 `V1~V4` 를 적용한 뒤 Hibernate `validate` 가 통과한다.
- 실제 결과:
  ```
  SchemaManagementException: Schema validation: missing table [accounts]
  ```
  기동 로그에 Flyway 관련 줄이 **한 줄도** 없었다. 마이그레이션이 아예 실행되지 않았다.
- 원인: Spring Boot 4 는 자동 설정을 기능별 모듈로 쪼갰다. `org.flywaydb:flyway-core` 만 넣으면 라이브러리는 있지만 Boot 의 `FlywayAutoConfiguration` 이 클래스패스에 없어 동작하지 않는다. `spring-session-jdbc` 도 같은 문제를 갖는다.
- 수정 내용: `build.gradle` 에서 starter 로 교체했다.
  - `org.flywaydb:flyway-core` → `org.springframework.boot:spring-boot-starter-flyway`
  - `org.springframework.session:spring-session-jdbc` → `org.springframework.boot:spring-boot-starter-session-jdbc`
- 검증 방법: 기동 로그에서 `Migrating schema "public" to version "1 - foundation"` ~ `Successfully applied 4 migrations` 확인. `SELECT count(*) FROM flyway_schema_history` → 4. 전 테스트 통과.
- 상태: RESOLVED
- 관련 커밋 또는 PR: `feat/mvp3-db-storage-foundation`

---

## ERR-20261019-009: MinIO 이미지를 공개 레지스트리에서 받을 수 없음

- 단계: 1단계 (스모크 테스트)
- 발생 시각: 2026-10-19 18:49
- 심각도: P2
- 발생 명령 또는 요청: `docker compose up -d`
- 기대 결과: compose 의 MinIO 가 떠서 S3 호환 Object Storage 와 버킷이 준비된다.
- 실제 결과:
  ```
  Error response from daemon: pull access denied for minio/mc,
  repository does not exist or may require 'docker login'
  ```
  `minio/minio:latest`, `quay.io/minio/minio:latest`(401), `quay.io/minio/mc:latest`(401) 모두 익명으로 받을 수 없었다. `postgres:16` 은 같은 환경에서 정상적으로 받아졌으므로 네트워크 문제가 아니다.
- 원인: MinIO 공식 이미지가 공개 레지스트리에서 익명 접근 불가 상태로 바뀌었다.
- 수정 내용: compose 의 S3 서비스를 `adobe/s3mock:5.2.3` 으로 교체했다(후보 중 `localstack/localstack:3` 도 가능했으나 이 PC 의 느린 Docker 에서 기동 비용이 커 제외). 버킷은 `curlimages/curl` 로 S3 `CreateBucket`(PUT)을 한 번 호출하는 `objectstorage-init` 서비스가 만든다. S3Mock 이 `initialBuckets` 환경 변수를 반영하지 않는 것도 확인해 그 설정은 제거했다.
  - 영향 범위: **백엔드 코드는 바뀌지 않는다.** `ObjectStorage` 포트와 `S3ObjectStorage` 구현은 그대로이고 `STORAGE_ENDPOINT` 만 다르다.
  - 한계: S3Mock 은 서명을 검증하지 않는다. 다만 업로드 무결성은 finalize 가 object 의 실제 크기·MIME·checksum 을 다시 읽어 확인하므로(2단계) 계약은 유지된다. 운영에서는 실제 S3 호환 서비스를 쓴다. compose 주석에 명시했다.
- 검증 방법: 볼륨까지 지운 상태에서 `docker compose up -d` → `버킷 준비 완료: seoulisland`, `ListAllMyBucketsResult` 에 `<Name>seoulisland</Name>`. 애플리케이션의 `ObjectStorage` 로 presigned PUT·HEAD·read·presigned GET·delete 왕복 성공(일회성 probe, `SMOKE_TEST.md` 1단계).
- 상태: RESOLVED
- 관련 커밋 또는 PR: `feat/mvp3-db-storage-foundation`

---

## ERR-20261019-010: 새 인증 테스트의 닉네임 충돌로 2건 실패

- 단계: 1단계 (검증)
- 발생 시각: 2026-10-19 19:58
- 심각도: P2
- 발생 명령 또는 요청: `gradlew.bat test`
- 기대 결과: `AuthFlowTest` 6건 통과.
- 실제 결과: 2건 실패.
  ```
  이미 쓰는 아이디로는 가입할 수 없다  →  expected: 409 but was: 201
  비밀번호 원문은 저장하지 않는다      →  EmptyResultDataAccessException: expected 1, actual 0
  ```
- 원인: 테스트 픽스처 결함(제품 결함 아님). 로그인 아이디는 테스트마다 다르게 만들었지만 **닉네임을 전부 "차돌이"로 고정**했다. `players.nickname` 은 전역 UNIQUE 라서, 먼저 실행된 테스트가 그 닉네임을 쓰고 나면 뒤 테스트의 첫 가입이 조용히 409 로 실패했다. 그래서 "중복 아이디" 테스트의 두 번째 가입이 201 이 되고, 해시 조회 테스트는 행을 찾지 못했다.
- 수정 내용: `uniqueNickname()` 을 추가해 테스트마다 8자 고유 닉네임을 쓰게 했다. 중복 아이디 테스트는 두 번째 가입에 **다른** 닉네임을 써서 충돌 원인이 아이디임을 분명히 한다.
- 검증 방법: `gradlew.bat test` → `AuthFlowTest` 6/6, 전체 39/39 통과.
- 상태: RESOLVED
- 관련 커밋 또는 PR: `feat/mvp3-db-storage-foundation`

---

## ERR-20261019-011: 작업 중 브랜치가 바뀌어 빈 MR 이 생성됨

- 단계: 1단계 (PR/CI/병합)
- 발생 시각: 2026-10-19 19:20
- 심각도: P1 (MR 에 변경이 하나도 담기지 않음)
- 발생 명령 또는 요청:
  ```
  git push -u origin feat/mvp3-db-storage-foundation -o merge_request.create ...
  git status --porcelain=v1 -b
  ## docs/mvp3-harness-engineering-rules...origin/develop [ahead 2]
  ```
- 기대 결과: 1단계 커밋이 `feat/mvp3-db-storage-foundation` 에 올라가고 MR 에 110개 파일 변경이 담긴다.
- 실제 결과: MR `!40` 이 만들어졌지만 **변경이 0건**이었다.
  ```
  git diff --stat origin/develop origin/feat/mvp3-db-storage-foundation   -->  (출력 없음)
  git branch --contains 7292dd5                                           -->  docs/mvp3-harness-engineering-rules
  ```
- 원인: 구현 도중 작업 디렉터리의 체크아웃 브랜치가 바뀌었다. reflog 가 근거다.
  ```
  7c21550 HEAD@{3}: checkout: moving from develop to feat/mvp3-db-storage-foundation   (구현 시작)
  7c21550 HEAD@{2}: checkout: moving from feat/mvp3-db-storage-foundation
                              to docs/mvp3-harness-engineering-rules                   (외부에서 전환)
  ```
  작업자가 `docs/mvp3-harness-engineering-rules` 브랜치를 만들어 체크아웃하고
  `docs/mvp3/HARNESS_ENGINEERING_RULES.md` 를 작성한 시점(파일 mtime 18:21)과 일치한다.
  이후 커밋이 그 브랜치에 쌓였고, `git push origin feat/mvp3-db-storage-foundation` 은
  로컬 `feat/...` ref(= `7c21550`, 비어 있음)를 그대로 올렸다.
  **구현 중간에 `git status` 로 브랜치를 재확인하지 않은 것이 직접 원인이다.**
- 수정 내용: 손실 없는 방향으로만 정리했다.
  1. `git branch -f feat/mvp3-db-storage-foundation 210c74d` — 내 커밋을 내 기능 브랜치로 전진(추가만).
  2. `git switch feat/mvp3-db-storage-foundation` 후 `git reset --soft 7c21550` — 작업 트리·인덱스를 보존한 채 커밋만 재구성. `--hard` 는 쓰지 않았다.
  3. `git restore --staged docs/mvp3/HARNESS_ENGINEERING_RULES.md` — 작업자 전용 브랜치가 담당하는 문서를 내 MR 에서 제외. 파일은 디스크에 untracked 로 그대로 남는다(크기 10833, mtime 18:21 동일).
  4. 하나의 커밋으로 다시 올리고 `origin/feat/mvp3-db-storage-foundation` 에 fast-forward push.
- **작업자 브랜치는 건드리지 않았다.** `docs/mvp3-harness-engineering-rules` 는 내 커밋 2개를 그대로 들고 있다.
  원래 상태(= `develop` 과 같은 `7c21550`, 규칙 문서는 untracked)로 되돌리려면 작업자가 직접 실행한다.
  ```
  git branch -f docs/mvp3-harness-engineering-rules 7c21550
  ```
  내 커밋은 `feat/mvp3-db-storage-foundation` 에 있으므로 이 명령으로 잃는 내용은 없다.
  남의 브랜치 포인터를 확인 없이 옮기지 않는다는 규칙(`GIT_CONVENTION.md` §10)에 따라 자동으로 수행하지 않았다.
- 검증 방법:
  ```
  git diff --stat origin/develop origin/feat/mvp3-db-storage-foundation | tail -1
  git diff --name-only HEAD   # 작업 트리와 커밋 내용이 같은지
  ```
- 상태: RESOLVED
- 관련 커밋 또는 PR: https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/40

---

## ERR-20261019-012: 스케줄러 자기호출로 임대 회수가 커밋되지 않음

- 단계: 4단계 (스모크 테스트)
- 발생 시각: 2026-10-19 21:05
- 심각도: P1 (worker 가 죽으면 작업이 영원히 "실행 중"으로 남고, 그 사용자는 동시 작업
  제한에 걸려 새 생성도 못 한다)
- 발생 명령 또는 요청:
  ```
  UPDATE generation_jobs SET lease_expires_at = now() - interval '1 minute' WHERE id='...';
  (회수 스케줄러 15초 주기 대기)
  SELECT status FROM generation_jobs WHERE id='...';
  ```
- 기대 결과: 임대가 만료된 작업이 `QUEUED` 로 되돌아가 다른 worker 가 가져간다.
- 실제 결과: 17초를 기다려도 `PREPROCESSING` 그대로였고, 이어진 claim 은 `204` 였다.
  단위 테스트 `만료_후_재할당` 은 **통과**하고 있었다.
- 원인: `GenerationJobRecovery` 에서 `@Scheduled` 가 붙은 `recoverExpiredLeases()` 가
  `@Transactional` 이 붙은 `reclaim()` 을 **자기호출**했다. Spring 의 트랜잭션은 프록시로
  동작하므로 같은 객체 안에서의 호출은 프록시를 거치지 않는다. 트랜잭션이 열리지 않아
  조회된 엔티티가 분리(detached) 상태가 되고, 상태 변경이 조용히 사라졌다.
  단위 테스트가 이를 못 잡은 이유는 주입받은 빈(=프록시)의 `reclaim()` 을 직접 불렀기
  때문이다. **스케줄러가 실제로 타는 경로를 테스트하지 않았던 것이 진짜 빈틈이다.**
- 수정 내용: `recoverExpiredLeases()` 에도 `@Transactional` 을 붙였다. 주석에 자기호출
  함정을 남겼다.
- 검증 방법:
  1. 회귀 테스트 추가 — `스케줄러_진입점도_커밋된다` 는 `reclaim()` 이 아니라
     **`recoverExpiredLeases()`** 를 프록시로 호출하고 DB 상태를 확인한다. 수정 전에는
     실패하고 수정 후 통과한다.
  2. 백엔드 재기동 후 같은 스모크 재실행: 만료 → `QUEUED` 자동 회수 → 다른 worker 재할당
     (새 임대 토큰) → 예산 소진 시 `TIMEOUT` 까지 5/5 PASS.
- 상태: RESOLVED
- 관련 커밋 또는 PR: `feat/mvp3-worker`

---

## ERR-20261019-013: 내 자산 목록이 트랜잭션 밖 지연 로딩으로 500

- 단계: 6단계 (자동 테스트)
- 발생 시각: 2026-10-19 22:40
- 심각도: P1 (구매한 차를 아예 볼 수 없다)
- 발생 명령 또는 요청: `GET /api/v1/me/assets?type=VEHICLE`
- 기대 결과: `200` + 내 차 목록.
- 실제 결과: `500 INTERNAL_ERROR`. 서버 로그:
  ```
  org.hibernate.LazyInitializationException: Could not initialize proxy
  [com.ssafy.seoulisland.generation.VehicleTemplate#fa2dc06d-...] - no session
  ```
- 원인: `spring.jpa.open-in-view=false` 라 컨트롤러 메서드는 트랜잭션 밖이다.
  `MyAssetController.toItem()` 이 거기서 `VehicleInstance.getVehicleTemplate().getCode()` 를
  불렀는데, 그 프록시는 서비스의 짧은 읽기 트랜잭션이 이미 닫힌 뒤라 초기화할 수 없었다.
  서비스가 엔티티를 그대로 돌려주고 조립은 컨트롤러가 한 구조 자체가 원인이다.
  (`open-in-view=false` 는 설계 문서가 정한 값이라 되돌리지 않았다. 그 설정은 트랜잭션
  경계를 흐리게 만드는 지연 로딩을 일부러 막는 장치다.)
- 수정 내용: 목록 조립을 `SaveService.listAssets()` 의 읽기 트랜잭션 안으로 옮겼다.
  signed URL 발급도 같이 들어가 컨트롤러는 호출과 응답 포장만 한다. 쓰이지 않게 된
  `myAssets`/`filesOf`/`vehicleOf` 는 지웠다.
- 검증 방법: `SaveApiTest.내_차_목록` (실서버 호출로 `glbUrl`·`thumbnailUrl`·템플릿 코드까지
  확인) 이 수정 전 실패, 수정 후 통과. 전체 151/151 통과. 실제 서버 스모크에서도 재확인.
- 상태: RESOLVED
- 관련 커밋 또는 PR: `feat/mvp3-save-payment`

---

## ERR-20261019-014: 마이그레이션 개수를 손으로 적은 테스트가 V5 추가에 깨짐

- 단계: 7단계 (자동 테스트)
- 발생 시각: 2026-10-20 01:10
- 심각도: P3 (제품 결함 아님, 테스트 설계 문제)
- 발생 명령 또는 요청: `gradlew.bat clean test` (V5__retention_purge.sql 추가 후)
- 기대 결과: 마이그레이션을 하나 더해도 관련 없는 테스트는 그대로 통과.
- 실제 결과: `MigrationAndConstraintTest > 빈 DB 에 Flyway 네 개가 모두 적용된다` 실패.
  `assertThat(applied).hasSize(4)` 와 `containsExactly("1","2","3","4")` 가 하드코딩되어 있었다.
- 원인: 테스트가 "파일과 적용 결과가 일치하는가"가 아니라 "개수가 4인가"를 보고 있었다.
  단계마다 마이그레이션이 늘어나는 프로젝트에서 이런 단언은 매 단계 수정을 강요하고,
  고치는 과정에서 "숫자만 늘려" 통과시키면 실제 검증력이 사라진다.
- 수정 내용: `flyway.info().all()` 로 classpath 의 마이그레이션 목록을 읽어
  `flyway_schema_history` 와 **순서까지 같은지** 비교하도록 바꿨다. 이제 파일이 정본이고,
  새 마이그레이션을 더해도 이 테스트는 수정할 필요가 없다. 누락·순서 뒤바뀜은 여전히 잡는다.
- 검증 방법: V5 가 있는 상태에서 `gradlew.bat test` 171/171 통과.
- 상태: RESOLVED
- 관련 커밋 또는 PR: `feat/mvp3-operations`

---

## ERR-20261019-015: 빈도 제한 테스트가 자기 로그인 요청에 막힘

- 단계: 7단계 (자동 테스트)
- 발생 시각: 2026-10-20 00:48
- 심각도: P3 (테스트 설계 문제)
- 발생 명령 또는 요청: `gradlew.bat test --tests *OperationsTest`
  (클래스 전체에 `app.rate-limit.max-requests=5` 적용)
- 기대 결과: 정리 테스트와 빈도 제한 테스트가 한 클래스에서 함께 통과.
- 실제 결과: 5개 중 5개가 `IllegalStateException` — 테스트가 쓰는 `signup`/`login`
  자체가 상한에 걸려 세션을 못 만들었다.
- 원인: 로그인 전 요청은 행위자를 IP 로 묶는다. 한 테스트 클래스의 모든 메서드가
  같은 IP 바구니를 공유하므로, 세션 하나당 2회씩 쌓여 세 번째 메서드에서 고갈됐다.
  **제품 동작은 의도한 대로다** — 로그인 시도를 IP 로 제한하는 것은 무차별 대입 방어다.
- 수정 내용: 한 클래스에 섞지 않고 둘로 나눴다.
  - `RetentionCleanupTest`: 상한을 건드리지 않음 (test 프로필의 큰 값 사용).
  - `RateLimitTest`: `max-requests=5`, `window=1s` 로 낮추고 각 테스트 시작에
    창 하나를 통째로 쉬어(`@BeforeEach`) 계수기를 확실히 리셋. 창이 짧아진 덕에
    "창이 지나면 다시 받아 준다"까지 함께 검증하게 됐다.
- 검증 방법: `RetentionCleanupTest` 4/4, `RateLimitTest` 4/4 통과.
- 상태: RESOLVED
- 관련 커밋 또는 PR: `feat/mvp3-operations`

---

## ERR-20261019-016: 테스트가 보낸 한글 헤더 값을 JDK HttpClient 가 거부

- 단계: 7단계 (자동 테스트)
- 발생 시각: 2026-10-20 01:02
- 심각도: P3 (테스트 코드 문제)
- 발생 명령 또는 요청:
  `X-Worker-Secret: 틀린-비밀` 로 `/internal/v1/generation-jobs/claim` 호출
- 기대 결과: 401.
- 실제 결과: 요청이 나가기 전에
  `java.lang.IllegalArgumentException: invalid header value: "틀린-비밀"`.
- 원인: HTTP 헤더 값은 ASCII 여야 한다(RFC 9110). `java.net.http.HttpClient` 가
  전송 전에 막는다. 틀린 비밀을 한글로 적은 것은 읽기 좋으라고 한 것이었는데
  프로토콜 제약을 어겼다.
- 수정 내용: 값을 `wrong-secret` 으로 바꿨다. 테스트의 의도(틀린 비밀 → 401)는 그대로다.
- 검증 방법: `SecurityHardeningTest` 8/8 통과.
- 상태: RESOLVED
- 관련 커밋 또는 PR: `feat/mvp3-operations`

---

## ERR-20261019-017: 스토리지 장애가 500 으로 나가 재시도해도 소용없는 것처럼 보임

- 단계: 7단계 (실제 서버 스모크)
- 발생 시각: 2026-10-20 02:05
- 심각도: P2 (장애 중 사용자가 복구 가능한 상황을 포기하게 만든다)
- 발생 명령 또는 요청:
  ```
  docker compose stop objectstorage
  POST /api/v1/uploads/{fileId}/finalize
  ```
- 기대 결과: "지금은 안 되지만 잠시 뒤에 다시 하면 된다"가 드러나는 응답.
- 실제 결과:
  ```
  500 {"code":"INTERNAL_ERROR","message":"서버에서 문제가 생겼습니다.","details":{}}
  ```
- 원인: `S3ObjectStorage` 가 AWS SDK 의 연결 실패(`SdkException`)를 잡지 않아
  `ApiV1ExceptionHandler` 의 마지막 `Exception` 핸들러까지 흘러갔다. 그 핸들러는
  모든 것을 `INTERNAL_ERROR` 로 바꾼다. **500 과 503 은 클라이언트가 할 일이 다르다** —
  500 은 "서버 결함이니 다시 보내도 같다", 503 은 "의존 서비스가 잠깐 없으니 다시 하면 된다".
  둘을 섞으면 복구 가능한 장애에서 사용자가 재시도를 포기한다.
- 수정 내용:
  - `ObjectStorageUnavailableException` 추가. `head`/`read`/`write`/`delete` 에서
    `SdkException` 을 이 예외로 번역한다. **`NoSuchKeyException`(파일 없음)은 그대로 둔다** —
    "파일이 없다"와 "저장소가 없다"는 다른 상황이고 응답도 달라야 한다.
  - `ErrorCode.STORAGE_UNAVAILABLE`(503) 추가, 핸들러에서 `details.retryable=true` 와 함께 반환.
- 검증 방법:
  - `StorageOutageTest` — 아무도 듣지 않는 포트(127.0.0.1:1)를 향하게 해 **실제 연결 실패**를
    만들고 네 메서드가 모두 전용 예외를 던지는지 확인. 모의 객체를 쓰지 않은 이유는
    SDK 가 실제로 어떤 예외를 주는지가 바로 조용히 깨질 수 있는 지점이기 때문.
  - 실서버 스모크 F10/F11/F12: 스토리지를 내린 상태에서 `503 STORAGE_UNAVAILABLE` +
    `retryable=true`, 같은 시간에 `/api/v1/me` 와 `/api/v1/me/assets` 는 200,
    스토리지 복구 후 업로드·finalize 정상.
- 상태: RESOLVED
- 관련 커밋 또는 PR: `feat/mvp3-operations`

---

## ERR-20261019-018: s3mock 재기동 후 버킷이 사라져 업로드가 404

- 단계: 7단계 (실제 서버 스모크)
- 발생 시각: 2026-10-20 02:12
- 심각도: P4 (로컬 개발 환경 한정, 제품 결함 아님)
- 발생 명령 또는 요청:
  ```
  docker compose stop objectstorage && docker compose start objectstorage
  PUT <presigned url>
  ```
- 기대 결과: 스토리지가 돌아오면 업로드가 다시 된다.
- 실제 결과: `404 NoSuchBucket`. 백엔드를 재시작해도 그대로였다.
- 원인: 버킷을 만드는 주체는 백엔드가 아니라 `compose.yml` 의 일회성 서비스
  `objectstorage-init` 이다. `adobe/s3mock` 을 재기동하면 버킷이 사라지는데, 그 서비스는
  다시 실행되지 않으므로 아무도 버킷을 되살리지 않는다.
- 수정 내용: **코드는 고치지 않았다.** 실제 S3/MinIO 의 버킷은 한 번 만들면 남아 있으므로
  운영에서 재현되지 않는다. 대신 복구 절차를 남겼다:
  ```
  docker compose up objectstorage-init
  ```
  `docs/mvp3/OPERATIONS.md` §7 "알려진 한계"에 적어 두었다.
- 검증 방법: 위 명령 실행 후 업로드 200, finalize 200 `CLEAN` (스모크 F12).
- 상태: RESOLVED (환경 절차로 해결)
- 관련 커밋 또는 PR: `feat/mvp3-operations`

---

## ERR-20261019-019: MR !32 가 대상 브랜치 때문에 충돌로 막혀 있었음

- 단계: 8단계 (그려서 타기 / 사전 작업)
- 발생 시각: 2026-10-20 03:40
- 심각도: P2 (완성된 기능이 아무 브랜치에도 들어가지 못하고 있었음)
- 발생 명령 또는 요청: GitLab MR !32 `feat/drive-car` 상태 확인
- 기대 결과: 병합 가능.
- 실제 결과: `detailed_merge_status: conflict`. GitLab 화면에서는 "충돌 해결 필요"로 보여
  손대기 어려운 상태였다.
- 원인: 대상 브랜치가 **`main`** 이었다. `main` 에는 MVP3 백엔드가 없고 그 사이 다른
  작업들이 올라가 있어서 충돌이 났다. 정작 이 브랜치가 들어가야 할 곳은 `develop` 이었다.
- 수정 내용: 대상 브랜치를 `develop` 으로 바꿨다. **코드는 한 줄도 고치지 않았다.**
  ```
  PUT /merge_requests/32  { "target_branch": "develop" }  ->  detailed_merge_status: mergeable
  ```
  확인: `git merge-tree $(git merge-base develop feat/drive-car) develop feat/drive-car`
  에서 충돌 표식 **0개**.
- 검증 방법: 병합(`08ab076`) 후 브라우저에서 `V` → `E` → 주행까지 확인.
- 상태: RESOLVED
- 관련 커밋 또는 PR: MR !32

---

## ERR-20261019-020: !40 이 Draft 라 병합이 막혀 있었음

- 단계: 병합
- 발생 시각: 2026-10-20 03:10
- 심각도: P2 (스택된 MR 7개가 전부 대기)
- 발생 명령 또는 요청: MR !40 병합 시도
- 기대 결과: 병합.
- 실제 결과: `detailed_merge_status: draft_status`. 뒤에 스택된 !41~!48 도 같이 막혔다.
- 원인: 1단계에서 `git push -o merge_request.create` 로 MR 을 만들 때 제목에 `Draft:`
  접두어가 붙었다. GitLab 은 Draft MR 의 병합을 막는다.
- 수정 내용: 제목에서 접두어를 제거했다. 이후 !40 → !41 → !42 → !44 → !45 → !46 → !48
  순서대로 전부 병합.
- 검증 방법: 병합본 `develop` 을 받아 `gradlew.bat test` **174/174 통과**. 내가 검증한
  트리와 코드 차이 0 (`git diff -- backend ai-worker frontend` 출력 없음).
- 상태: RESOLVED
- 관련 커밋 또는 PR: MR !40~!48

---

## ERR-20261019-021: CI 러너가 0대라 파이프라인이 영원히 멈춤

- 단계: 병합
- 발생 시각: 2026-10-20 03:15
- 심각도: P2 (모든 MR 이 빨간불로 보임 — 실제로는 코드 문제가 아님)
- 발생 명령 또는 요청: MR !40~!42 의 파이프라인 상태 확인
- 기대 결과: `.gitlab-ci.yml` 의 `backend-build` → `backend-test` 실행.
- 실제 결과:
  ```
  failure_reason: stuck_or_timeout_failure
  runner: null        started_at: null
  GET /projects/.../runners  ->  []   (등록된 러너 0대)
  ```
- 원인: 프로젝트에 **등록된 러너가 한 대도 없다.** 잡을 가져갈 주체가 없어 대기하다
  타임아웃됐다. 내가 추가한 `.gitlab-ci.yml` 이 지금은 영원히 멈춘 파이프라인만 만든다.
  프로젝트 설정이 `only_allow_merge_if_pipeline_succeeds: false` 라 병합 자체는 막히지 않았다.
- 수정 내용: **코드는 고치지 않았다.** 러너를 붙이면 그대로 동작하는 파일이라 지우는 것이
  손해다. 대신 CI 대신 로컬 전체 테스트(177/177)와 실제 서버·브라우저 스모크로 검증했다.
- 남은 조치(사용자): Settings → CI/CD → Runners 에서 러너 등록. 그때까지 MR 의 빨간
  파이프라인 표시는 무시해도 된다.
- 상태: OPEN (환경 문제, 코드로 해결할 수 없음)
- 관련 커밋 또는 PR: `.gitlab-ci.yml`

---

## ERR-20261020-001: 그림을 올리자마자 "서버에서 문제가 생겼습니다"

- 단계: 로컬 실행 (내 차 만들기)
- 발생 시각: 2026-10-20 09:30
- 심각도: P1 (그리기 기능 전체가 동작하지 않음)
- 발생 명령 또는 요청: `POST /api/v1/uploads/presign`
- 기대 결과: 201 + presigned URL.
- 실제 결과:
  ```
  500 INTERNAL_ERROR
  IllegalStateException: Only SigV4 signers are supported at this time,
  but the configured signer did not seem to generate a SigV4 signature.
  ```
- 원인: 로컬 `.env` 에 `STORAGE_ACCESS_KEY`·`STORAGE_SECRET_KEY` 가 없었다.
  `StorageConfig` 는 키가 비면 `AnonymousCredentialsProvider` 를 쓰는데, 익명 자격으로는
  SDK presigner 가 서명을 만들지 못하고 예외를 던진다. 처리되지 않아 500 이 됐다.
- 수정 내용: **코드는 고치지 않았다.** `.env` 에 키를 넣었다 (s3mock 은 서명을 검사하지
  않으므로 비어 있지 않은 아무 값이면 된다). `.env.example` 에는 이미 필수로 적혀 있다.
- 검증 방법: presign 201 → PUT 200 → finalize `CLEAN` → 작업 접수 202.
- 상태: RESOLVED (환경 설정)
- 관련 커밋 또는 PR: -

---

## ERR-20261020-002: 진짜 모델(Hunyuan3D)로 만든 차가 전부 GLB 검증에서 떨어짐

- 단계: 로컬 실행 (내 차 만들기, `GENERATION_PROVIDER=hunyuan`)
- 발생 시각: 2026-10-20 10:40
- 심각도: P1 (fake 가 아닌 실제 생성 결과가 하나도 저장 가능 상태가 되지 못함)
- 발생 명령 또는 요청: 자동차 옆모습 그림 1장으로 생성 작업
- 기대 결과: `SUCCEEDED`.
- 실제 결과:
  ```
  GLB_VALIDATION_FAILED
  폴리곤이 너무 많습니다: 490852 > 80000 / 너비가 너무 큽니다: 4.312m > 2.800m
  ```
- 원인:
  1. Worker 가 marching cubes 원본 메시(약 50만 삼각형)를 줄이지 않고 그대로 올렸다.
  2. 그리기 화면은 **옆모습**을 그리라고 안내하는데(`DrawCanvas.jsx`), Worker 는 그 그림을
     Hunyuan 에 **정면(front)** 으로 넘겼다. 모델은 그림의 가로를 차 폭으로 보고 길이를
     지어내서, 위에서 보면 정사각형인 차를 만들었다.
- 수정 내용:
  - `providers/hunyuan.py`: 생성 직후 hy3dgen 의 `FloaterRemover`·`DegenerateFaceRemover`·
    `FaceReducer` 로 `MAX_FACES`(기본 40000)까지 줄인다. 색 입히기 **전**에 해서 색 배열이
    최종 정점과 맞는다.
  - `providers/hunyuan.py`: 입력이 한 장뿐이면(= 그리기) Hunyuan 에 `left`(옆) 로 넘긴다.
  - `normalize.py`: 폭(X)이 길이(Z)보다 길면 Y 축으로 90° 돌린다. 폭이
    `MAX_WIDTH_RATIO`(기본 0.6) x 길이를 넘으면 X 만 그 값으로 줄인다 — 그림 한 장에는 폭
    정보가 없어 모델이 짐작한 값이라 균일 축척 원칙의 예외로 둔다.
- 검증 방법: Worker 단위 테스트 41/41. 실제 RTX 4050(6GB, `LOW_VRAM=true`)에서 빨간 차
  옆모습 그림 → 40000 삼각형, 4.30 x 2.58 x 2.76 m, 정점 색 빨강, `SUCCEEDED`.
- 상태: RESOLVED
- 관련 커밋 또는 PR: `fix/hunyuan-drawing-generation`

## ERR-20261020-003: AI 가 만든 차가 종잇장처럼 얇아 GLB 검증에서 떨어짐
- 심각도: P1 (그림 실수가 아닌데 생성이 실패하고, 화면은 그림 탓으로 안내함)
- 발생 명령 또는 요청: 자동차 옆모습 그림 1장으로 생성 작업
- 기대 결과: `SUCCEEDED`.
- 실제 결과:
  ```
  GLB_VALIDATION_FAILED
  너비가 너무 작습니다: 0.112m < 1.000m
  ```
- 원인: 옆모습 한 장에는 좌우 폭 정보가 없어 Hunyuan 이 폭을 아주 얇게 짐작할 때가 있다.
  `normalize.py` 는 너무 넓은 차만 줄이고 너무 얇은 차는 보정하지 않았다. 프론트는 모든
  실패에 "그림을 조금 더 또렷하게 그리면 잘 만들어져요." 를 붙여 사용자 그림 탓으로 보였다.
- 수정 내용:
  - `normalize.py`: 길이를 4.30 m 로 맞춘 뒤 폭이 1.00 m(백엔드 최소) 미만이면 X 만 기본 차
    비율(1.70 / 2.68)로 넓힌다 — 4.30 m 에서 약 2.73 m, 2.80 m(백엔드 최대) 를 넘지 않는다.
    길이·높이·중심·바닥·정점 순서는 그대로다.
  - `GaragePanel.jsx`: 그림 탓 안내를 지우고, 너비 실패일 때만 "차량의 좌우 폭이 너무 얇게
    생성됐어요. 자동 보정에 실패하여 다시 생성이 필요해요." 를 보여 준다.
- 검증 방법: Worker 단위 테스트 52/52 (0.112 m·0.9 m → 2.73 m, 정상 폭 유지, 2.80 m 상한,
  내보낸 GLB bbox 와 보고 치수 일치).
- 상태: RESOLVED
- 관련 커밋 또는 PR: `fix/normalize-thin-vehicle-width`

## ERR-20261020-901: worker 완료 보고와 임대 회수가 같은 작업을 덮어씀 (9/12)

- 단계: 9/12 동시 접속·성능 안정화
- 발생 시각: 2026-10-20 14:30 (코드 조사 후 테스트로 재현)
- 심각도: P1 (같은 작업 이중 생성·결과 유실 가능)
- 발생 명령 또는 요청: `ConcurrencyStabilityTest` 의 세 시나리오를 수정 전 코드(`ae154e8`)에 그대로 실행
- 기대 결과: 작업 하나는 한 번만 처리된다.
- 실제 결과:
  - worker 가 행을 잡고 있는 동안 `GenerationJobRecovery.reclaim()` 이 그 작업을 회수함 (`expected: 0 but was: 1`)
  - 같은 complete 를 동시에 2번 → `[500, 200]` (기대 `[200, 409]`)
  - 사용자 취소와 claim 이 겹치면 worker 가 받은 작업이 `CANCELLED` 로 덮어써짐 (round 0)
- 원인: claim 만 `FOR UPDATE SKIP LOCKED` 였고 heartbeat·complete·fail·회수·취소·재시도는 잠금 없이
  읽고 엔티티 전체를 다시 썼다. 나중에 커밋한 쪽이 앞의 상태·임대 정보를 통째로 덮어썼다.
- 수정 내용: worker 보고는 행 잠금(`findByIdForUpdate`) 후 임대 확인, complete 는 GLB 검사를 잠금 없이 한 뒤
  `refresh(PESSIMISTIC_WRITE)` 로 다시 확인, 회수는 `lockExpiredLeases`(SKIP LOCKED, 100건), 취소·재시도는 `findOwnForUpdate`.
- 검증 방법과 결과: 같은 테스트가 수정 후 5/5 통과, 전체 191/191.
- 상태: RESOLVED
- 관련 커밋 또는 MR: 9/12 MR

## ERR-20261020-902: 월드 차량을 동시에 처음 고르면 500 (9/12)

- 단계: 9/12
- 심각도: P2
- 발생 명령 또는 요청: `SaveApiTest.활성_차량_동시_선택` (같은 사용자·월드로 PUT 6개 동시)
- 기대 결과: 모두 200, 선택 행 1개.
- 실제 결과: `[500, 200, 500, 200, 500, 500]`
- 원인: "조회 후 없으면 INSERT" 를 두 요청이 동시에 해 `uq_player_vehicle_selection` 위반.
- 수정 내용: `INSERT ... ON CONFLICT (player_id, world_id) DO UPDATE` 한 문장 upsert.
- 검증 방법과 결과: 수정 후 통과.
- 상태: RESOLVED

## ERR-20261020-903: 내 차 목록 N+1 (9/12)

- 단계: 9/12
- 심각도: P3 (성능)
- 발생 명령 또는 요청: `SaveApiTest.내_차_목록_쿼리_수는_일정하다`
- 실제 결과: 차 1대 6쿼리, 3대 14쿼리 (차 1대당 +4).
- 원인: 자산마다 파일·업로드 파일·차량 인스턴스·템플릿을 따로 지연 로딩.
- 수정 내용: 페이지 단위 `findWithFilesByAssetIds`·`findWithTemplateByAssetIds` (fetch join), 커서 페이지네이션.
- 검증 방법과 결과: 1대·3대 쿼리 수 동일.
- 상태: RESOLVED

## ERR-20261020-904: 섬 WebSocket 이 서 있는 사람의 keepalive 까지 모두에게 다시 뿌림 (9/12)

- 단계: 9/12
- 심각도: P3 (성능)
- 발생 명령 또는 요청: `IslandSocketTest.서_있는_주민의_연결_유지_메시지는_...`, 부하 테스트 WebSocket 수신량
- 실제 결과: 같은 위치를 보내도 `state` 가 다시 나가고, 자기 위치도 자기에게 되돌아옴.
  50명 기준 클라이언트당 수신 18.9 KB/s (수정 후 16.7, docs/perf/LOAD_TEST.md).
- 원인: `move` 를 받으면 값이 같아도 `dirty=true`, 틱은 한 메시지를 전원에게 방송.
- 수정 내용: 보이는 값(반올림 기준)이 바뀐 때만 `dirty`, 받는 사람마다 자기 항목 제외.
- 검증 방법과 결과: 테스트 통과, 부하 결과는 `docs/perf/LOAD_TEST.md`.
- 상태: RESOLVED

## ERR-20261020-905: 커넥션 풀 설정을 Duration 으로 적어 기동 실패 (9/12, 개발 중)

- 단계: 9/12
- 심각도: P3 (개발 중 발견, 배포 전)
- 발생 명령 또는 요청: `./gradlew test`
- 실제 결과: 전 테스트 컨텍스트 기동 실패 `Failed to convert ... [5s] to type [long]`
- 원인: `spring.datasource.hikari.connection-timeout` 은 밀리초 long 이다 (Duration 아님).
- 수정 내용: 밀리초 값으로 바꿈 (`DB_POOL_MAX_LIFETIME_MS:1800000`). 대기 시간은 ERR-20261020-906 에서 기본값 30000 으로 되돌림.
- 검증 방법과 결과: 전체 191/191.
- 상태: RESOLVED

## ERR-20261020-906: 커넥션 대기 5초로 줄였더니 붐빌 때 500 (9/12, 개발 중)

- 단계: 9/12
- 심각도: P2 (배포 전 발견)
- 발생 명령 또는 요청: `tools/perf/run-local.sh` 30명, 수정본 jar (같은 기계에서 다른 테스트 컨테이너가 돌던 시점)
- 기대 결과: 느려지더라도 오류 없음.
- 실제 결과: 오류율 0.9% — `HikariPool-1 - Connection is not available, request timed out after 5011ms (total=20, active=20, idle=0, waiting=15)` 가 500 으로 나감.
- 원인: `connection-timeout` 을 5초로 줄인 내 설정. 잠깐 밀린 요청이 실패로 바뀌었다.
- 수정 내용: Hikari 기본값 30000ms 로 되돌리고 이유를 `application.yml` 주석에 남김.
- 검증 방법과 결과: 되돌린 뒤 전체 테스트 299/299, 깨끗한 환경 재측정 10·30·50명 오류율 0%.
- 상태: RESOLVED
