# MVP 3 AI 자동차 구현 체크리스트

- 기준일: 2026-10-19
- 대상 설계: `docs/mvp.md` §7·§8·§13(MVP 3), `docs/erd-api-design.md` §12.1
- 참고 구현: `C:\Users\jngbn\Downloads\3-design` (`tools/hunyuan-local/`)
- 규칙: `docs/convention/GIT_CONVENTION.md`, `docs/convention/JIRA_CONVENTION.md`
- 오류 기록: `docs/mvp3/ERROR_LOG.md`
- 스모크 기록: `docs/mvp3/SMOKE_TEST.md`

체크박스는 **실제 명령 실행 결과를 `SMOKE_TEST.md`에 남긴 뒤에만** `[x]`로 바꾼다.
명령을 돌리지 않은 항목은 `[ ]`로 둔다.

---

## 0. 사전 조사 결과 (2026-10-19)

### 0.1 저장소 상태

| 항목 | 값 |
|---|---|
| 작업 브랜치 | `docs/mvp4-api-db-contract` (origin과 동일, `d301d15`) |
| 통합 브랜치 | `develop` = `origin/develop` = `7c21550` |
| 릴리스 브랜치 | `origin/main` = `a636bf9` (로컬 `main`은 `5e9068f`로 4커밋 뒤처짐) |
| 미추적 파일 | 없음 (`git status --porcelain` 공백) |
| 스테이지 변경 | 없음 |
| 로컬 `.env` | 없음 (`.env.example`만 존재) |

> 기존 사용자 변경사항·미추적 파일이 **없음**을 확인했다. 따라서 이번 작업으로 덮어쓸 사용자 작업물이 없다.
> 그래도 `git reset --hard`, 강제 checkout, 파일 삭제는 사용하지 않는다.

### 0.2 기준선 테스트 (구현 전)

```
cd backend && gradlew.bat test --console=plain
```

| 테스트 클래스 | tests | failures | errors |
|---|---|---|---|
| `IslandSocketTest` | 4 | 0 | 0 |
| `SeoulIslandApiTest` | 7 | 0 | 0 |
| `ShopApiTest` | 6 | 0 | 0 |
| **합계** | **17** | **0** | **0** |

`BUILD SUCCESSFUL in 40s`. 기준선은 전부 통과 상태다.

### 0.3 설계 문서 ↔ 실제 코드 차이 (DELTA)

| # | 항목 | 설계 문서 | 실제 코드 | 처리 |
|---|---|---|---|---|
| D-01 | DB | PostgreSQL + Flyway, `ddl-auto=validate` (`erd-api-design.md:991`) | H2 파일(local)·H2 메모리(test)·MySQL(prod), `ddl-auto=update`, Flyway 없음 | 1단계에서 전환 |
| D-02 | 인증 | 세션 쿠키 + Spring Session JDBC, `accounts`/`auth_identities`/`players` (`erd-api-design.md:648`) | 인증 전무. `Player.nickname` 업서트만 존재 | 1단계에서 MVP3 선행 기반으로 구현 |
| D-03 | 식별자 | `players.id` UUID (`erd-api-design.md:324`) | `player.id` BIGINT IDENTITY | 신규 `players` 테이블을 UUID로 만들고 레거시 `player`는 분리 유지 |
| D-04 | 코인 | `players.coin_balance` + `coin_transactions` 원장 + `business_operations` | `Player.coins` 직접 증감, 원장 없음 | 1단계에서 원장·멱등성 테이블 추가 |
| D-05 | 오류 형식 | `{code, message, requestId, details}` (`erd-api-design.md:673`) | `record ErrorResponse(int status, String message)` | `/api/v1`·`/internal/v1` 전용 advice를 추가하고 레거시 `/api`는 유지 |
| D-06 | API 버전 | `/api/v1` | `/api`만 존재. `/api/v1` 컨트롤러 0개 | 신규 기능은 전부 `/api/v1` |
| D-07 | 프론트 선행 | — | `frontend/src/api/authApi.js`·`questApi.js`가 이미 `/api/v1/auth`·`/api/v1/me/*` 호출 (백엔드 미구현) | 1단계에서 auth 계약을 맞춰 구현 |
| D-08 | MVP3 DDL | 없음 — 논리 컬럼 목록만 존재 | — | Flyway `V1~V4`를 **단일 정본**으로 작성. 별도 `docs/db/mvp3-postgresql.sql`은 드리프트 때문에 만들지 않음 (`docs/db/README.md`) |
| D-09 | MVP3 API 본문 | `/save`만 JSON 예시 존재. 나머지 12개는 산문 | — | `docs/api/mvp3-generation-api.md`를 신규 작성해 계약 고정 |
| D-10 | GLB 기하 규약 | **문서 어디에도 Y-up·앞 +Z·바닥 y=0·미터 규정이 없음** (`*_m` 컬럼 접미사만 단서) | — | 지시서 기준(Y-up/+Z/ y=0/m)을 채택하고 `vehicle_templates.limit_config_json`에 수치를 고정 |
| D-11 | `coin_transactions` 유일 조건 | `(business_operation_id, leg_type, player_id)` (`mvp.md:195`) vs `(business_operation_id, player_id, reason_type)` (`erd:394`) — 상충 | — | `leg_type` 포함 버전 채택 (MVP4 3-leg 결제 표현 가능) |
| D-12 | `business_operations` 컬럼명 | `response_body_json` (`mvp.md:175`) vs `response_body` (`erd:346`) — 상충 | — | `response_body_json JSONB` 채택 (`*_json` 접미사 일관성) |
| D-13 | 오류 코드 어휘 | `mvp.md`: `INVALID_REQUEST`/`AUTH_REQUIRED`/`NOT_OWNER`/`RESOURCE_NOT_FOUND` vs `docs/api/mvp4-marketplace-api.md`: `VALIDATION_FAILED`/`AUTHENTICATION_REQUIRED`/`FORBIDDEN`/`NOT_FOUND` — 상충 | — | `mvp.md` §13.2 어휘 채택 (MVP1~8 마스터 문서가 상위) |
| D-14 | `uploaded_files` 상태 | MVP3: `PENDING/CLEAN/REJECTED` (`mvp.md:373`) vs MVP4: 8단계 수명주기 (`mvp4.md:206`) | — | MVP3는 3값 유지. MVP4에서 확장 |
| D-15 | `asset_files` PK | `mvp.md:438`은 복합키만. `docs/db/mvp4-postgresql.sql:57`은 `asset_files(id)` FK 참조 | — | 대리키 `id UUID PK` + `UNIQUE(asset_id, file_role)` |
| D-16 | `outbox_events.status` | 값 미정의 | — | `PENDING/PROCESSING/SENT/FAILED` 채택 |
| D-17 | 재시도 카운터 | 시스템 자동 2회 vs 사용자 `/retry` 횟수 제한이 `attempt_count` 하나를 공유 | — | `attempt_count`(시스템)와 `user_retry_count`(사용자)를 분리 |
| D-18 | 가격 | "자동차 저장 가격" 수치 미정 (`mvp.md:1059`) | — | `vehicle_templates.template_item_id` → `item_definitions.base_price`에서 조회. 기본 시드 500 |
| D-19 | 프론트 차량 | `origin/feat/drive-car`의 `frontend/src/game/car.js`가 `DEFAULT_TEMPLATE`·`setTemplate`·`setBody` 훅 보유 | 현재 브랜치에는 없음 | 프론트는 수정하지 않음. 백엔드가 같은 필드명을 제공 |
| D-20 | `generation_jobs` 오류 컬럼 | `error_code`만 존재 | — | 운영 추적을 위해 `error_message VARCHAR(500)` 추가 |
| D-21 | requestId 전달 헤더 | 본문 필드만 규정, 헤더 이름 없음 | — | `X-Request-Id` 채택 (요청값은 길이·문자 검사 후 재사용, 아니면 새로 발급) |
| D-22 | worker lease 오류 코드 | 목록에 없음 | — | `409 LEASE_INVALID` 신설 (worker·토큰 불일치 또는 만료) |
| D-23 | CSRF | "상태 변경 요청: CSRF 방어 적용" (`erd-api-design.md:650`) | 이미 병합된 `frontend/src/api/v1.js`가 토큰을 보내지 않음 | **이번 범위에서 CSRF 토큰 검사를 끔.** 대신 세션 쿠키 `SameSite=Lax` + CORS 출처 명시 허용목록(`allowCredentials(true)`라 `*` 불가)으로 방어. 프론트에 토큰 전송을 넣을 수 있게 되면 다시 켠다 |
| D-24 | 세션 저장 | `auth_sessions` 테이블(`mvp.md:166`) vs Spring Session JDBC(`erd-api-design.md:649`) — 상충 | — | Spring Session JDBC 채택 (물리 설계가 더 구체적). `spring_session`·`spring_session_attributes`를 `V1`에서 생성 |
| D-25 | 로컬 Object Storage | MinIO (`erd-api-design.md` §14 구성도엔 미명시) | MinIO 이미지를 익명으로 받을 수 없음 | 로컬은 `adobe/s3mock`. 백엔드 코드는 동일, `STORAGE_ENDPOINT`만 다름 (`ERR-20261019-009`) |
| D-26 | 생성 비용 | "생성·미리보기 무료, 저장 시에만 결제" (`mvp.md:790`), 유료 장기 작업은 `coin_holds`(`mvp.md:206`) | 저장·상점이 `coin_balance` 를 그대로 보고 차감 → hold 모델이면 묶인 코인을 써 버림 | 접수 때 `app.generation.cost-coins` 즉시 차감 → 성공 `CAPTURED` / 실패·시간초과·취소 `REFUNDED`(REFUND 원장). `generation_charges`(V19) 신설, 유료 설정이면 접수에 `Idempotency-Key` 필수 (`docs/MVP_STATUS.md`) |

