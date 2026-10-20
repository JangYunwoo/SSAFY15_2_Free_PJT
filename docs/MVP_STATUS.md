# 두근두근 서울섬 MVP·베타 현황

- 기준일: 2026-10-20
- 기준 커밋: `9c3a0ee`
- 작업 브랜치: `docs/mvp-status-review`
- 단계 순서 기준: [`docs/mvp.md`](mvp.md)의 최신 MVP 1~8 순서

> 완료율은 코드 존재 여부만 세지 않는다. 실제 사용자 흐름, 서버 저장, 권한·경제 안전성, 자동 테스트, 실환경 검증을 함께 본 추정치다. `docs/development-roadmap.md`는 MVP 4와 MVP 8의 예전 순서를 사용하므로 이 문서에서는 최신 `docs/mvp.md`를 따른다.

## 한눈에 보기

| 구분 | 추정 완료율 | 현재 판단 |
|---|---:|---|
| MVP 1~8 전체 | 약 72% | 기능 골격 존재. 집·부동산과 멀티플레이 게임방이 큰 공백 |
| 알파 통합 | 약 60% | 회원 저장·퀘스트·AI 작업·거래소·월드 연결 진행. 레거시 API 공존 |
| Beta v1 준비 | 약 25% | 작업 복구 구현(2/12). 실제 Hunyuan, 계측, 운영·부하 검증 필요 |

Beta v1 완료선은 다음 한 줄이다.

```text
실제 AI 생성 → 저장 → 월드 주행 → 다른 계정에서 차량 확인
```

거래소 판매·구매는 Beta v2에 둔다. 집·멀티플레이 미니게임·신규 콘텐츠는 Beta v1 뒤로 미룬다.

## MVP별 현황

| 단계 | 완료율 | 구현된 핵심 | 남은 핵심 |
|---|---:|---|---|
| MVP 1 월드 | 90% | 서울섬, 이동·충돌, 명소, 교통, 위치·회원 프로필 저장 | 5명 이상 사용성·FPS·복귀 위치 실사용 검증 |
| MVP 2 퀘스트·수입 | 90% | 회원 인증, 과일 퀘스트, 인벤토리, 코인 원장, 중복 보상 방지 | 전체 경제 흐름과 게임 화면 E2E 재검증 |
| MVP 3 AI 자동차 | 85% | 업로드, 작업 큐, Worker 계약, GLB 검사, 저장 결제, 차량 선택·주행 | 실제 Hunyuan 가중치 실행과 생성 성공률 검증 |
| MVP 4 창작 거래소 | 80% | 등록·검수·판매·구매·수수료·사용권·외형 적용 | 실제 AI 생성 자산 승격, 운영 검수, 실제 브라우저 전체 E2E |
| MVP 5 집·부동산 | 35% | 내 집 화면과 가구 배치 데모 | 집 목록·구매·소유권·동시 구매·서버 배치 복원 |
| MVP 6 생활·치장 | 70% | 옷·머리·얼굴·가구 상점, 착용·배치·회원 저장 | 신규 `/api/v1` 자산·장착 구조로 통합 |
| MVP 7 콘텐츠 확장 | 75% | 교통, 낚시, 도장, 23개 미니게임, 여러 생활 콘텐츠 | 점수·보상 서버 판정, 경제 밸런스, 반복 이용 검증 |
| MVP 8 게임·멀티플레이 | 55% | 같은 섬 위치 동기화, 채팅, 감정표현, 주민 목록 | 방 생성·준비·시작, 동시 미니게임, 서버 점수, 이탈 복구 |

## 현재 검증 증거

2026-10-20 `9c3a0ee` 기준 로컬 검증 결과다.

| 대상 | 결과 |
|---|---|
| 프론트엔드 | 100 tests, 100 pass; Vite production build 성공 |
| AI Worker | 74 tests, 74 pass |
| 백엔드 일반 테스트 | 206 tests, 실패 0 |
| 백엔드 PostgreSQL 테스트 | 24 tests, 실패 0 |

