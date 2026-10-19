# MVP 3 스모크 테스트 기록

- 대상: `docs/mvp3/IMPLEMENTATION_CHECKLIST.md` 1~7단계
- 규칙: **실제로 실행한 명령과 그 출력만** 기록한다. 실행하지 않은 항목은 `미실행`으로 남긴다.
- 금지: 비밀번호·토큰·DB 접속 정보·개인정보를 붙여넣지 않는다. 환경 변수 이름만 적는다.

## 실행 환경

| 항목 | 값 |
|---|---|
| OS | Windows 11 Pro (10.0.26200) |
| CPU | AMD Ryzen 5 5600 |
| GPU | NVIDIA GeForce RTX 4060 (8188 MiB) |
| Java | 21 (Gradle toolchain) |
| Gradle | 9.1.0 (wrapper) |
| Spring Boot | 4.0.8 / Spring Security 7.0.7 / Flyway 11.14.1 |
| Docker | 29.6.1 / Compose v5.3.0 |
| Python | 3.11.9 |

> 이 PC 의 Docker 는 느리다. `postgres:16` 이 initdb 를 포함해 준비되는 데 **실측 91초** 걸린다.
> 테스트 컨테이너 기동 제한시간을 5분으로 둔 이유다 (ERR-20261019-007).
> 8080 포트는 다른 프로젝트 컨테이너가 쓰고 있어 스모크는 `SERVER_PORT=18080` 으로 실행했다.

---

## 0단계: 기준선 (구현 전)

실행 시각: 2026-10-19

```
cd backend
gradlew.bat test --console=plain
```

결과: `BUILD SUCCESSFUL in 40s`

| 테스트 클래스 | tests | failures | errors |
|---|---|---|---|
| `IslandSocketTest` | 4 | 0 | 0 |
| `SeoulIslandApiTest` | 7 | 0 | 0 |
| `ShopApiTest` | 6 | 0 | 0 |
| 합계 | **17** | **0** | **0** |

### 저장소 상태

```
git status --porcelain=v1 -b
## docs/mvp4-api-db-contract...origin/docs/mvp4-api-db-contract
```

미추적 파일 없음. 스테이지 변경 없음.

```
git rev-list --left-right --count develop...origin/develop
0       0
```

### 도구 가용성

```
docker --version          Docker version 29.6.1
docker compose version    Docker Compose version v5.3.0
glab --version            command not found
gh --version              command not found
python --version          Python 3.11.9
nvidia-smi                NVIDIA GeForce RTX 4060, 8188 MiB
git config --get credential.helper   manager
git push --dry-run origin HEAD       Everything up-to-date
```

---

## 1단계: DB·스토리지 기반

상태: **구현·검증 완료 / 병합 대기**
브랜치: `feat/mvp3-db-storage-foundation`
커밋: `7292dd5`
MR: https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/40 (대상 `develop`, 열림)
CI: **확인 불가** — 익명 API 404, MR 페이지 302. `ERR-20261019-003` 참고

### 1-1. 인프라 기동 (빈 상태에서)

```
docker compose down
docker volume rm seoulisland-objectstorage-data
docker compose up -d
```

```
 Container seoulisland-objectstorage Healthy
 Container seoulisland-objectstorage-init Started

SERVICE              STATUS
objectstorage        Up 35 seconds (healthy)
objectstorage-init   Exited (0) 25 seconds ago
postgres             Up 35 seconds (healthy)
```

```
docker compose logs objectstorage-init
seoulisland-objectstorage-init  | 버킷 준비 완료: seoulisland
```

```
curl -s "http://localhost:9000/" | grep -oE "<Name>[^<]*</Name>"
<Name>seoulisland</Name>
```

✅ PostgreSQL 기동 · ✅ Object Storage 기동 · ✅ 버킷 생성

### 1-2. 애플리케이션 기동 + Flyway 최초 적용

```
cd backend
SERVER_PORT=18080 gradlew.bat bootRun
```

```
org.flywaydb.core.FlywayExecutor : Schema history table "public"."flyway_schema_history" does not exist yet
: Creating Schema History table "public"."flyway_schema_history" ...
: Migrating schema "public" to version "1 - foundation"
: Migrating schema "public" to version "2 - mvp3 generation"
: Migrating schema "public" to version "3 - legacy demo"
: Migrating schema "public" to version "4 - seed mvp3"
: Successfully applied 4 migrations to schema "public", now at version v4 (execution time 00:14.064s)
: Tomcat started on port 18080 (http) with context path '/'
: Started SeoulIslandApplication in 5.857 seconds
```

✅ 빈 DB 에서 Flyway 적용 성공 · ✅ 애플리케이션 기동 성공 (`ddl-auto=validate` 통과)

### 1-3. 재기동 시 마이그레이션 재실행 없음

재기동 로그(18:56:09)에는 `Migrating schema` 줄이 없다.

```
docker compose exec -T postgres psql -U seoulisland -d seoulisland \
  -c "SELECT version, description, success FROM flyway_schema_history ORDER BY installed_rank;"

 version |   description   | success
---------+-----------------+---------
 1       | foundation      | t
 2       | mvp3 generation | t
 3       | legacy demo     | t
 4       | seed mvp3       | t
(4 rows)
```

✅ 재기동 시 마이그레이션 재실행 오류 없음