### 0.4 `3-design` 재사용 범위

| 재사용 | 출처 | 비고 |
|---|---|---|
| `load_pipeline()` (Hunyuan3D-2mv + FlashVDM + low-VRAM 보정) | `tools/hunyuan-local/server.py:47-69` | 그대로 이식 |
| `decode_views()` (4방향 입력, FRONT 필수, rembg 자동 누끼) | `server.py:72-87` | base64 → 다운로드 바이트로 변경 |
| 추론 호출 kwargs | `server.py:140-148` | `output_type="trimesh"`, `[0]` 인덱싱 포함 |
| VRAM 정리 | `server.py:149-151` | `_all_hooks` offload + `empty_cache()` |
| 색 전사 전체 | `tools/hunyuan-local/photo_colors.py` (148줄) | 그대로 이식 |
| 환경 변수 전처리 | `server.py:93-99` | `HF_HOME`/`HY3DGEN_MODELS`/`U2NET_HOME`/`NUMBA_DISABLE_JIT` |
| 의존성 목록 | `tools/hunyuan-local/setup.ts:24-39, 63-82` | `requirements.txt`로 전환 (+ `scipy`·`pillow` 명시) |
| GLB magic 검사 | `src/web/hunyuan.ts:324-329` | 백엔드 검증기로 이식 |
| 입력 한도 | `src/web/hunyuan.ts:168-201` | 12MB/장, 1,600만 픽셀 |

| 재사용 안 함 | 출처 | 이유 |
|---|---|---|
| `BaseHTTPRequestHandler`/`HTTPServer` | `server.py:30,111-187` | Worker가 백엔드에서 당겨오는 구조로 대체 |
| in-memory job Map·`active` 플래그·`/api/hunyuan/*` | `src/web/hunyuan.ts:202-351` | 작업 상태는 PostgreSQL이 소유 |
| HF Space·Gradio 폴백 | `src/generate/hunyuan.ts`, `gradio.ts` | "외부 AI 서비스로 자동 전환하지 않는다"(`mvp.md:456`) |
| 웹 서버·뷰어·공유 터널 | `src/web/server.ts`, `cad/`, `tools/share.ps1` | 범위 밖 |
| `proportionScale()` | `src/reconstruct/finish.ts:24-40` | 6-view 실루엣 분석 파이프라인이 MVP3에 없음 |

**신규 구현 필요(참고 프로젝트에 없음):** Y-up 보정, 앞 +Z 정렬, 바닥 y=0 이동, 미터 스케일. `3-design`에는 bbox 중심 정렬과 상대 비율 보정만 있다.

### 0.5 선행 조건·권한 제약

| # | 제약 | 상태 |
|---|---|---|
| C-01 | MVP2 백엔드 기반(PostgreSQL·Flyway·인증·코인 원장)이 **어느 브랜치에도 없음** (`origin/main`·`origin/feat/drive-car` 모두 프론트 전용) | 1단계 범위에 포함 — `ERR-20261019-001` |
| C-02 | `.gitlab-ci.yml` 없음 → CI 파이프라인이 존재하지 않음 | 1단계에서 추가 — `ERR-20261019-002` |
| C-03 | `glab`/`gh` CLI 없음, GitLab 토큰 없음 → **MR 병합 자동 수행 불가** | push option으로 MR 생성, 병합은 사용자 조치 — `ERR-20261019-003` |
| C-04 | Hunyuan3D-2mv 가중치 미설치 (`D:\hf-cache\hub`에 해당 repo 없음), Hunyuan3D-2 체크아웃 없음 | 실제 생성은 환경 제약으로 기록 — `ERR-20261019-004` |
| C-05 | GPU는 존재 (RTX 4060 8GB) → `--low-vram` 경로 필요 | 4단계에서 반영 |