주의할 점:

- 프론트 production bundle 약 1.65 MB. Vite가 1.5 MB 초과 경고를 출력한다.
- AI Worker 자동 테스트는 fake provider와 처리 규약을 검증한다. 실제 Hunyuan 생성 성공 증거가 아니다.
- 백엔드·거래소 테스트 통과는 실제 게임 화면의 품질과 사용자 완주를 보장하지 않는다.

## 중요도 순 작업 1~12

| 번호 | 단계 | 작업 | 완료 조건 |
|---:|---|---|---|
| 1/12 | 보류 | 실제 Hunyuan E2E 검증 | 실제 그림이 GLB가 되고 저장·주행 성공. 고정 10개 첫 시도 성공률 80% 이상 |
| 2/12 | 구현 완료 (fake 검증) | 핵심 루프 UX — 작업 복구 | 생성 중 창을 닫아도 계속 처리. 재로그인 후 동일 작업·결과 복원 |
| 3/12 | 일부 구현 | 생성 품질 안정화 | 입력·출력 검증, 좌표 검사, 재시도 정책, 구조화 로그는 구현(아래 3/12 절). 실제 Hunyuan 품질(색 번짐·방향·폭, 성공률 80%)은 1/12 뒤에 측정 |
| 4/12 | Beta v1 | 베타 계측 | 가입→그림→생성→저장→주행→관찰 단계별 성공·시간·오류 확인 |
| 5/12 | Beta v1 | 생성 경제 서버 권위화 | 저장 성공 때만 1회 차감. 동시 요청·실패에도 원장 불일치 0건 |
| 6/12 | Beta v2 · 구현 완료 (테스트 환경) | 실제 자산 거래 연결 | 생성·검사·저장한 AI 차량을 소유권째 판매·구매. 아래 6/12 절 참고 |
| 7/12 | Beta v1 | 타 계정 차량 관찰 | 두 계정에서 같은 차량 외형·제작자 표시, 재접속 복원 |
| 8/12 | Beta v1 | 운영 기반 | CI Runner, 백업·복원, rollback, 오류 대시보드 |
| 9/12 | Beta v1 | 동시접속·성능 | 5→20명 시험, WebSocket 복구, API 지연·FPS 기록, P0 0건 |
| 10/12 | Later | 집·부동산 | 구매·소유권·동시 구매·가구 배치 서버 복원 |
| 11/12 | Later | 멀티플레이 미니게임 | 방·준비·시작·점수·이탈 복구를 게임 1개로 완주 |
| 12/12 | Later | 콘텐츠 확장 | 실제 유지율·이탈 데이터가 요구할 때만 추가 |

## 1/12 보류 기록

- 사용자 결정: 가중치와 실제 AI 검증은 나중에 진행한다.
- 후보 실행 환경: RunPod GPU Pod.
- 보유 크레딧: USD 59.
- 예산 충분 여부: 아직 미판정. 선택 GPU 시간당 가격, 모델 설치 시간, 생성 10회 시간을 알아야 계산 가능하다.
- 가중치는 Git에 넣지 않는다. RunPod Network Volume 또는 GPU 서버 모델 캐시에 저장한다.

## 2/12 작업 복구 UX

목표는 AI 생성 자체가 아니라 **생성 작업을 잃어버리지 않는 사용자 경험**이다.

상태: **구현 완료 (2026-10-20, fake provider·테스트 환경 기준)**. 실제 Hunyuan 경로 검증은 1/12와 함께 한다.

구현 내용:

- 백엔드 `GET /api/v1/generation-jobs/recoverable` → `200` 작업 상세 | `204` 없음.
  진행 중 작업 우선, 없으면 가장 최근에 끝난 작업 1건이 미저장 성공(PASSED·보존 기간 안) 또는 24시간 안 FAILED·TIMEOUT일 때만 반환. 저장·CANCELLED 제외, 본인 작업만.