### 1-4. 기본 차량 템플릿 조회

```
docker compose exec -T postgres psql -U seoulisland -d seoulisland -c \
 "SELECT t.code, t.version, t.status, i.code AS item, i.base_price,
         t.limit_config_json->'budget'->>'maxPolygonCount' AS max_poly,
         t.limit_config_json->'geometry'->>'frontAxis' AS front
    FROM vehicle_templates t JOIN item_definitions i ON i.id=t.template_item_id;"

   code    | version | status |            item            | base_price | max_poly | front
-----------+---------+--------+----------------------------+------------+----------+-------
 seoul-car |       1 | ACTIVE | VEHICLE_TEMPLATE_SEOUL_CAR |        500 | 80000    | +Z
(1 row)
```

```
SELECT count(*) FROM information_schema.tables WHERE table_schema='public';  -->  27
```

✅ 기본 차량 템플릿 조회 가능 (가격·폴리곤 상한·축 규약 포함)

### 1-5. DB 제약조건이 실제로 막는지

```
INSERT INTO vehicle_templates (template_item_id, code, version)
SELECT id,'seoul-car',1 FROM item_definitions WHERE code='VEHICLE_TEMPLATE_SEOUL_CAR';

ERROR:  duplicate key value violates unique constraint "uq_vehicle_template_code_version"
DETAIL:  Key (code, version)=(seoul-car, 1) already exists.
```

자동 테스트(`MigrationAndConstraintTest`)가 아래 제약을 모두 확인한다.

| 제약 | 테스트 |
|---|---|
| `players.coin_balance >= 0` | 코인 잔액은 음수가 될 수 없다 |
| `uq_vehicle_template_code_version` | 차량 템플릿은 (code, version)이 겹칠 수 없다 |
| `ck_generation_job_status` | 생성 작업 상태는 정해진 값만 들어간다 |
| `uq_generation_job_active_requester` (partial unique) | 한 사용자는 실행 중 작업을 두 개 가질 수 없다 |
| `uq_generation_job_input_view` | 같은 작업에 같은 방향 입력을 두 번 넣을 수 없다 |
| `uq_generation_job_input_file` | 같은 작업에 같은 파일을 두 방향으로 넣을 수 없다 |
| `ck_uploaded_file_clean_complete` | 무결성 정보 없이 파일을 CLEAN 으로 올릴 수 없다 |
| `ck_generation_artifact_passed_measured` | 실측값 없이 artifact 를 PASSED 로 만들 수 없다 |
| `uq_generated_asset_job` | 한 작업의 결과는 한 번만 구매된다 |
| `uq_player_vehicle_selection` | 월드별 활성 차량은 한 대만 기록된다 |
| `uq_business_operation_key` | 같은 멱등성 키를 같은 작업에 두 번 쓸 수 없다 |
| `ck_generation_job_lease_complete` | lease 는 worker·토큰·만료가 함께 있어야 한다 |

✅ DB 제약조건 위반이 실제로 차단됨

### 1-6. 인증 흐름 (MVP3 소유권 검사의 전제)

```
curl http://localhost:18080/api/v1/me
401 {"code":"AUTH_REQUIRED","message":"로그인이 필요합니다.","requestId":"b224c922-...","details":{}}

curl -X POST .../api/v1/auth/signup -d '{"loginId":"...","password":"...","nickname":"차돌이"}'
201 {"player":{"id":"24cb6e90-...","nickname":"차돌이","coinBalance":0}}

curl -X POST .../api/v1/auth/login -d '{"loginId":"...","password":"..."}'
200 {"player":{"id":"24cb6e90-...","nickname":"차돌이","coinBalance":0}}

curl -b cookie .../api/v1/me
200 {"account":{"id":"e46a5f70-...","role":"USER"},"player":{"id":"24cb6e90-...","nickname":"차돌이","coinBalance":0}}

curl -b cookie -X POST .../api/v1/auth/logout      -->  204
curl -b cookie .../api/v1/me                       -->  401 AUTH_REQUIRED
```

음수 경로:

```
틀린 비밀번호  -->  401 {"code":"AUTH_REQUIRED","message":"아이디 또는 비밀번호가 올바르지 않습니다."}
없는 아이디    -->  401 {"code":"AUTH_REQUIRED","message":"아이디 또는 비밀번호가 올바르지 않습니다."}   (구분 불가)
중복 아이디    -->  409 {"code":"ALREADY_CLAIMED","message":"이미 쓰고 있는 아이디입니다."}
형식 위반      -->  400 {"code":"INVALID_REQUEST", "details":{"fields":{"loginId":"아이디는 4~20자로 써 주세요.", ...}}}
```

세션이 DB 에 저장되는지:

```
SELECT principal_name, length(principal_name) FROM spring_session;
            principal_name            | len
--------------------------------------+-----
 24cb6e90-7b65-4d31-b783-83ddcb695b32 |  36
```

> 이 경로에서 **P0 버그를 하나 잡았다** — ERR-20261019-006 (로그인 500, 세션 `principal_name` 길이 초과).
> MockMvc 로는 재현되지 않아 `AuthFlowTest` 를 랜덤 포트 실서버 테스트로 추가했다.

### 1-7. 레거시 `/api` 영향 없음