---

## 1단계: DB·스토리지 기반

### 시작 전 점검
- [x] `git status` / 브랜치 / remote / 최신 커밋 확인 (§0.1)
- [x] 기존 변경사항·미추적 파일 기록 (없음)
- [x] `docs/convention/GIT_CONVENTION.md` 확인
- [x] `git fetch --all --prune` 수행
- [x] 현재 DB가 H2/MySQL 데모 구조인지 확인 (H2 file/mem + MySQL prod, `ddl-auto=update`)
- [x] PostgreSQL/Flyway 도입 상태 확인 (compose.yml만 PostgreSQL, 백엔드 미연결, Flyway 없음)
- [x] 기존 `Player` 코인 구조 확인 (`Player.coins long` + `earn`/`spend`, 원장 없음)
- [x] `docs/db` 기존 SQL 보존 확인 (`mvp4-postgresql.sql` 유지, 수정 금지)
- [x] API/ERD 문서와 실제 테이블 차이 기록 (§0.3)
- [x] 예상 가능 오류·선행 조건 기록 (§0.5)
- [x] 기존 테스트 실행 후 시작 시점 상태 기록 (§0.2, 17/17 통과)
- [x] 문제점을 `ERROR_LOG.md`에 선기록

#### 이 단계에서 예상되는 오류
| 위험 | 선행 조건 | 대응 |
|---|---|---|
| `ddl-auto=validate` 전환 시 레거시 엔티티(`player`,`player_item`,`game_record`) 검증 실패 | 레거시 테이블도 Flyway로 생성 | V1 마이그레이션에 레거시 테이블 포함 |
| `@Lob String`이 PostgreSQL에서 `oid`로 매핑되어 읽기 실패 | — | `@JdbcTypeCode(SqlTypes.LONGVARCHAR)` 또는 `text` 컬럼 |
| H2 기준 기존 17개 테스트가 PostgreSQL에서 깨짐 | Testcontainers 기동 | 전 테스트를 PostgreSQL로 이관 후 재실행 |
| `docker compose up` 실패 (`DB_PASSWORD` 미설정) | `.env` 생성 | `.env`는 커밋하지 않음 |
| 신규 의존성 다운로드 실패 (오프라인) | 네트워크 | 실패 시 `ERROR_LOG.md` 기록 |

### 구현 항목
- [x] `build.gradle`: PostgreSQL 드라이버·Flyway·Spring Security·Spring Session JDBC·S3 클라이언트·Testcontainers 추가
- [x] `application.yml`: PostgreSQL 기본 프로파일, `ddl-auto: validate`, Flyway 설정, 스토리지·생성·Worker 설정(전부 환경 변수)
- [x] `compose.yml`: S3 호환 Object Storage + 버킷 초기화 서비스 추가 (MinIO → S3Mock, `ERR-20261019-009`)
- [x] `.env.example`: 신규 환경 변수 추가 (자리표시자만, 실제 비밀값 없음)
- [x] Flyway `V1__foundation.sql`: `content_versions`, `worlds`, `accounts`, `auth_identities`, `players`, `item_definitions`, `business_operations`, `coin_transactions`, `owned_assets`, `asset_transfers`, `outbox_events`, `spring_session*`
- [x] Flyway `V2__mvp3_generation.sql`: `uploaded_files`, `vehicle_templates`, `asset_style_profiles`, `generation_jobs`, `generation_job_inputs`, `generation_artifacts`, `generated_assets`, `asset_files`, `vehicle_instances`, `player_vehicle_selections`
- [x] Flyway `V3__legacy_demo.sql`: `player`, `player_item`, `game_record`
- [x] Flyway `V4__seed_mvp3.sql`: 기본 `content_versions`·`worlds`·`item_definitions`·`vehicle_templates`·`asset_style_profiles`
- [x] UUID PK, 상태 CHECK, UNIQUE, FK, 인덱스, partial unique index 구현
- [x] JPA 엔티티·리포지터리 작성 (`ddl-auto=validate` 통과)
- [x] S3 호환 Object Storage 추상화(`ObjectStorage`) + `S3ObjectStorage` 구현
- [x] MVP3 선행 기반: 세션 인증(`/api/v1/auth/signup|login|logout`, `/api/v1/me`)과 공통 오류 형식(`code`/`message`/`requestId`/`details`) — `ERR-20261019-001`
- [x] `.gitlab-ci.yml` · `.gitlab/merge_request_templates/Default.md` — `ERR-20261019-002`
- [x] 스키마 정본 문서화 → `docs/db/README.md`

> **문서화 방식 변경(D-08 수정):** 원래 `docs/db/mvp3-postgresql.sql`을 따로 쓰려 했으나, 실제 적용되는 Flyway 마이그레이션과 내용이 둘로 갈라져 서로 어긋난다.
> MVP3는 MVP4 초안과 달리 **적용 가능한 SQL이 이미 저장소 안에** 있으므로 `backend/src/main/resources/db/migration/`을 단일 정본으로 두고,
> 설계 의도와 문서와 다른 결정은 각 마이그레이션 상단 주석 + 이 문서 §0.3에 적었다. 근거는 `docs/db/README.md`.

### 자동 테스트
- [x] Flyway 마이그레이션이 빈 DB에 적용됨 (Testcontainers) — `마이그레이션이_모두_적용된다`
- [x] 재기동 시 마이그레이션 재실행 오류 없음 — `재기동시_재실행되지_않는다`
- [x] `ddl-auto=validate` 통과 (스키마 ↔ 엔티티 일치) — 컨텍스트 기동 자체가 검증
- [x] MVP3 테이블 15종 존재 — `필요한_테이블이_모두_있다`
- [x] 기본 차량 템플릿 조회 가능 — `기본_차량_템플릿을_읽는다`
- [x] `players.coin_balance < 0` CHECK 위반 차단
- [x] `vehicle_templates (code, version)` UNIQUE 위반 차단
- [x] `generation_jobs.status` CHECK 위반 차단
- [x] 사용자당 실행 중 작업 1개 partial unique index 차단
- [x] `generation_job_inputs (job, view_role)` · `(job, file)` UNIQUE 위반 차단
- [x] 미검증 파일의 `CLEAN` 승격 차단
- [x] 미측정 artifact 의 `PASSED` 차단
- [x] 같은 작업 결과 중복 구매 차단
- [x] 월드별 활성 차량 중복 차단
- [x] 멱등성 키 중복 차단
- [x] 반쪽짜리 lease 차단
- [x] 인증 흐름 회귀 테스트 (`AuthFlowTest`, 실서버) — `ERR-20261019-006` 재발 방지
- [x] 기존 17개 테스트가 PostgreSQL에서 통과