- 프론트 `frontend/src/game/garageJob.js`가 작업 상태를 창 밖에서 관리한다. 차고를 열면 회원만 복구 API를 호출하고 같은 `jobId`로 polling 재개·미리보기 복원·실패 이유와 `다시 시도` 표시.
- `창 닫기`는 polling만 멈춘다. `생성 취소`만 `cancel` API를 호출하고 상태를 다시 조회한다. QUEUED는 즉시 CANCELLED, 실행 중은 취소 중 표시 후 종료까지 polling.
- `다시 시도`는 `retry` API 응답의 `jobId`로 polling 재개. 취소·횟수 소진(`JOB_NOT_RETRYABLE`, `maxUserRetries`)이면 버튼을 거두고 서버 메시지를 표시.
- 계정 변경·로그아웃 시 이전 작업 화면 즉시 제거, 늦은 응답 무시. 같은 작업 watcher는 하나만. 미리보기 URL 만료 30초 전 `getJob` 재조회.
- `localStorage` 미사용.

검증 (2026-10-20):

| 대상 | 결과 |
|---|---|
| 프론트 `npm test` | 110 tests, 110 pass (복구 컨트롤러 10개 추가) |
| 프론트 `npm run build` | 성공 (기존 1.5 MB 초과 경고 유지) |
| 백엔드 `test` | 220 tests, 실패 0 (`RecoverableJobApiTest` 14개 추가) |
| 백엔드 `postgresTest` | 26 tests, 실패 0 (`GenerationRecoveryRestartPostgresTest` 서버 재시작 복구 2개 추가) |

남은 제한:

- `다시 그리기`로 치운 결과는 같은 탭에서만 다시 띄우지 않는다(메모리). 새로고침하면 미저장 성공·24시간 안 실패가 다시 복구된다. 서버 dismiss API는 없다.
- 실제 브라우저에서 새로고침·재로그인 수동 E2E는 실제 Hunyuan 검증(1/12) 때 함께 기록한다.
- 그림 업로드 중 창을 닫으면 업로드는 계속되고, 작업이 만들어지면 다음에 열 때 복구된다. 업로드 자체는 복구 대상이 아니다.

원래 문제 (해결됨):

- 프론트가 차고를 닫을 때 상태 조회를 멈추고, 다시 열었을 때 작업을 찾지 못했다.
- `그만두기` 버튼이 서버 취소 API를 호출하지 않았다.
- 재시도 API가 실패 화면과 연결되지 않았다.

필수 동작:

1. 사용자가 생성 요청을 보낸다.
2. 백엔드가 `jobId`와 상태를 DB에 저장한다.
3. 사용자가 차고 창이나 브라우저를 닫아도 Worker 작업은 계속된다.
4. 사용자가 다시 로그인하고 차고를 열면 진행 중 작업을 서버에서 조회한다.
5. 완료됐으면 미리보기·저장 화면을 다시 보여 준다.
6. 실패했으면 실패 이유와 재시도 가능 여부를 보여 준다.

완료 조건:

- 새로고침 뒤 같은 `jobId` 복원.
- 로그아웃·로그인 뒤 같은 작업 복원.
- 완료 결과 복원 후 저장 가능.
- 실패·취소·timeout 상태 구분.
- 다른 계정 작업 노출 없음.
- 브라우저 `localStorage`를 정본으로 사용하지 않음.

구현 순서:

1. 백엔드에 내 진행 중·최근 생성 작업 조회 API를 추가한다.
2. 차고를 열 때 해당 API를 호출한다.
3. 진행 중이면 기존 `jobId`로 polling을 다시 시작한다.
4. 성공했으면 새 preview URL을 받아 저장 화면을 복원한다.
5. 명시적 `생성 취소` 버튼만 서버 취소 API를 호출하게 한다.
6. 실패 화면의 `다시 시도`를 기존 재시도 API와 연결한다.
7. 새로고침·재로그인·계정 변경·타인 작업 차단 테스트를 추가한다.

## 3/12 구현 범위 (2026-10-20)