```
POST /api/players {"nickname":"레거시","look":{"type":"bunny"}}
200 {"id":1,"nickname":"레거시","look":{...},"coins":0, ...}

POST /api/players {"nickname":" "}
400 {"status":400,"message":"이름을 입력해 주세요"}     ← 예전 오류 형식 그대로
```

✅ 두 오류 형식이 경로별로 분리되어 공존한다 (`AuthFlowTest.레거시_오류형식은_유지된다` 가 회귀를 막는다)

### 1-8. Object Storage 왕복 (일회성 probe, 실행 후 삭제)

애플리케이션의 `ObjectStorage` 빈으로 직접 확인했다.

```
[probe] key=uploads/source/147975f7-.../291c31a0-....png
[probe] presign url=http://localhost:9000/seoulisland/uploads/source/.../....png
        ?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost
        &X-Amz-Expires=900&X-Amz-Signature=...
[probe] required headers={content-length=18, content-type=image/png}
[probe] presigned PUT status=200
[probe] head size=18 type=image/png
[probe] read matches=true
[probe] presigned GET status=200 body=seoul-island-probe
[probe] after delete present=false
```

✅ 키 레이아웃(소유자·작업 id 포함) · ✅ presigned PUT(크기·타입 서명 포함) · ✅ HEAD · ✅ read · ✅ presigned GET · ✅ delete

### 1-9. 자동 테스트

```
cd backend
gradlew.bat test --console=plain
BUILD SUCCESSFUL in 1m 41s
```

| 테스트 클래스 | tests | failures | errors |
|---|---|---|---|
| `AuthFlowTest` | 6 | 0 | 0 |
| `IslandSocketTest` | 4 | 0 | 0 |
| `MigrationAndConstraintTest` | 16 | 0 | 0 |
| `SeoulIslandApiTest` | 7 | 0 | 0 |
| `ShopApiTest` | 6 | 0 | 0 |
| 합계 | **39** | **0** | **0** |

기준선 17개가 모두 유지된 채 22개가 늘었다.

### 1-10. 1단계에서 기록한 오류

| ID | 제목 | 심각도 | 상태 |
|---|---|---|---|
| ERR-20261019-001 | MVP2 백엔드 기반 부재 | P1 | RESOLVED |
| ERR-20261019-002 | CI 파이프라인 없음 | P2 | RESOLVED (Runner 확인은 ERR-003 종속) |
| ERR-20261019-005 | Boot 4 가 `context.initializer.classes` 미적용 | P1 | RESOLVED |
| ERR-20261019-006 | 로그인 500 — 세션 `principal_name` 길이 초과 | **P0** | RESOLVED |
| ERR-20261019-007 | Testcontainers 2.x 모듈명 + 기동 제한시간 | P1 | RESOLVED |
| ERR-20261019-008 | Boot 4 모듈 분리로 Flyway·Session 자동 설정 누락 | P1 | RESOLVED |
| ERR-20261019-009 | MinIO 이미지 수급 불가 | P2 | RESOLVED |
| ERR-20261019-010 | 새 인증 테스트 닉네임 충돌 | P2 | RESOLVED |

---

## 2단계: 이미지 업로드

상태: **구현·검증 완료 / 병합 대기**
브랜치: `feat/mvp3-uploads` (1단계 브랜치 위에 스택)

### 2-1. 자동 테스트

```
cd backend
gradlew.bat clean test --console=plain
BUILD SUCCESSFUL
```

| 테스트 클래스 | tests | failures | errors |
|---|---|---|---|
| `AuthFlowTest` | 6 | 0 | 0 |
| `IslandSocketTest` | 4 | 0 | 0 |
| `MigrationAndConstraintTest` | 16 | 0 | 0 |
| `SeoulIslandApiTest` | 7 | 0 | 0 |
| `ShopApiTest` | 6 | 0 | 0 |
| `generation.upload.ImageProbeTest` | 9 | 0 | 0 |
| `generation.upload.UploadApiTest` | 14 | 0 | 0 |
| 합계 | **62** | **0** | **0** |

`UploadApiTest` 는 랜덤 포트 실서버 + Testcontainers PostgreSQL + Testcontainers
S3Mock 으로 돌린다. 테스트 스토리지가 서명을 검증하지 않으므로, 클라이언트가 선언과
다른 바이트를 올리는 상황을 실제로 만들어 **서버의 finalize 재검증**을 시험할 수 있다.

### 2-2. 실제 서버 스모크 (18/18 PASS)

선행: `docker compose up -d` (postgres · objectstorage healthy), 백엔드 `SERVER_PORT=18080`.
실제 PNG 219바이트(160x90)를 만들어 presign → Object Storage 직접 PUT → finalize 로 확인했다.