### 스모크 테스트
- [x] PostgreSQL 기동 (`docker compose up -d`)
- [x] Object Storage 기동 + 버킷 생성 확인
- [x] 애플리케이션 기동 성공
- [x] 빈 DB에서 Flyway 적용 성공 (`Successfully applied 4 migrations`)
- [x] 재기동 시 오류 없음 (`Migrating` 로그 없음, history 4건 유지)
- [x] 기본 차량 템플릿 조회 가능 (가격 500, 폴리곤 상한 80000, 앞 `+Z`)
- [x] DB 제약조건 위반이 실제로 차단됨
- [x] 인증 흐름 `signup → login → me → logout` 및 음수 경로 4종
- [x] 레거시 `/api` 동작·오류 형식 유지
- [x] `ObjectStorage` presigned PUT/GET·HEAD·read·delete 왕복 (일회성 probe, 실행 후 삭제)

### 문서화
- [x] 스키마 정본 안내 (`docs/db/README.md`)
- [x] 환경 변수 목록 (`.env.example`, `README.md` "환경 변수" 절)
- [x] `README.md` 로컬 실행·구조·배포 절 갱신
- [x] `SMOKE_TEST.md` 1단계 결과
- [x] `ERROR_LOG.md` 1단계 오류 8건

### PR/CI/병합
- [x] 1단계 체크리스트 전부 `[x]`
- [x] 빌드 성공 (`gradlew.bat compileJava compileTestJava`)
- [x] 단위·통합·스모크 테스트 성공 (39/39)
- [x] OPEN 상태 P0/P1 없음 (ERR-003 은 권한 제약, 코드 결함 아님)
- [x] 비밀정보·생성 파일 미포함 확인 (`.env` 는 `.gitignore:5` 로 제외, `git check-ignore` 확인)
- [x] 기존 사용자 변경사항 침범 없음 (시작 시점 미추적 파일 0개)
- [x] 커밋 (`GIT_CONVENTION.md` 형식)
- [x] `origin`에 push
- [x] `develop` 대상 MR 생성 (push option)
- [ ] CI 결과 확인 — **Runner 환경 확인 필요** (`ERR-20261019-003`)
- [ ] 병합 및 `develop` 최신화 — **권한 없음, 사용자 조치 필요** (`ERR-20261019-003`)

### 완료 증거
- 브랜치: `feat/mvp3-db-storage-foundation`
- 테스트: `gradlew.bat test` → `BUILD SUCCESSFUL`, 39 tests / 0 failures / 0 errors
  (`AuthFlowTest` 6, `IslandSocketTest` 4, `MigrationAndConstraintTest` 16, `SeoulIslandApiTest` 7, `ShopApiTest` 6)
- 스모크: `docs/mvp3/SMOKE_TEST.md` §1
- 오류: `docs/mvp3/ERROR_LOG.md` ERR-001·002·005~010 (전부 RESOLVED), ERR-003 OPEN(권한), ERR-004 DEFERRED(4단계)
- 커밋: `7292dd5` (브랜치 `feat/mvp3-db-storage-foundation`, origin push 완료)
- MR: https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/40 (대상 `develop`, **열림 — 리뷰·병합은 사용자 조치 필요**)

---

## 2단계: 이미지 업로드

### 시작 전 점검
- [x] `git status` / 브랜치 / remote / 최신 커밋 확인
- [x] 기존 변경사항·미추적 파일 보존 확인 (`HARNESS_ENGINEERING_RULES.md` untracked 유지)
- [x] `git fetch` 후 1단계 브랜치 위에서 `feat/mvp3-uploads` 분기
      (1단계 MR 미병합 — `ERR-20261019-003`. 병합 후 `develop` 재분기 대신 스택 유지)
- [x] 1단계 산출물(`ObjectStorage`, `uploaded_files`) 확인
- [x] 기존 테스트 실행 및 상태 기록 (39/39 통과)

#### 이 단계에서 예상되는 오류
| 위험 | 대응 |
|---|---|
| 이미지 디코딩 시 압축폭탄으로 메모리 고갈 | 디코딩하지 않고 매직바이트·머리글만 읽는다 |
| 테스트용 S3 가 서명을 검증하지 않아 위조 경로를 못 만듦 | 오히려 그 점을 이용해 finalize 재검증을 직접 시험한다 |
| 거부 사실이 저장되지 않아 같은 파일 재시도 가능 | REJECTED 를 커밋한 뒤 오류를 던진다 |

### 구현 항목
- [x] `POST /api/v1/uploads/presign`
- [x] `POST /api/v1/uploads/{fileId}/finalize`
- [x] PNG·JPEG·WebP만 허용 (선언값·실제 바이트 모두)
- [x] 장당 최대 12MB
- [x] 최대 1,600만 픽셀
- [x] 사용자별 storage key 발급 (입력 `uploads/source/{playerId}/...`, 결과 경로와 분리)
- [x] 업로드 목적(`purpose=GENERATION_SOURCE`)·소유자 기록
- [x] finalize 시 실제 object의 크기·MIME·checksum·해상도 확인
- [x] `CLEAN` / `REJECTED` 상태 저장
- [x] `expires_at` 기록 (7일)
- [x] 다른 사용자 파일 접근 차단 (404)
- [x] 응답에 `storageKey` 미노출

### 자동 테스트
- [x] presign 성공 / finalize 성공 → `CLEAN` + 실측 가로·세로
- [x] 잘못된 MIME 거부 (presign 단계)
- [x] 크기 상한 초과 거부 (presign 단계)
- [x] checksum 형식 오류 거부
- [x] 크기 불일치 거부 → `REJECTED` 저장 확인
- [x] checksum 불일치 거부 → `REJECTED` 저장 확인
- [x] 선언 형식과 실제 형식 불일치 거부
- [x] 이미지가 아닌 내용 거부
- [x] 1,600만 픽셀 초과 거부 (디코딩 없이)
- [x] 다른 사용자 finalize 거부 (404, 상태 불변)
- [x] 중복 finalize 안전 처리 (같은 응답)
- [x] 거부된 파일 재finalize 차단 (409)
- [x] 업로드 전 finalize 차단 (422)
- [x] 비로그인 presign 차단 (401)
- [x] 이미지 머리글 판별 단위 테스트 9건 (PNG·JPEG·WebP 3종·비이미지·깨진 파일)