목표: 잘못된 입력, 깨진 GLB, 비정상 크기·위치, 일시적 실패를 자동으로 걸러 안전하게 끝낸다.
**실제 Hunyuan 가중치로 한 번도 실행하지 않았다.** 아래는 fake provider · fixture · stub 서버로만 검증한 범위다.

### 구현한 것

| 영역 | 위치 | 내용 |
|---|---|---|
| 입력 이미지 검증 (worker) | `ai-worker/seoulisland_worker/inputs.py` | 빈 파일 · 바이트 상한 · PNG/JPEG/WebP 매직 · 선언 MIME 불일치 · 가로·세로 64px 미만 · 1600만 픽셀 초과(디코딩 전) · 손상 데이터(전체 디코딩) 차단. EXIF 방향 보정, RGBA 변환(알파는 Hunyuan 배경 판정에 필요), 긴 변 2048px 축소 |
| 입력 해상도 하한 (backend) | `UploadService` · `app.generation.min-image-side-px` (기본 64) | 업로드 finalize 때 작은 그림을 REJECTED 로 돌려보낸다. 생성 대기열·GPU 를 쓰기 전 |
| 생성 결과 GLB 검증 (worker) | `ai-worker/seoulisland_worker/glb_check.py` | 업로드 직전 바이트를 직접 파싱. 헤더·청크·JSON, scene→mesh 도달, 노드 변환 없음, POSITION float VEC3 · count>0, 인덱스 범위, BIN 안 정점의 NaN/Infinity, min/max 와 실제 데이터 일치, 바닥 · 중심 · 길이/너비/높이 범위, 폴리곤 · 파일 크기 상한. 기준은 작업의 `vehicleTemplate.limitConfig`(없으면 seoul-car 기본값). **실패하면 업로드하지 않으므로 저장 · 주행 · 거래 등록으로 갈 수 없다** |
| GLB 검증 보강 (backend) | `GlbValidator` | scene · mesh · 정점 존재 검사, `originToleranceM` 으로 X·Z 중심 검사 추가 (템플릿에 있던 값을 처음으로 사용) |
| 좌표 정규화 | 기존 `normalize.py` 재사용 | 새로 만들지 않았다. `assert_conventions` 에 중심(1mm) · 목표 길이 검사를 더하고, 원시 메시 크기가 `[1e-6, 1e6]` 밖이면 확대하지 않고 `MESH_INVALID` |
| 실패·재시도 정책 | `failures.py` · `WorkerJobService.fail` · `GenerationJobRecovery` · `V13__generation_retry_backoff.sql` | 표준 오류 코드 표. 입력·출력 오류는 항상 재시도 불가. 시간 초과 · 저장소/백엔드 연결 · GPU 메모리만 재시도. 횟수는 기존 `max-system-retries`(2), 간격은 `next_attempt_at` 으로 10초→20초(상한 2분). 프로세스 안 HTTP 재시도는 기존 지수 backoff(저장소 3회, 백엔드 4회) 유지 |
| 중복 저장 방지 | `GenerationArtifact.replaceResult` | 사용자 재생성 뒤 complete 가 기존 artifact 행을 재사용하면서 **옛(검사 실패) GLB 파일을 계속 가리키던 결함**을 고침. 이제 새 결과 파일로 바꾼 뒤 검사한다 |
| 관측성 | worker `JobTrace` · backend `GenerationObservability` | worker: `event=job_claimed/job_stage/job_failed/job_completed jobId provider attempt stage durationMs totalMs errorCode retryable`. fail 보고에 `failedStage`(INPUT_CHECK · GENERATE · GLB_CHECK · UPLOAD 등). backend 로그에 `stage` · `attempt` · `retryInMs` 와 `event=job_retry_scheduled` 추가. URL · 토큰 · 이미지 바이트는 기록하지 않는다 |
| 사용자 메시지 | `failures.py` | 차고는 `errorMessage` 를 그대로 보여 주므로, 한국어 안내 문장을 앞에 두고 기술 상세를 괄호로 붙인다(500자 상한). worker 가 1000자로 자르던 것을 backend 검증 한도 500자로 맞췄다(넘으면 400 으로 실패 보고가 사라졌다) |