| # | 시나리오 | 기대 | 실제 | 결과 |
|---|---|---|---|---|
| 1 | 로그인 | 200 | 200 | PASS |
| 2 | presign 발급 | 201 | 201 | PASS |
| 3 | 응답에 `storageKey` 없음 | 없음 | 없음 | PASS |
| 4 | Object Storage 직접 업로드 (PUT) | 200 | 200 | PASS |
| 5 | finalize | 200 | 200 | PASS |
| 6 | finalize 결과 `scanStatus` | CLEAN | CLEAN | PASS |
| 7 | 가로 실측 | 160 | 160 | PASS |
| 8 | 세로 실측 | 90 | 90 | PASS |
| 9 | 중복 finalize 안전 | 200 동일 | 200 동일 | PASS |
| 10 | 잘못된 MIME(`image/gif`) 거부 | 400 `UNSUPPORTED_FILE` | 동일 | PASS |
| 11 | 크기 상한 초과 거부 | 400 `UNSUPPORTED_FILE` | 동일 | PASS |
| 12 | checksum 형식 오류 거부 | 400 `INVALID_REQUEST` | 동일 | PASS |
| 13 | checksum 불일치 거부 | 400 + REJECTED | 동일 | PASS |
| 14 | 크기 불일치 거부 | 400 + REJECTED | 동일 | PASS |
| 15 | 이미지가 아님 거부 | 400 + REJECTED | 동일 | PASS |
| 16 | 거부된 파일 재finalize | 409 `ALREADY_FINALIZED` | 동일 | PASS |
| 17 | 업로드 전 finalize | 422 `INVALID_STATE_TRANSITION` | 동일 | PASS |
| 18 | 타 사용자 finalize | 404 `RESOURCE_NOT_FOUND`, 상태 불변 | 동일 | PASS |
| 19 | 비로그인 presign | 401 `AUTH_REQUIRED` | 동일 | PASS |

거부 응답의 `details.rejectReason` 실제 값:

```
선언한 checksum 과 실제 내용이 다름
선언한 크기와 실제 크기가 다름
PNG · JPEG · WebP 이미지가 아님
```

### 2-3. DB 상태 확인

```
SELECT scan_status, count(*), 보존일수 FROM uploaded_files GROUP BY scan_status;

 scan_status | count | retention_days
-------------+-------+----------------
 CLEAN       |     1 |              7
 PENDING     |     1 |              7
 REJECTED    |     3 |              7
```

거부 사유가 행에 남고, storage key 는 `uploads/source/{playerId}/...` 로 소유자별로 갈린다.

### 2-4. 2단계에서 기록한 오류

없음. 테스트 3건이 한 번 실패했으나 원인은 **테스트 코드 결함**이었다
(거부 사유는 오류 봉투의 `details` 안에 있는데 최상위에서 읽었다). 제품 결함이 아니라
오류 기록 대상이 아니다. 같은 명령으로 재검증해 62/62 통과를 확인했다.

---

## 3단계: 생성 작업 사용자 API

상태: **구현·검증 완료 / 병합 대기**
브랜치: `feat/mvp3-generation-jobs` (2단계 브랜치 위에 스택)

### 3-1. 자동 테스트

```
cd backend
gradlew.bat clean test --console=plain
BUILD SUCCESSFUL
```

| 테스트 클래스 | tests | failures | errors |
|---|---|---|---|
| `AuthFlowTest` | 6 | 0 | 0 |
| `IslandSocketTest` | 4 | 0 | 0 |
| `MigrationAndConstraintTest` | 16 | 0 | 0 |
| `SeoulIslandApiTest` | 7 | 0 | 0 |
| `ShopApiTest` | 6 | 0 | 0 |
| `generation.job.GenerationJobApiTest` | 20 | 0 | 0 |
| `generation.upload.ImageProbeTest` | 9 | 0 | 0 |
| `generation.upload.UploadApiTest` | 14 | 0 | 0 |
| 합계 | **82** | **0** | **0** |

`GenerationJobApiTest` 의 입력 이미지는 2단계 업로드 경로(presign → PUT → finalize)를
실제로 지나 `CLEAN` 이 된 파일만 쓴다.

### 3-2. 실제 서버 스모크 (24/24 PASS)

| # | 시나리오 | 기대 | 실제 | 결과 |
|---|---|---|---|---|
| 1 | FRONT 1장 작업 생성 | 202 | 202 | PASS |
| 2 | 초기 상태 | QUEUED | QUEUED | PASS |
| 3 | outbox `GENERATION_JOB_QUEUED` 1건 | 1 | 1 | PASS |
| 4 | 작업 조회 | 200 | 200 | PASS |
| 5 | 모델명은 서버값 | Hunyuan3D-2mv | 동일 | PASS |
| 6 | 템플릿 버전은 서버값 | 1 | 1 | PASS |
| 7 | 동시 작업 제한 | 429 `GENERATION_LIMIT_EXCEEDED` | 동일 | PASS |
| 8 | QUEUED 취소 | 204 | 204 | PASS |
| 9 | 취소 후 DB 상태 | CANCELLED | CANCELLED | PASS |
| 10 | 종료된 작업 재취소 | 422 `INVALID_STATE_TRANSITION` | 동일 | PASS |
| 11 | 취소 작업 재시도 거부 | 409 `JOB_NOT_RETRYABLE` | 동일 | PASS |
| 12 | 4방향 작업 생성 | 202 | 202 | PASS |
| 13 | 입력 4장 조회 | 4 | 4 | PASS |
| 14 | FRONT 누락 거부 | 400 `INVALID_VIEW_SET` | 동일 | PASS |
| 15 | 방향 중복 거부 | 400 `INVALID_VIEW_SET` | 동일 | PASS |
| 16 | 같은 파일 두 방향 거부 | 400 `INVALID_VIEW_SET` | 동일 | PASS |
| 17 | 빈 입력 거부 | 400 `INVALID_REQUEST` | 동일 | PASS |
| 18 | CLEAN 아닌 파일 거부 | 422 `INVALID_STATE_TRANSITION` | 동일 | PASS |
| 19 | 타인 파일 거부 | 404 `RESOURCE_NOT_FOUND` | 동일 | PASS |
| 20 | 타인 작업 조회 거부 | 404 `RESOURCE_NOT_FOUND` | 동일 | PASS |
| 21 | 조작 필드 포함 생성 | 202 | 202 | PASS |
| 22 | 모델명 조작 무시 | Hunyuan3D-2mv | 동일 | PASS |
| 23 | 템플릿 버전 조작 무시 | 1 | 1 | PASS |
| 24 | 비로그인 거부 | 401 `AUTH_REQUIRED` | 동일 | PASS |