### 스모크 테스트
- [x] presign 발급 (`storageKey` 미노출 확인)
- [x] 실제 PNG 를 Object Storage 로 직접 업로드
- [x] finalize 성공 → `CLEAN`, 160x90 실측
- [x] 음수 경로 10종 확인
- [x] DB 확인: 보존 7일, 거부 사유 3종 저장, 키가 소유자별로 분리

### 문서화
- [x] `docs/api/mvp3-generation-api.md` (공통 규칙 + 업로드 절)
- [x] `SMOKE_TEST.md` 2단계 결과

### PR/CI/병합
- [x] 2단계 체크리스트 전부 `[x]`
- [x] 빌드·테스트 성공 (62/62)
- [x] OPEN 상태 P0/P1 없음
- [x] 비밀정보 미포함 확인
- [x] 커밋·push·MR 생성
- [ ] CI 결과 확인 — **Runner 환경 확인 필요** (`ERR-20261019-003`)
- [ ] 병합 — **권한 없음, 사용자 조치 필요** (`ERR-20261019-003`)

### 완료 증거
- 브랜치: `feat/mvp3-uploads` (1단계 `feat/mvp3-db-storage-foundation` 위에 스택)
- 테스트: `gradlew.bat clean test` → `BUILD SUCCESSFUL`, 62 tests / 0 failures / 0 errors
- 스모크: `docs/mvp3/SMOKE_TEST.md` §2 (18/18 PASS)

---

## 3단계: 생성 작업 사용자 API

### 시작 전 점검
- [x] `git status` / 브랜치 / remote / 최신 커밋 확인
- [x] 2단계 브랜치 위에서 `feat/mvp3-generation-jobs` 분기 (1·2단계 MR 미병합 — `ERR-20261019-003`)
- [x] 기존 테스트 실행 및 상태 기록 (62/62 통과)
- [x] 예상 오류·선행 조건 기록

### 구현 항목
- [x] `POST /api/v1/generation-jobs` → `202 Accepted`
- [x] `GET /api/v1/generation-jobs/{jobId}`
- [x] `POST /api/v1/generation-jobs/{jobId}/retry` → `202 Accepted`
- [x] `POST /api/v1/generation-jobs/{jobId}/cancel` → `204 No Content`
- [x] 입력 형식 `inputs: [{fileId, viewRole}]`
- [x] FRONT 정확히 1개 필수
- [x] 방향 중복 금지 / 같은 파일 중복 사용 금지
- [x] 모든 파일 소유자 동일 (아니면 404로 존재 은닉)
- [x] `CLEAN` 파일만 허용 (+ 보존 기간 만료 파일 거부)
- [x] 사용자당 실행 중 작업 1개 제한 (조회 + partial unique index 위반 → 429)
- [x] 하루 생성 횟수 제한
- [x] 상태 전이 검증 (종료 작업 취소·재시도 차단)
- [x] 취소: QUEUED 즉시 종료 / 실행 중은 `cancel_requested_at` 기록
- [x] 재시도: 시스템 오류(FAILED·TIMEOUT)만, 사용자 재시도 예산 분리
- [x] 모델 버전·템플릿 버전·스타일·소유자는 서버가 결정 (클라이언트 입력 무시)
- [x] `outbox_events` 발행 (작업과 같은 트랜잭션)

### 자동 테스트 (`GenerationJobApiTest` 20건)
- [x] FRONT 1장으로 작업 생성
- [x] 4방향 작업 생성 + 입력 조회
- [x] outbox 이벤트가 함께 남는다
- [x] FRONT 누락 거부 (`INVALID_VIEW_SET`)
- [x] 중복 방향 거부
- [x] 같은 파일 두 방향 거부
- [x] 빈 입력 거부
- [x] 다른 사용자 파일 거부 (404)
- [x] `CLEAN` 아닌 파일 거부 (422)
- [x] 없는 템플릿 코드 거부 (422)
- [x] 동시 작업 제한 초과 거부 (429)
- [x] 클라이언트가 보낸 모델·템플릿 버전 무시
- [x] 작업 조회 / 타인 작업 404
- [x] 비로그인 401
- [x] QUEUED 취소 → CANCELLED + finished_at
- [x] 실행 중 취소 → 상태 유지 + cancelRequested=true
- [x] 종료 작업 재취소 거부 (422)
- [x] FAILED 작업 재시도 (attemptCount 0 복귀, userRetryCount 1)
- [x] 취소 작업 재시도 거부 (409 `JOB_NOT_RETRYABLE`)
- [x] 재시도 횟수 초과 거부 (429)

### 스모크 테스트
- [x] 실제 서버 24개 시나리오 PASS (`SMOKE_TEST.md` §3)

### 문서화
- [x] `docs/api/mvp3-generation-api.md` 3절
- [x] `SMOKE_TEST.md` 3단계 결과

### PR/CI/병합
- [x] 3단계 체크리스트 전부 `[x]`
- [x] 빌드·테스트 성공 (82/82)
- [x] OPEN 상태 P0/P1 없음
- [x] 비밀정보 미포함 확인
- [x] 커밋·push·MR 생성
- [ ] CI 결과 확인 — **Runner 환경 확인 필요** (`ERR-20261019-003`)
- [ ] 병합 — **권한 없음, 사용자 조치 필요** (`ERR-20261019-003`)

### 완료 증거
- 브랜치: `feat/mvp3-generation-jobs` (2단계 브랜치 위에 스택)
- 테스트: `gradlew.bat clean test` → 82 tests / 0 failures / 0 errors
- 스모크: `docs/mvp3/SMOKE_TEST.md` §3 (24/24 PASS)

---

## 4단계: AI Worker·내부 API

### 시작 전 점검
- [x] `git status` / 브랜치 / remote / 최신 커밋 확인
- [x] 3단계 브랜치 위에서 `feat/mvp3-worker` 분기 (1~3단계 MR 미병합 — `ERR-20261019-003`)
- [x] GPU·모델 가중치 가용성 확인 후 기록 (GPU 있음 / 가중치 없음 — `ERR-20261019-004`)
- [x] 기존 테스트 실행 및 상태 기록 (82/82 통과)

### 구현 항목 (백엔드)
- [x] `POST /internal/v1/generation-jobs/claim`
- [x] `POST /internal/v1/generation-jobs/{jobId}/heartbeat`
- [x] `POST /internal/v1/generation-jobs/{jobId}/complete`
- [x] `POST /internal/v1/generation-jobs/{jobId}/fail`
- [x] 사용자 인증과 분리된 Worker service identity (`WorkerAuthFilter`)
- [x] 회전 가능한 Worker credential (복수 키 동시 허용)
- [x] lease token 발급 + SHA-256 hash 저장 (평문 미저장)
- [x] worker ID·lease token 일치 확인 (`MessageDigest.isEqual`)
- [x] lease 만료 처리 + 만료 회수 스케줄러 (`GenerationJobRecovery`)
- [x] `FOR UPDATE SKIP LOCKED` 중복 claim 방지
- [x] heartbeat 응답에 취소 요청 전달
- [x] 결과 업로드는 작업 경로로 제한된 signed URL 만 발급
- [x] 서버가 GLB 를 직접 검사 (`GlbValidator`: 컨테이너·크기·폴리곤·치수)
- [x] 시스템 오류 재시도 예산은 서버가 계산 (기본 2회)
- [x] Worker credential·토큰 로그 마스킹