검증 결과 (2026-10-20, `origin/main` + 이 변경만 둔 별도 worktree, fake provider · fixture · Testcontainers):

| 대상 | 결과 |
|---|---|
| AI Worker | 149 tests, 149 pass (기존 74 + 입력 19 · GLB 29 · 오류 표 7 · 정규화 4 · 루프 계약 16) |
| 백엔드 일반 테스트 | 233 tests, 실패 0 |
| 백엔드 PostgreSQL 테스트 | 26 tests, 실패 0 |
| 프론트엔드 | 이번 변경 없음 (사용자 API 계약 그대로) |

API 호환성: 사용자 API 응답 형태는 바뀌지 않았다. worker `fail` 요청에 선택 필드 `failedStage` 가 늘었고, DB 에 `generation_jobs.next_attempt_at` 열이 늘었다.

### 바퀴 인식 등 하지 않은 것

- 바퀴 위치 인식, 차종 분류처럼 지금 신뢰할 수 없는 기능은 만들지 않았다.
- 색 번짐 · 방향 · 폭 같은 **생성 품질 자체**는 실제 Hunyuan 출력이 있어야 판단할 수 있다. 이번 작업은 품질이 나쁜 결과를 "성공"으로 만들지 않는 안전장치까지다.

### 아직 검증하지 못한 것

- 실제 Hunyuan3D-2mv 출력이 새 GLB 검사(특히 높이 0.6~2.8m, 중심 · 바닥 허용 오차)를 몇 % 통과하는지. 정상 차가 과하게 걸리면 기준 조정이 필요하다.
- 실제 사진 · 그림(EXIF 회전 사진, 투명 PNG, 큰 JPEG)으로 입력 검사 → 생성까지 이어지는 흐름.
- 재시도 backoff 가 실제 GPU 장애(OOM, 드라이버 오류)에서 회복에 도움이 되는지.
- 생성 실패 메시지가 차고 화면에서 읽기 좋은지(브라우저 수동 확인 안 함).

### 다음 수동 검증 절차

1. 1/12 환경(GPU + 가중치)에서 worker 를 `GENERATION_PROVIDER=hunyuan` 으로 띄운다.
2. 고정 그림 10장으로 생성 요청. 각 작업의 `event=job_*` 로그와 `generation_jobs.error_code` 를 모은다.
3. `OUTPUT_BOUNDS_INVALID` 비율이 높으면 `failedStage` · 오류 상세의 치수를 보고 `limit_config_json` 또는 정규화 규칙을 조정한다.
4. 손상 PNG, 40px 그림, GIF, 확장자만 바꾼 JPEG 를 차고에서 올려 업로드 단계 또는 `INPUT_*` 실패 메시지가 보이는지 확인한다.
5. 생성 중 MinIO 를 잠시 멈춰 `STORAGE_UNAVAILABLE` → `QUEUED`(next_attempt_at 약 10초 뒤) → 재시도 성공 흐름을 확인한다.
6. 검사 실패 후 "다시 시도"로 성공시켜 저장한 차가 새 GLB 로 주행되는지 확인한다.

## 6/12 생성 AI 차량 거래 (Beta v2)

**Beta v2 범위다.** Beta v1 완료선(생성 → 저장 → 주행 → 다른 계정 관찰)에는 포함하지 않는다.
상태: **구현 완료 (2026-10-20, fake provider·테스트 환경 기준)**. 실제 Hunyuan 차량·실제 브라우저 두 계정 거래는 아직 확인하지 않았다.

### 결정