21~23 은 요청 본문에 `modelName`·`modelVersion`·`price`·`vehicleTemplateVersion`·`playerId` 를
일부러 넣고 보낸 결과다. 전부 무시되고 서버 값이 쓰였다.

### 3-3. 3단계에서 기록한 오류

없음. 자동 테스트 20건과 스모크 24건이 처음 실행에서 모두 통과했다.

---

## 4단계: AI Worker·내부 API

상태: **구현·검증 완료 / 병합 대기**
브랜치: `feat/mvp3-worker`

### 4-1. 자동 테스트

```
cd backend && gradlew.bat clean test     -> BUILD SUCCESSFUL, 105 tests / 0 failures
cd ai-worker && python -m unittest discover -s tests -v
   Ran 38 tests in 9.908s
   OK
```

백엔드 `WorkerApiTest` 23건 추가. Worker 38건은 GPU·네트워크 없이 돈다.

### 4-2. 실제 서버 스모크 (35/35 PASS)

인증 3 · claim 9 · heartbeat 4 · complete 8 · fail 4 · 임대 회수 5 · 기타 2.
주요 결과:

| 시나리오 | 기대 | 실제 |
|---|---|---|
| 자격 없음 / 틀린 비밀값 / 사용자 세션 | 401 | 401 |
| 빈 큐 claim | 204 | 204 |
| claim 성공 (임대 토큰·입력·업로드 티켓) | 200 | 200 |
| DB 에는 해시(64자)만, 평문 토큰 없음 | 해시만 | 해시만 |
| 중복 claim 차단 | 204 | 204 |
| 잘못된 토큰 heartbeat | 409 `LEASE_INVALID` | 동일 |
| 사용자 취소 → heartbeat 전달 | `cancelRequested=true` | 동일 |
| complete 정상 GLB | SUCCEEDED / PASSED | 동일 |
| complete 깨진 GLB | FAILED / FAILED | 동일 |
| complete 폴리곤 80,001 | FAILED | `폴리곤이 너무 많습니다: 80001 > 80000` |
| complete 길이 20m | FAILED | `길이가 너무 큽니다` |
| complete 보고 크기 불일치 | FAILED | 동일 |
| fail retryable + 예산 남음 | QUEUED, attempt 1 | 동일 |
| fail 예산 소진 | FAILED | 동일 |
| 만료 임대 자동 회수 | QUEUED | QUEUED |
| 회수 후 다른 worker 재할당 (새 토큰) | 같은 jobId | 동일 |
| 예산 소진 상태로 만료 | TIMEOUT | TIMEOUT |

### 4-3. 실제 AI Worker ↔ 백엔드 E2E

`ai-worker` 를 `GENERATION_PROVIDER=fake` 로 실제 백엔드에 붙여 한 건 완주시켰다.

```
INFO worker ready: id=gpu-01 provider=fake backend=http://localhost:18080 secret=<redacted:45d1511b>
INFO claimed job 3129105d-… (type=IMAGE_TO_VEHICLE model=Hunyuan3D-2mv/hunyuan3d-dit-v2-mv-turbo
     attempt=0 lease=<redacted:33cc62c0>)
INFO downloaded 188 bytes from http://localhost:9000/seoulisland/…#71fdd27a
INFO uploaded 5936 bytes as file 1e997a50-… to http://localhost:9000/seoulisland/…#6857f720
INFO uploaded 5174 bytes as file a1977ada-… to http://localhost:9000/seoulisland/…#37ceb453
INFO job 3129105d-… finished: completed status=SUCCEEDED validation=PASSED
```

로그에 비밀값·임대 토큰·presigned URL 전체가 남지 않는다 (`<redacted:…>`, `…#해시`).

DB 확인:

```
  status   | validation_status | polygon_count | file_size_bytes | width_m | height_m | length_m
-----------+-------------------+---------------+-----------------+---------+----------+----------
 SUCCEEDED | PASSED            |           280 |            5936 |   2.795 |    2.293 |    4.300

      purpose      | scan_status | measured
-------------------+-------------+----------
 THUMBNAIL         | CLEAN       | t
 GENERATION_RESULT | CLEAN       | t
```

`length_m = 4.300` 은 `TARGET_CAR_LENGTH_M` 과 정확히 같다 — 미터 정규화가 실제로 적용됐다.

### 4-4. 실제 Hunyuan 생성 — 미실행 (환경 제약)

`tencent/Hunyuan3D-2mv` 가중치와 `Hunyuan3D-2` 체크아웃이 이 머신에 없다
(`ERR-20261019-004`). 실행 경로 코드는 `3-design/tools/hunyuan-local/server.py` 에서
그대로 이식했고 설치 절차는 `ai-worker/README.md` 에 있지만,
**실제 GPU 생성은 수행하지 않았으므로 성공으로 표시하지 않는다.**