### 구현 항목 (AI Worker, `ai-worker/`)
- [x] 백엔드 claim 폴링 루프 (`loop.py`)
- [x] 입력 이미지 다운로드 + checksum 검증 (`storage.py`)
- [x] Hunyuan3D-2mv 실행 이식 (`providers/hunyuan.py` ← `3-design/tools/hunyuan-local/server.py`)
- [x] 색 전사 이식 (`photo_colors.py`)
- [x] **Y-up / 앞 +Z / 바닥 y=0 / 미터 정규화** (`normalize.py` — 참고 프로젝트에 없던 신규 구현)
- [x] 썸네일 렌더 (`thumbnail.py` — z-buffer + Lambert, GL 컨텍스트 불필요)
- [x] 진행 상태·heartbeat 전달 (백그라운드 스레드)
- [x] GLB·썸네일 presigned PUT 업로드
- [x] 성공·실패 보고
- [x] 시스템 오류만 재시도 요청 (`retryable=true`), 횟수는 서버가 관리
- [x] 사용자 취소 감지 → 조용히 포기
- [x] fake provider (GPU 없이 전체 경로 실행)
- [x] `requirements.txt` / `requirements-gpu.txt`, 비밀값·토큰·presigned URL 로그 마스킹

### 자동 테스트
- [x] 백엔드 `WorkerApiTest` 23건 — 자격 없음/틀린 비밀값/사용자 세션 401, 빈 큐 204,
      claim 성공, 토큰 평문 미저장, **동시 claim 4건 중 1건만 성공**, heartbeat 성공,
      잘못된 토큰 409, 만료 임대 409, 만료 후 재할당, 예산 소진 TIMEOUT, 취소 전달,
      complete 성공/깨진 GLB/폴리곤 초과/치수 초과/크기 불일치, fail 재큐·예산소진·비재시도,
      스케줄러 진입점 커밋 회귀
- [x] Worker `python -m unittest discover -s tests` 38건 — 정규화 9, 색 전사 6, 계약 23

### 스모크 테스트
- [x] 가짜 Worker 로 claim/heartbeat/complete (실제 서버, 35/35 PASS)
- [x] 잘못된 토큰 거부 / lease 만료 후 재할당 / 중복 claim 차단 / 실패 상태 저장 / 취소 전달
- [x] **실제 `ai-worker` 를 fake provider 로 실행해 백엔드와 E2E 완주** (SUCCEEDED + PASSED)
- [ ] 로컬 GPU 실제 생성 — **환경 제약**: Hunyuan 가중치·체크아웃 미설치 (`ERR-20261019-004`).
      성공으로 표시하지 않는다.

### 문서화
- [x] `docs/api/mvp3-generation-api.md` 4절
- [x] `ai-worker/README.md` (설치·환경 변수·실행·한계)
- [x] `SMOKE_TEST.md` 4단계 결과

### PR/CI/병합
- [x] 빌드·테스트 성공 (백엔드 105, Worker 38)
- [x] OPEN 상태 P0/P1 없음
- [x] 비밀정보·모델 가중치·대용량 생성물 미포함
- [x] 커밋·push·MR 생성
- [ ] CI 결과 확인 — `ERR-20261019-003`
- [ ] 병합 — 권한 없음, 사용자 조치 필요

### 완료 증거
- 브랜치: `feat/mvp3-worker`
- 테스트: 백엔드 105/105, Worker 38/38
- 스모크: `SMOKE_TEST.md` §4 (35/35 + E2E)
- 오류: `ERR-20261019-012` (스케줄러 자기호출로 트랜잭션 미적용) RESOLVED

---

## 5단계: GLB 검증·Artifact

### 시작 전 점검
- [x] `git status` / 브랜치 / remote / 최신 커밋 확인
- [x] 4단계 브랜치 위에서 `feat/mvp3-glb-validation` 분기
- [x] 기존 테스트 실행 및 상태 기록 (105/105 통과)

### 구현 항목
- [x] GLB magic/header 검사 (매직·버전·전체 길이 일치)
- [x] 파싱 가능 여부 검사 (`GlbDocument` — 청크 구조, 길이 부풀리기 차단)
- [x] 외부 URI 거부 (`buffers[].uri` · `images[].uri`, `data:` 포함)
- [x] script 거부 (`javascript:` · `<script` · `vbscript:`)
- [x] NaN/Infinity 검사 (JSON 트리 전체 순회)
- [x] 파일 크기 상한
- [x] 폴리곤 80,000 상한 (템플릿 `limit_config_json` 기준)
- [x] 텍스처·노드·메시·재질·애니메이션 개수 제한
- [x] 텍스처 해상도 제한 (이미지 머리글만 읽어 판정, 디코딩 없음)
- [x] 바닥 y=0 (POSITION 접근자 min/max, 허용 오차 템플릿 설정)
- [x] 차량 최대·최소 크기
- [x] 보고값과 실제 bbox·파일 크기 대조
- [x] 차량 템플릿 연결 가능 여부 (템플릿의 `limit_config_json` 을 기준으로 검사)
- [x] 검사 결과를 `validation_report_json` 에 기록 (검사 항목·실패 사유·실측값·생성 계보)
- [x] `PASSED` 결과만 미리보기 가능
- [x] 미리보기용 짧은 signed URL (`app.storage.preview-url-ttl`, 기본 5분)
- [x] artifact `expires_at` 기록

> **Y-up / 앞 +Z**: "차 앞이 +Z 를 본다"는 의미는 바이트만으로 증명할 수 없다. 대신
> worker 가 Z 축 길이 기준으로 정규화한다는 사실을 **바닥 접지 + 치수 범위 + 보고값 대조**로
> 간접 확인한다. 이 한계를 검사기 javadoc 에 적어 두었다.

### 자동 테스트
- [x] `GlbValidatorTest` 21건 — 정상 통과 / 검사 항목 기록 / GLB 아님 / 길이 위조 /
      JSON 청크 없음 / 청크 길이 부풀리기 / 외부 URI / 이미지 URI / 스크립트 / 무한대 /
      폴리곤·재질·애니메이션 초과 / 과대 텍스처 / 공중에 뜬 모델 / 바닥 아래 모델 /
      허용 오차 내 통과 / 크기 범위 초과 / 보고 치수 거짓 / 보고 크기 거짓 / POSITION 없음