기존 창작 거래소는 디자인 버전의 **사용권**을 여러 번 판다. 생성 차량은 차 한 대(`owned_assets`)의 **소유권**을 한 번 판다.
요구(판매 완료·재구매 차단·소유권 이전)가 달라 별도 표 `vehicle_listings`·`vehicle_trades`(V14)를 두고, 나머지 계약은 기존 거래소를 그대로 재사용했다:
세션·CSRF(`/api/v1/market/**`)·`X-Player-ID`·`Idempotency-Key`(`BusinessOperations`)·ETag/`If-Match`·수수료(`MARKET_FEE_BPS`, 기본 5%)·코인 원장, 프론트 `MarketSession`.

### API (`/api/v1`)

| 메서드·경로 | 내용 |
|---|---|
| GET `/me/market/vehicles` | 내 차 목록 + `sellable`·`blockReason`·판매 중 글 |
| POST `/market/vehicle-listings` | `{vehicleAssetId,price}`만 받음(그 밖의 필드 400) → 201 `ACTIVE` |
| GET `/market/vehicle-listings` | 판매 중이고 지금 살 수 있는 차 (커서 페이지) |
| GET `/market/vehicle-listings/{id}` | 상세 + `ETag`. 끝난 글은 판매자·구매자만 |
| PATCH / DELETE `/market/vehicle-listings/{id}` | 가격 변경 / 판매 취소. 판매자만, `If-Match` 필수 |
| POST `/market/vehicle-listings/{id}/purchase` | 본문 없음 + `If-Match` → 결제·정산·소유권 이전 |
| GET `/admin/market/vehicle-metrics` | 관리자: 거래 수·금액·정합성 불일치 수 |

판매 상태: `ACTIVE`(판매 중) → `SOLD`(판매 완료) / `CANCELLED`(취소). 산 사람은 같은 차를 새 글로 다시 팔 수 있다.

### 판매 자격 (서버가 DB에서 직접 확인)

차량 유형 · 현재 소유자 = 요청자 · 생성 계보(`generated_assets`) · 작업 `SUCCEEDED` · 결과 검사 `PASSED` · GLB 영구 보관(`expires_at IS NULL`) · `ACTIVE` · `tradable`.
V14가 기존 생성 차량을 `tradable=true`로 올리고, 이후 저장분도 `tradable=true`로 만든다. 운영자는 차별로 `tradable=false`로 신규 판매를 막을 수 있다.
요청은 차량 ID만 받으므로 임의 GLB URL을 등록할 수 없다.

### 거래 흐름 (한 DB 트랜잭션)

1. 구매자·판매자 player 행을 UUID 순으로 잠근다 (기존 거래소·퀘스트와 같은 순서).
2. 같은 키의 이전 요청이면 첫 응답을 그대로 돌려준다.
3. 차량 행 → 판매 글 행을 잠그고 재검증: 판매 상태, `If-Match` 버전, 자기 차 여부, 판매자가 아직 주인인지, 판매 자격, 구매자 잔액, 판매자 지갑 한도.
4. `vehicle_trades` 기록(판매 글당 1건 UNIQUE) → 구매자 차감(`BUYER_DEBIT`) → 판매자 입금(`SELLER_CREDIT`, 새 원장 다리) → 판매 글 `SOLD` → 소유자 변경 → `asset_transfers` `PURCHASE` → 이전 소유자의 활성 차량 선택 해제.
5. 어느 단계든 실패하면 전부 롤백된다. 같은 키로 다시 시도할 수 있다.

구매 뒤 새 소유자는 `/me/assets`에서 차를 보고 `PUT /me/worlds/{id}/active-vehicle`로 골라 탄다. 활성 차량 조회는 현재 소유자인지 다시 확인한다.

### 실패 코드