### 4-5. 4단계에서 기록한 오류

`ERR-20261019-012` — `@Scheduled` 메서드가 `@Transactional` 메서드를 자기호출해 프록시를
우회, 임대 회수 결과가 커밋되지 않았다. 스모크에서 발견(단위 테스트는 프록시로 호출해
통과했다). 수정 후 스케줄러 진입점을 직접 호출하는 회귀 테스트를 추가했다.

---

## 5단계: GLB 검증·Artifact

상태: **구현·검증 완료 / 병합 대기**
브랜치: `feat/mvp3-glb-validation`

### 5-1. 자동 테스트

```
cd backend && gradlew.bat clean test     -> BUILD SUCCESSFUL, 132 tests / 0 failures
```

`GlbValidatorTest` 21건(컨테이너 없이 순수 바이트), `ArtifactPreviewTest` 6건(실서버) 추가.

### 5-2. 실제 서버 스모크 (16/16 PASS)

| 시나리오 | 결과 |
|---|---|
| 정상 GLB 통과 | PASSED |
| 미리보기 URL 발급 | 발급됨 |
| 썸네일 URL 발급 | 발급됨 |
| 저장 키 미노출 | 응답에 `storageKey` 없음 |
| 미리보기 URL 로 실제 GLB 수신 | 업로드한 바이트와 동일 |
| 깨진 GLB | `GLB 파일이 너무 짧습니다.` |
| FAILED 결과엔 미리보기 없음 | `previewUrl=null` |
| 무한대 포함 | `좌표에 NaN 또는 무한대가 들어 있습니다.` |
| 외부 URI | `외부 참조(buffers.uri)를 포함하고 있습니다: https://example.invalid/x.bin` |
| 스크립트 | `스크립트로 보이는 내용이 들어 있습니다: javascript:` |
| 공중에 뜬 모델 | `바닥이 y=0 에 닿지 않습니다: minY=0.5000m (허용 0.0200m)` |
| 과대 폴리곤 | `폴리곤이 너무 많습니다: 80001 > 80000` |
| 과대 크기 | `길이가 너무 큽니다: 20.000m > 6.500m` |
| 보고 치수 거짓 | `보고한 길이(3.000m)가 실제(4.300m)와 다릅니다.` |
| 애니메이션 포함 | `애니메이션 개수가 너무 많습니다: 1 > 0` |

> 무한대 케이스는 처음에 `GLB 의 JSON 청크를 읽을 수 없습니다.` 로 걸렸다. 파이썬 `json`
> 모듈이 비표준 `Infinity` 리터럴을 쓰는 바람에 JSON 파싱 단계에서 먼저 막힌 것이다.
> 거부된다는 결과는 같지만 어느 검사가 동작했는지 확인하려고, `1e400` 을 텍스트로 직접
> 넣어 "파싱은 되지만 값이 무한대"인 파일로 다시 확인했다:
> `['좌표에 NaN 또는 무한대가 들어 있습니다.', '높이가 너무 큽니다: Infinitym > 2.800m', ...]`

### 5-3. 5단계에서 기록한 오류

제품 결함 없음. 기존 `WorkerApiTest` 2건이 실패했는데, 검증이 깊어져 4단계의 최소 GLB
픽스처(POSITION 접근자 없음)가 더는 통과하지 못한 것이다. **계약이 의도대로 강해진
결과이므로 테스트를 약화하지 않고 실제 GLB 픽스처로 교체했다.**
`애니메이션가` 조사 오류 1건도 함께 고쳤다(`%s 개수가 너무 많습니다`).

---

## 6단계: 결제·차량 자산·활성 차량

상태: **구현·검증 완료 / 병합 대기**
브랜치: `feat/mvp3-save-payment`

### 6-1. 자동 테스트

```
cd backend && gradlew.bat clean test     -> BUILD SUCCESSFUL, 151 tests / 0 failures
```

`SaveApiTest` 19건 추가. 동시성 2건은 실제로 4개 스레드가 같은 서버를 동시에 때린다.

### 6-2. 실제 서버 스모크 (27/27 PASS)

| 시나리오 | 기대 | 실제 |
|---|---|---|
| 정상 저장 | 201 | 201 |
| 코인 1회 차감 (1000 → 500) | 500 | 500 |
| 가격은 서버값 | 500 | 500 |
| 자산 ACTIVE | 1건 | 1건 |
| 차량 상세 생성 | 1건 | 1건 |
| 자산 파일 (GLB·썸네일) | 2건 | 2건 |
| 소유권 이력 CREATE | 1건 | 1건 |
| 코인 원장 | 1줄 | 1줄 |
| 구매 파일 영구보관 (`expires_at IS NULL`) | 만료 대상 0건 | 0건 |
| 같은 키 재요청 → 동일 응답 | 동일 | 동일 |
| 재요청해도 차감 1회 | 500 | 500 |
| 같은 키 다른 작업 | 409 `IDEMPOTENCY_KEY_REUSED` | 동일 |
| 다른 키로 같은 작업 | 409 `ALREADY_PURCHASED` | 동일 |
| 코인 부족 | 422 `INSUFFICIENT_COIN` | 동일 |
| 실패 시 차감 없음 | 100 | 100 |
| 검사 실패 결과 저장 | 422 `ARTIFACT_NOT_READY` | 동일 |
| 타인 작업 저장 | 404 `RESOURCE_NOT_FOUND` | 동일 |
| 멱등성 키 누락 | 400 `INVALID_REQUEST` | 동일 |
| **다른 키 4스레드 동시 저장** | 성공 1회 | `[201, 409, 409, 409]` |
| **동시 저장 차감** | 1회 (2000 → 1500) | 1500 |
| 내 차 목록 | 200, 1대 | 동일 |
| GLB signed URL | 발급됨 | 발급됨 |
| 저장 키 미노출 | 없음 | 없음 |
| 활성 차량 선택 | 200 | 200 |
| 타인 차량 선택 | 404 | 404 |
| 월드당 1대 | 1건 | 1건 |