- [x] `ArtifactPreviewTest` 6건 — 통과 시 미리보기 발급 / URL 로 실제 GLB 수신 /
      실패 시 미리보기 없음 / 검사 보고서 내용 / 저장 키 미노출 / 타인 결과 404
- [x] 기존 `WorkerApiTest` 를 실제 GLB 픽스처로 갱신 (검증이 깊어져 최소 GLB 로는 통과 불가)

### 스모크 테스트
- [x] 정상 GLB 통과 + 미리보기 URL 발급 + URL 로 실제 바이트 수신
- [x] 깨진 GLB / 무한대 / 외부 URI / 스크립트 / 공중에 뜬 모델 / 과대 폴리곤 /
      과대 크기 / 보고 치수 거짓 / 애니메이션 — 전부 거부
- [x] FAILED artifact 에는 미리보기 URL 없음
- [x] 저장 키가 응답에 없음

### 문서화 / PR/CI/병합 / 완료 증거
- [x] `docs/api/mvp3-generation-api.md` artifact 절
- [x] `SMOKE_TEST.md` 5단계 결과
- [x] 빌드·테스트 성공 (132/132)
- [x] 커밋·push·MR 생성
- [ ] CI 결과 확인 / 병합 — `ERR-20261019-003`
- 브랜치: `feat/mvp3-glb-validation`

---

## 6단계: 결제·차량 자산·활성 차량

### 시작 전 점검
- [x] `git status` / 브랜치 / remote / 최신 커밋 확인
- [x] 5단계 브랜치 위에서 `feat/mvp3-save-payment` 분기
- [x] 기존 테스트 실행 및 상태 기록 (132/132 통과)

### 구현 항목
- [x] `POST /api/v1/generation-jobs/{jobId}/save` → `201 Created`
- [x] `GET /api/v1/me/assets?type=VEHICLE`
- [x] `PUT /api/v1/me/worlds/{worldId}/active-vehicle`
- [x] `Idempotency-Key` 필수 (없으면 400)
- [x] 작업 상태 `SUCCEEDED` 확인
- [x] artifact `PASSED` 확인
- [x] 요청자·소유자 일치 (아니면 404)
- [x] 미구매 확인
- [x] 가격은 서버 차량 템플릿에서 조회 (클라이언트 가격 미수용 — 요청 본문 자체가 없음)
- [x] 충분한 코인 확인
- [x] 잠금 순서: 작업 → artifact → 지갑
- [x] 단일 트랜잭션: 코인 차감 / coin transaction / business operation / owned asset /
      generated asset / vehicle instance / asset files / asset transfer / 영구 파일 승격
- [x] 같은 작업 결과 1회 구매 (`uq_generated_asset_job`)
- [x] 같은 키 재요청은 기존 응답 반환
- [x] 같은 키 다른 본문은 409
- [x] 활성 차량: 소유·VEHICLE·ACTIVE·월드 존재·월드별 1대

### 자동 테스트 (`SaveApiTest` 19건)
- [x] 정상 저장 (코인·자산·차량·파일·이력 전부 확인)
- [x] 코인 원장 1줄, `balance_after` 일치
- [x] 구매한 파일은 `expires_at IS NULL` (만료 정리 대상 제외)
- [x] `Idempotency-Key` 누락 400
- [x] 같은 키 재요청 → 동일 응답, 차감 1회
- [x] 같은 키 다른 작업 → 409 `IDEMPOTENCY_KEY_REUSED`
- [x] 다른 키로 같은 작업 → 409 `ALREADY_PURCHASED`
- [x] **같은 키 4스레드 동시 요청 → 차감 1회**
- [x] **다른 키 4스레드 동시 요청 → 성공 1회, 차감 1회**
- [x] 코인 부족 422 (차감 없음)
- [x] 검사 실패 결과 422
- [x] 진행 중 작업 422
- [x] 타인 작업 404
- [x] 내 차 목록 / 남의 차 미노출 / 저장 키 미노출
- [x] 활성 차량 선택·변경 (월드당 1대)
- [x] 타인 차량 선택 404 / 없는 월드 404 / 비로그인 401

### 스모크 테스트
- [x] 실제 서버 27개 시나리오 PASS (`SMOKE_TEST.md` §6)

### 문서화 / PR/CI/병합 / 완료 증거
- [x] `docs/api/mvp3-generation-api.md` 5절
- [x] `SMOKE_TEST.md` 6단계 결과
- [x] 빌드·테스트 성공 (151/151)
- [x] 커밋·push·MR 생성
- [ ] CI 결과 확인 / 병합 — `ERR-20261019-003`
- 브랜치: `feat/mvp3-save-payment`
- 오류: `ERR-20261019-013` (목록 조회가 트랜잭션 밖에서 지연 로딩) RESOLVED

---

## 7단계: 장애 대응·보안·전체 통합

상태: **구현·검증 완료 / 병합 대기** — 브랜치 `feat/mvp3-operations`

### 시작 전 점검
- [x] `git status` / 브랜치 / remote / 최신 커밋 확인
- [x] `develop` 최신화 및 6단계 병합분 반영 — 6단계 MR !46 이 아직 열려 있어
      `feat/mvp3-save-payment` 위에 스택 (ERR-20261019-003)
- [x] 기존 테스트 실행 및 상태 기록 — 시작 시점 151 tests / 0 failures

### 구현 항목
- [x] 작업 TIMEOUT 처리 — `GenerationJob.timeout()`, 재시도 예산 소진 시
- [x] heartbeat 만료 복구 (스케줄러) — `GenerationJobRecovery`, 15초 주기
- [x] 미구매 원본·artifact 7일 후 정리 — `RetentionCleanup`, `V5__retention_purge.sql`
- [x] 구매한 GLB는 삭제 대상 제외 — 저장 시 `expires_at` 이 NULL 로 풀려 **대상에 들어오지 않음**
- [x] rate limiting — `RateLimitFilter`, 기본 60회/분, 조회는 제외
- [x] 사용자별 동시 생성 제한 — 3단계 `app.generation.max-active-jobs`
- [x] Worker credential 로그 마스킹 — 로그에 `workerId` 만. 비밀·임대 토큰은 출력하지 않고
      토큰은 DB 에도 해시로만 저장 (스모크에서 `grep` 으로 확인)