| 코드 | 상황 |
|---|---|
| 403 `NOT_VEHICLE_OWNER` | 남의 차 등록, 남의 판매 글 변경 |
| 409 `VEHICLE_NOT_SELLABLE` (`details.reason`) | `NOT_GENERATED`·`GENERATION_NOT_SUCCEEDED`·`NOT_VALIDATED`·`NOT_STORED`·`NOT_ACTIVE`·`NOT_TRADABLE`·`NOT_A_VEHICLE` |
| 409 `ALREADY_LISTED` | 이미 판매 중인 차 |
| 409 `LISTING_SOLD` / `LISTING_NOT_ACTIVE` | 판매 완료 차 재구매 / 취소된 글 |
| 409 `OWN_VEHICLE` | 자기 차 구매 |
| 409 `VEHICLE_NOT_AVAILABLE` | 등록 뒤 소유·상태가 바뀐 차 |
| 422 `INSUFFICIENT_COIN` | 잔액 부족 |
| 412 `PRICE_CHANGED` · 428 `IF_MATCH_REQUIRED` | 확인하지 않은 가격 결제 차단 |
| 409 `IDEMPOTENCY_KEY_REUSED` | 같은 키로 다른 요청 |

운영 로그(`market.vehicle`): `vehicle_listing_created`·`vehicle_listing_repriced`·`vehicle_listing_cancelled`·`vehicle_sold`(tradeId·assetId·seller·buyer·price·fee), 거절은 WARN `vehicle_market_rejected action actor target status code`.

### UI

자동차 매장의 기존 거래소 화면(`ServerMarket`) 아래에 `VehicleMarket`을 붙였다. **주민 작품** 탭: AI 차 진열·상세·구매 확인. **내 작품** 탭: 내 차별 판매 가능 여부·판매 시작·가격 변경·판매 취소. API는 `frontend/src/api/vehicleMarketApi.js`가 기존 `MarketSession`으로 호출한다.

### 검증 (2026-10-20, 최신 main `c3980bf` + 이 변경, 별도 worktree)

| 대상 | 결과 |
|---|---|
| 백엔드 `test` | 228 tests, 실패 0 (`VehicleMarketApiTest` 8개 추가) |
| 백엔드 `postgresTest` | 26 tests, 실패 0 |
| 프론트 `npm test` | 124 tests, 124 pass (`vehicleMarket.test.js` 3개 추가) |
| 프론트 `npm run build` | 성공 (기존 1.5 MB 초과 경고 유지) |

`VehicleMarketApiTest`는 실제 업로드 → 생성 작업 → worker 완료·검사 → 저장 경로로 만든 차를 쓴다: 정상 등록·구매·소유권 이전·판매자 정산, 구매 차량 조회·선택·주행 정보, 판매자 활성 차량 해제, 판매 완료 재구매 차단·새 소유자 재판매, 가격 변경·취소, 미검증·미저장·거래 금지·정지·비생성 차 등록 차단, 타인 차 등록·변경 차단, GLB URL 끼워 넣기·CSRF 누락 차단, 잔액 부족·자기 차 구매, 8명 동시 구매 중 1명 성공, 같은 키 동시 재시도·다른 키 중복, 소유권 이력 저장 실패 시 전체 롤백 후 재시도 성공.

### 남은 위험

- 실제 브라우저 두 계정 거래·주행 E2E와 실제 Hunyuan 차량 거래는 확인하지 않았다.
- 차를 팔면 판매자 화면에 이미 올라 있던 3D 차는 재접속(활성 차량 재조회) 전까지 남는다. 서버 기준으로는 즉시 내려진다.
- 판매 중에도 판매자는 차를 계속 탈 수 있다(의도). 판매 글을 올린 동안의 사용 제한은 없다.
- 판매 완료 기록(`vehicle_trades`)은 구매·판매 내역 API·수익 화면에 아직 합쳐지지 않았다. 관리자 `vehicle-metrics`로만 집계한다.
- 거래 가능 차 기준은 생성 계보에 의존한다. 관리 지급·기본 차는 판매할 수 없다.

## 관련 문서

- [MVP 1~8 설계](mvp.md)
- [MVP·베타 핵심 루프 우선순위](designs/beta-core-loop-priority.md)
- [MVP 3 구현 체크리스트](mvp3/IMPLEMENTATION_CHECKLIST.md)
- [MVP 3 남은 작업](mvp3/TODO.md)
- [창작 거래소 현재 구현](../backend/docs/CREATION_MARKET.md)