### 6-3. 6단계에서 기록한 오류

`ERR-20261019-013` — `GET /api/v1/me/assets` 가 500 이었다. `open-in-view=false` 인데
컨트롤러가 트랜잭션 밖에서 `VehicleTemplate` 프록시를 건드려
`LazyInitializationException` 이 났다. 목록 조립을 서비스의 읽기 트랜잭션 안으로 옮겼다.

---

## 7단계: 장애 대응·보안·전체 통합

상태: **구현·검증 완료 / 병합 대기**
브랜치: `feat/mvp3-operations` — MR !48

### 7-1. 자동 테스트

```
cd backend && gradlew.bat clean test     -> BUILD SUCCESSFUL, 171 tests / 0 failures
cd ai-worker && python -m unittest discover -s tests   -> OK, 38 tests
```

7단계에서 늘어난 20건:

| 테스트 클래스 | 건수 | 무엇을 지키는가 |
|---|---|---|
| `EndToEndFlowTest` | 4 | 20단계 전체 흐름 한 번에 + worker 사망·사용자 취소·상태 영속 |
| `RetentionCleanupTest` | 4 | 만료 정리, 멱등성, **구매분 제외**, 정리된 결과의 미리보기 억제 |
| `RateLimitTest` | 4 | 429 발생, 재시도 안내, 창 경과 후 해제, 조회는 제외 |
| `SecurityHardeningTest` | 8 | 남의 작업·파일·자산 404, storage key 미노출, 내부 API 차단, 오류 형식 통일, actuator 노출 범위 |

### 7-2. 실제 서버 20단계 전체 흐름

사전 조건: `docker compose up -d` (postgres + objectstorage), 백엔드 `SERVER_PORT=18080`.

| # | 단계 | 결과 | 확인한 값 |
|---|---|---|---|
| 1 | 사용자 생성/로그인 | PASS | `POST /auth/signup` 201 → `/auth/login` 200 → `/me` 200 |
| 2 | FRONT 이미지 presign | PASS | 201 + `uploadUrl` |
| 3 | Object Storage 직접 업로드 | PASS | 200 (백엔드를 거치지 않음) |
| 4 | finalize | PASS | `scanStatus=CLEAN`, 실측 160x90 |
| 5 | generation job 생성 | PASS | 202 + `jobId`, outbox 1건 |
| 6 | Worker claim | PASS | 200 + 임대 토큰, 같은 `jobId` |
| 7 | AI 생성 | PASS | 검증된 fake (868B GLB, 4.30x1.45x1.80m) |
| 8 | heartbeat | PASS | 3회 200, `cancelRequested=false` |
| 9 | GLB·썸네일 업로드 | PASS | presigned PUT 200 |
| 10 | complete | PASS | `status=SUCCEEDED` |
| 11 | artifact 검증 | PASS | `validationStatus=PASSED` |
| 12 | 사용자 상태 조회 | PASS | 200 `SUCCEEDED` |
| 13 | 미리보기 URL 발급 | PASS | 서명 URL 200, 바이트 일치 |
| 14 | Idempotency-Key 저장 | PASS | 201 + `assetId` |
| 15 | 코인 1회 차감 | PASS | 잔액 1000 → 500, 원장 1건 |
| 16 | 차량 자산 생성 | PASS | `vehicle_instances` 1건 |
| 17 | 내 차량 목록 | PASS | 200, 1건 |
| 18 | 활성 차량 선택 | PASS | 200 |
| 19 | 같은 키 재요청 | PASS | 같은 응답, 잔액 500 유지 |
| 20 | 만료 정리 후 구매 차량 유지 | PASS | 임시 86건 정리, **구매분 0건 정리**, GLB 200 |

### 7-3. 장애·보안 시나리오 14종