- [x] storage key 외부 노출 방지 — `SecurityHardeningTest.storage_key_미노출`
- [x] 타인 작업·파일·자산 404 — `SecurityHardeningTest` 3건 (403 이 아니라 404)
- [x] API 공통 오류 형식 통일 — `SecurityHardeningTest.오류_형식_통일`
- [x] requestId 기록 — 모든 오류 응답 + `generation.ops` 로그에 동시 기록
- [x] 모델·버전·설정·입력 계보 저장 — 4단계 `generation_metadata_json`
- [x] 운영 메트릭·구조화 로그 — `GenerationObservability`
      (`generation.job.transition`, `generation.job.duration`, `event=job_* key=value` 로그)
- [x] 실패 작업 재처리·관리자 확인 절차 문서화 — `docs/mvp3/OPERATIONS.md`

### 전체 스모크 시나리오 (20단계) — 20/20 PASS
- [x] 1 사용자 생성/로그인
- [x] 2 FRONT 이미지 presign
- [x] 3 Object Storage 업로드
- [x] 4 finalize
- [x] 5 generation job 생성
- [x] 6 Worker claim
- [x] 7 AI 생성 (검증된 fake — 실제 Hunyuan 은 ERR-20261019-004 로 보류)
- [x] 8 heartbeat
- [x] 9 GLB 업로드
- [x] 10 complete
- [x] 11 artifact 검증 PASSED
- [x] 12 사용자 상태 조회
- [x] 13 미리보기 URL 발급
- [x] 14 Idempotency-Key 저장
- [x] 15 코인 1회 차감 확인
- [x] 16 차량 자산 생성 확인
- [x] 17 내 차량 목록 조회
- [x] 18 활성 차량 선택
- [x] 19 재요청 시 중복 차감 없음
- [x] 20 만료 정리에서 구매 차량 유지

### 추가 장애 시나리오 — 15/15 PASS
- [x] 생성 중 Worker 종료 — F1 (18초 뒤 `QUEUED` 복귀), F2 (재할당)
- [x] heartbeat 만료 — F3 (만료 토큰 409 `LEASE_INVALID`)
- [x] 잘못된 GLB — F13 (`validationStatus=FAILED`, 저장 422 `ARTIFACT_NOT_READY`)
- [x] Object Storage 장애 — F10/F11/F12 (503 `STORAGE_UNAVAILABLE`, 나머지 기능 유지, 복구 확인)
- [x] DB 트랜잭션 중간 실패 — F15 (잔액 부족 저장 실패 시 차감·자산·만료해제 **모두 0건**)
- [x] 동시 저장 — F14 (`[201,409,409,409]`, 원장 1건)
- [x] 사용자 취소 — F4 (`cancelRequested=true` 전달)
- [x] 권한 없는 접근 — F5 (남의 작업 404), F6 (내부 API 401×3), F7 (429), F8 (actuator 범위)
- [x] 서버 재시작 후 작업 상태 복구 — F9

### 문서화 / PR/CI/병합 / 완료 증거
- [x] 운영 문서(재처리·관리자 확인) — `docs/mvp3/OPERATIONS.md`
- [x] `SMOKE_TEST.md` 7단계 결과
- [x] `ERROR_LOG.md` ERR-014 ~ ERR-018 기록
- [x] 커밋·push·MR 생성
- [x] 커밋·push·MR·병합 — MR !40·!41·!42·!44·!45·!46·!48 전부 `develop` 에 병합 완료


---

## 8단계(추가): 그려서 타기 — 프론트엔드 연결

지시서 7단계 밖이다. "내 차를 그려서 타고 싶다"는 요청을 받아 **프론트엔드 화면과
게임 연결**을 더했다. 백엔드 API 는 7단계까지로 이미 완성돼 있었고, 그것을 쓰는 쪽이
비어 있었다 (원격 브랜치 14개 어디에도 `generation-jobs` 를 부르는 프론트 코드가 없었다).

상태: **구현·검증 완료** — 브랜치 `feat/draw-my-car`

### 사전 작업
- [x] `feat/drive-car`(고나현) 를 `develop` 으로 병합 — 대상이 `main` 이라 충돌 상태였음
- [x] `npm install` (develop 의 `yuka`·`cannon-es` 미설치 상태였음)
- [x] vite 프록시 대상을 `BACKEND_PORT` 로 바꿀 수 있게 (8080 이 다른 컨테이너에 점유됨)

### 백엔드 보강
- [x] `GET /api/v1/me/worlds/{worldId}/active-vehicle` — `PUT` 만 있어 조회가 불가능했음
- [x] `GET /api/v1/worlds` — 클라이언트가 `worldId`(UUID)를 알 방법이 없었음
- [x] 응답에 `physics`·`attachment` 포함 — 모양만으로는 탈 수 없음
- [x] 테스트 3건 추가 (174 → 177)

### 프론트엔드
- [x] 그리기 판 (`DrawCanvas.jsx`) — 색 9가지·굵기 3단·지우개·획 단위 되돌리기
- [x] 업로드·생성·진행률 (`generationApi.js`, `GaragePanel.jsx`)
- [x] 3D 미리보기 (`VehiclePreview.jsx`) — 드래그 회전, GPU 자원 해제
- [x] 저장(결제)·내 차 목록·고르기
- [x] 섬 연결 (`myVehicle.js`, `engine.js`) — 월드 진입 시 `setTemplate` + `setBody`
- [x] HUD 버튼 🎨 차 만들기 + `G` 키
- [x] **`car.js` 는 한 줄도 고치지 않음** (남의 코드, 이미 준비된 자리만 사용)

### 브라우저 실제 확인
- [x] `G` → 그리기 → 생성 → 진행률 → 3D 미리보기
- [x] 저장 시 2,000 → 1,500 벨, 내 차 목록에 썸네일
- [x] 차 고르기 → 섬에서 `V` 하면 **기본차가 아니라 내가 만든 차**(바퀴 포함)
- [x] `E` 탑승 → `W`+`Shift` 주행, 속도계 동작

### 문서
- [x] `docs/api/mvp3-generation-api.md` §5.4·§5.5·§6
- [x] `docs/mvp3/DRAW_YOUR_CAR.md` (사용법·설계 근거·한계)

### 남은 한계
- [ ] **실제 Hunyuan 생성 미검증** (ERR-20261019-004) — 가중치 미설치.
      지금은 테스트 worker 가 규약을 지키는 고정 GLB 를 돌려준다.
      화면·결제·주행은 검증됐으나 **그림이 실제로 3D 가 되는 것은 확인하지 못했다.**

남은 작업은 전부 **`docs/mvp3/TODO.md`** 에 정리했다. 코드로 해결할 수 없거나
팀이 결정해야 하는 것들이다. 가장 중요한 것은 **`develop` 과 `main` 에 백엔드가
두 벌 있다**는 점이다 (TODO #1).