| # | 시나리오 | 결과 | 확인한 값 |
|---|---|---|---|
| F1 | worker 사망 → 임대 만료 자동 회수 | PASS | 18초 뒤 `QUEUED` 복귀 |
| F2 | 회수된 작업 재할당 | PASS | 다른 claim 이 같은 `jobId` 획득 |
| F3 | 만료된 임대 토큰으로 보고 | PASS | 409 `LEASE_INVALID` |
| F4 | 사용자 취소가 heartbeat 로 전달 | PASS | `cancelRequested=true` |
| F5 | 남의 작업 조회 | PASS | 404 (403 이 아님 — 존재 여부를 숨긴다) |
| F6 | 내부 API 접근 차단 | PASS | 무자격 401 / 틀린 비밀 401 / 사용자 세션 401 |
| F7 | 호출 빈도 제한 | PASS | 61번째 요청에서 429 + `Retry-After` |
| F8 | 운영 엔드포인트 노출 범위 | PASS | `/actuator/health` 200, `/actuator/metrics` 익명 401 · 로그인 200 |
| F9 | 서버 재시작 후 상태 유지 | PASS | 재시작 뒤에도 `SUCCEEDED` 조회 |
| F10 | Object Storage 장애 | PASS | 503 `STORAGE_UNAVAILABLE` + `details.retryable=true` |
| F11 | 스토리지가 죽어도 나머지 기능 유지 | PASS | `/me` 200, `/me/assets` 200 |
| F12 | 스토리지 복구 후 정상 동작 | PASS | 업로드 200, finalize 200 `CLEAN` |
| F13 | 잘못된 GLB | PASS | `validationStatus=FAILED`, 저장 시 422 `ARTIFACT_NOT_READY` |
| F14 | 동시 저장 (키 4개 동시) | PASS | `[201,409,409,409]`, 잔액 500, 원장 1건 |

### 7-4. 관측 확인

```
GET /actuator/metrics/generation.job.transition
  -> tags: status=[QUEUED], reason=[LEASE_EXPIRED], COUNT=1
GET /actuator/metrics/generation.job.duration
  -> COUNT=1, TOTAL_TIME=14.152s
```

서버 로그 (`generation.ops`):

```
event=job_succeeded jobId=4807969b-... status=SUCCEEDED worker=gpu-01 reason=- durationMs=358 requestId=...
event=job_queued    jobId=69476eaf-... status=QUEUED    worker=-      reason=LEASE_EXPIRED durationMs=14152
```

`grep` 으로 worker secret·임대 토큰을 찾아봤으나 **로그에 전혀 나타나지 않는다**.
worker 는 `workerId` 로만 식별된다.

### 7-5. 합계

**20/20 + 14/14 전부 PASS.**

F10 은 이 단계에서 **처음 발견한 제품 결함**이다 (ERR-20261019-017). 스토리지 장애가
`500 INTERNAL_ERROR` 로 나가고 있었다 — 클라이언트 입장에서 "재시도해도 소용없음"이라는
뜻이라 복구 가능한 장애에서 사용자가 포기하게 된다. 503 + `retryable` 로 고치고
`StorageOutageTest` 로 회귀를 막았다.


---

## 8단계(추가): 그려서 타기 — 브라우저 실제 확인

상태: **확인 완료** / 브랜치 `feat/draw-my-car`

자동 테스트로는 "그림을 그려서 섬에서 탄다"를 증명할 수 없다. 실제 브라우저에서
사람이 하는 것과 같은 순서로 돌렸다 (Chromium 자동 조작, 1280x800).

| # | 단계 | 결과 | 확인한 값 |
|---|---|---|---|
| 1 | 회원가입·로그인 | PASS | 201 / 200 |
| 2 | 섬 입장 | PASS | 주민 만들기 → 월드 HUD |
| 3 | `G` 로 차 만들기 창 | PASS | 그리기 판 표시 |
| 4 | 자동차 그리기 | PASS | 차체·창문·바퀴 4획 |
| 5 | 이 그림으로 만들기 | PASS | presign → 스토리지 직접 PUT → finalize |
| 6 | 생성 작업 접수 | PASS | 202, `QUEUED` |
| 7 | 진행률 표시 | PASS | `차례를 기다리는 중` → 진행 막대 |
| 8 | 생성 완료 | PASS | `SUCCEEDED` |
| 9 | 3D 미리보기 | PASS | 표시됨, 드래그 회전 |
| 10 | 치수 표시 | PASS | 길이 4.30m · 폭 1.80m · 높이 1.45m |
| 11 | 저장(결제) | PASS | **2,000 → 1,500 벨** |
| 12 | 내 차 목록 | PASS | 내 차 (1), 썸네일 표시 |
| 13 | 차 고르기 | PASS | 활성 차량 지정 |
| 14 | 섬에서 `V` | PASS | **기본 분홍차가 아니라 내가 만든 차** |
| 15 | 바퀴 붙음 | PASS | `attachment.wheels` 적용 |
| 16 | `E` 탑승 | PASS | 속도계 표시 |
| 17 | `W`+`Shift` 주행 | PASS | `5 km/h`, 섬을 가로질러 이동 |

**17/17 PASS.**

### 브라우저에서 확인한 중요한 한 가지

프론트에서 스토리지로 **직접 올리는 CORS** 가 되는지 먼저 확인했다. 앞 단계 스모크는
전부 Python 으로 했기 때문에 브라우저에서 막힐 가능성이 남아 있었다.

```
fetch(presign.uploadUrl, { method: 'PUT', headers, body })  ->  200
```

### 쓴 도구

가중치가 없어 실제 Hunyuan 대신 테스트 worker 를 띄웠다. **실제 worker 와 같은
`/internal/v1` 계약**을 쓰고, 다른 점은 GPU 대신 규약(앞 +Z · 바닥 y=0 · m 단위)을
지키는 고정 GLB 를 돌려준다는 것뿐이다. 저장소에 넣지 않은 일회용 스크립트다.
