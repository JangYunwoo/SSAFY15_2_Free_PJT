# 두근두근 서울섬 MVP·베타 현황

- 기준일: 2026-10-20
- 기준 커밋: `6bf6999` + 12/12 퀘스트 체인 (`feat/quest-content`)
- 작업 브랜치: `feat/quest-content`
- 단계 순서 기준: [`docs/mvp.md`](mvp.md)의 최신 MVP 1~8 순서

> 완료율은 코드 존재 여부만 세지 않는다. 실제 사용자 흐름, 서버 저장, 권한·경제 안전성, 자동 테스트, 실환경 검증을 함께 본 추정치다. `docs/development-roadmap.md`는 MVP 4와 MVP 8의 예전 순서를 사용하므로 이 문서에서는 최신 `docs/mvp.md`를 따른다.

## 한눈에 보기

| 구분 | 추정 완료율 | 현재 판단 |
|---|---:|---|
| MVP 1~8 전체 | 약 78% | 기능 골격 존재. 집·부동산 핵심 흐름 구현(10/12). 멀티플레이 게임방은 벌레 잡기 1종 구현(11/12). 퀘스트 체인·안내원 NPC 추가(12/12) |
| 알파 통합 | 약 62% | 회원 저장·퀘스트 체인·AI 작업·거래소·월드 연결 진행. 레거시 API 공존 |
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
| MVP 2 퀘스트·수입 | 92% | 회원 인증, 과일 퀘스트, 퀘스트 체인(선행 잠금·방문 목표), 인벤토리, 코인 원장, 중복 보상 방지 | 전체 경제 흐름과 게임 화면 E2E 재검증 |
| MVP 3 AI 자동차 | 85% | 업로드, 작업 큐, Worker 계약, GLB 검사, 저장 결제, 차량 선택·주행 | 실제 Hunyuan 가중치 실행과 생성 성공률 검증 |
| MVP 4 창작 거래소 | 80% | 등록·검수·판매·구매·수수료·사용권·외형 적용 | 실제 AI 생성 자산 승격, 운영 검수, 실제 브라우저 전체 E2E |
| MVP 5 집·부동산 | 80% | 분양 목록·서버 가격 구매·소유권·동시 구매 차단·개인 공간 입장/퇴장·재접속 복구·서버 가구 배치(10/12). 부동산 경제: 기능 등급(작은 차고·정비소·상점)·보유 5개 한도·시스템 매입 판매·차고 주차·차량 보유 한도·서버 시간 시간당 순수익(V27) | 시세 변동·업그레이드·방문·실제 브라우저 E2E |
| MVP 6 생활·치장 | 70% | 옷·머리·얼굴·가구 상점, 착용·배치·회원 저장 | 신규 `/api/v1` 자산·장착 구조로 통합 |
| MVP 7 콘텐츠 확장 | 78% | 교통, 낚시, 23개 미니게임, 안내원 NPC 2명·퀘스트 체인 6개(서버 보상), 여러 생활 콘텐츠 | 미니게임 점수·보상 서버 판정, 경제 밸런스, 반복 이용 검증 |
| MVP 8 게임·멀티플레이 | 70% | 같은 섬 위치 동기화, 채팅, 감정표현, 주민 목록, 벌레 잡기 게임방(방·준비·서버 시작·서버 점수·이탈·재접속·보상 1회) | 실제 브라우저 다인 수동 검증, 다른 미니게임 확장, 서버 재시작 시 진행 중 판 복구 |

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
| 4/12 | 구현 완료 (fake 검증) | 베타 계측 | 가입→그림→생성→저장→주행→관찰 단계별 성공·시간·오류 확인 |
| 5/12 | 구현 완료 (fake 검증) | 생성 경제 서버 권위화 | 생성 접수 때 서버 설정 비용 1회 차감, 성공 확정·실패/취소/timeout 자동 환불. 동시 요청·중복 콜백에도 원장 불일치 0건 |
| 6/12 | Beta v2 · 구현 완료 (테스트 환경) | 실제 자산 거래 연결 | 생성·검사·저장한 AI 차량을 소유권째 판매·구매. 아래 6/12 절 참고 |
| 7/12 | 구현 완료 (자동 검증) · 수동 다중 계정 미검증 | 타 계정 차량 관찰 | 두 계정에서 같은 차량 외형·제작자 표시, 재접속 복원. 외형·위치·재접속은 구현(아래 7/12 절). 차 위 제작자 표시는 아직 없음 |
| 8/12 | Beta v1 | 운영 기반 | CI Runner, 백업·복원, rollback, 오류 대시보드 |
| 9/12 | Beta v1 | 동시접속·성능 | 10·30·50명 로컬 측정·동시성 수정 완료 (FPS·운영 환경 측정 남음) — [아래](#912-동시-접속성능-안정화-2026-10-20) |
| 10/12 | 핵심 구현 완료 | 집·부동산 | 구매·소유권·동시 구매·가구 배치 서버 복원 |
| 10/12+ | 구현 완료 (자동 검증) | 부동산 경제 MVP | 레이스 보상 → 부동산 구매 → 차고 슬롯·수익 → 차량 보유 확대. 아래 부동산 경제 절 참고 |
| 11/12 | 구현 완료 (자동 테스트) · 수동 다중 계정 미검증 | 멀티플레이 미니게임 — 벌레 잡기 | 방·준비·시작·점수·이탈 복구를 게임 1개로 완주 (아래 11/12 절) |
| 12/12 | 구현 완료 (로컬 검증) | 퀘스트·NPC·월드 콘텐츠 확장 | 체인 6개·NPC 2명, 서버 진행·보상 1회, 재접속 복구(아래 12/12 절). 실제 베타 유지율 데이터로 추가 판단 |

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

## 부동산 경제 MVP (2026-10-21)

설계: `docs/designs/property-economy-mvp.md`. 마이그레이션 `V27__property_economy.sql`.

| 항목 | 내용 |
|---|---|
| 기능 등급 | `property_class_configs` (작은 차고 2칸 · 정비소 4칸 순 6/h · 상점 1칸 순 25/h). 기존 `property_type`(원룸·투룸·펜트하우스)은 공간 등급으로 유지, STUDIO→SMALL_GARAGE · DELUXE→WORKSHOP · PENTHOUSE→SHOP backfill |
| 보유 한도 | 미해제 ACTIVE·SUSPENDED 부동산 5개. 현금·담보 구매 공통 `buyParcel` 에서 player 잠금 안에 검사 → 409 `PROPERTY_LIMIT_REACHED` |
| 차량 한도 | 기본 1 + ACTIVE 부동산 차고 슬롯. PENDING·ACTIVE·SUSPENDED 차량이 사용, BURNED 제외. 생성 저장·차량 시장 구매가 `VehicleCapacityPolicy` 사용. 기존 초과 보유는 유지, 새 획득만 409 `VEHICLE_CAPACITY_EXCEEDED` |
| 주차 | `PUT /me/vehicles/{id}/parking` `{propertyId, expectedRowVersion}`. 같은 목표 재요청 200, 버전 불일치 409 `STALE_VEHICLE_VERSION`, 만석 409 `GARAGE_FULL`. 차량 시장 이전·압류는 주차를 풀고 `row_version` 을 올린다 |
| 수익 | DB 시각(`PropertyClock`) 기준 완전한 1시간 × max(수입−유지비, 0), 오프라인 24시간 상한. `POST /me/properties/{id}/claim-income` (Idempotency-Key). 기존 보유분은 V27 시각부터 계산(소급 없음) |
| 판매 | `POST /me/properties/{id}/sell` (Idempotency-Key). 분양가 × 90% − 5% 수수료 시스템 매입. 주차 차량·ACTIVE/연체 담보·판매 후 차량 한도 부족이면 409. 미수령 수익 자동 정산, `asset_transfers` SALE(받는 사람 NULL), 가구 인벤토리 보존 |
| 조회 | `GET /properties` · `GET /properties/{parcelId}` · `GET /me/properties`(점유·주차 차량·미수령 수익·판매 견적·차단 사유·내 차·용량) · `GET /me/property-transfers`. 부동산 수와 무관한 고정 쿼리 수 |
| UI | 부동산 가게 `매물 / 내 부동산` 탭, 구매 전 서버 가격 재조회, 수익 받기, 판매 확인(판매가·수수료·차단 사유), 차량 이동/빼기 |

검증: `PropertyEconomyPostgresTest`(보유 한도·동시 5번째·담보 6번째, 판매 멱등·동시, 판매 vs 주차/수익, 차단 사유, 자동 정산, payout 0, 주차 멱등·버전·만석·교차 이동, 용량 규칙, 59분/60분/24시간 cap, 순수익 0, 36초×100, 중지·재개, 재구매 새 커서, 압류 주차 해제, 상환·판매·압류 경쟁, 고정 쿼리 수, 인덱스), `PropertyEconomyMigrationPostgresTest`(V25 데이터 보존·감사·VALIDATE·소급 없음·FK), `PropertyPostgresTest` 전체 여정, `SaveApiTest`·`VehicleMarketApiTest` 용량·주차 이전, `PropertyIncomeTest`, 프론트 `propertyEconomy.test.js`.

남은 일(phase 2): 시세 변동·업그레이드·이벤트·지도 마커·정비 할인·플레이어 간 거래·차량 보상 대기열 UI·상위 레이스 잠금·운영 중지/재개 관리자 API.

## 6/12 생성 AI 차량 거래 (Beta v2)

**Beta v2 범위다.** Beta v1 완료선(생성 → 저장 → 주행 → 다른 계정 관찰)에는 포함하지 않는다.
상태: **구현 완료 (2026-10-20, fake provider·테스트 환경 기준)**. 실제 Hunyuan 차량·실제 브라우저 두 계정 거래는 아직 확인하지 않았다.

### 결정

기존 창작 거래소는 디자인 버전의 **사용권**을 여러 번 판다. 생성 차량은 차 한 대(`owned_assets`)의 **소유권**을 한 번 판다.
요구(판매 완료·재구매 차단·소유권 이전)가 달라 별도 표 `vehicle_listings`·`vehicle_trades`(V20)를 두고, 나머지 계약은 기존 거래소를 그대로 재사용했다:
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
V20이 기존 생성 차량을 `tradable=true`로 올리고, 이후 저장분도 `tradable=true`로 만든다. 운영자는 차별로 `tradable=false`로 신규 판매를 막을 수 있다.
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

## 7/12 다른 사용자의 AI 차량 월드 표시 (2026-10-20)

목표: 계정 A 가 저장·선택한 AI 차를 계정 B 의 월드에서도 같은 모양·위치·방향으로 본다.
**실제 Hunyuan 가중치는 실행하지 않았다.** 차 GLB 는 테스트 fixture(검사 통과 GLB)로 만들었다.

### 구현한 것

| 영역 | 위치 | 내용 |
|---|---|---|
| 실시간 통신 | 기존 `/ws/island` (`Island` · `IslandSocketHandler`) 재사용 | 새 소켓·새 프로토콜 없이 메시지만 늘렸다. `move` 에 `car {x,z,h,d}`, 새 `vehicle {id}` · `denied`, 주민 정보에 `v {id, glb, tpl}`. 모양은 README "멀티플레이 WebSocket" 표 |
| 사용자 확인 | `Island.connect` | WebSocket 업그레이드 요청의 로그인 세션(`SEOULISLAND_SESSION`)에서 `PlayerPrincipal` 을 꺼낸다. 메시지 본문의 playerId 는 믿지 않는다. 회원 이름도 세션 기준 |
| 차량 소유권 확인 | `island/IslandVehicles.verify` | 보낸 차 id 가 (1) 그 회원이 서울섬에서 지금 고른 차(`player_vehicle_selections`) (2) 본인 소유 (3) `VEHICLE` · `ACTIVE` 일 때만 인정. 아니면 보낸 사람에게만 `denied{reason:not-owner}`, 손님은 `login`. 예전 차는 그대로 |
| 모델 검증 | `IslandVehicles.verifiedModelKey` | 생성 artifact `PASSED` + 자산 GLB 파일이 그 artifact 결과 파일과 같음 + 스캔 `CLEAN` + 미삭제일 때만 GLB 주소를 준다. 아니면 `glb:null` → 보는 쪽은 기본 차 모양 |
| GLB 주소 | `Island.view` | 저장 키는 서버에만 두고, 보낼 때마다 짧게 사는 signed URL 을 새로 만든다. 늦게 들어온 사람도 만료되지 않은 주소를 받는다 |
| 늦은 입장 | `welcome.players[].v` · `car` | 들어올 때 이미 있는 주민들의 차와 차 자리를 한 번에 받는다 |
| 이동 동기화 | `move.car` → 0.1초 틱 `state.ps[].car` | 세워 둔 차 · 타고 가는 차의 위치 · 방향 · 타는 중. 차를 집어넣으면 `car:null` |
| 퇴장 · 재접속 | `leave` · `hello.vehicle` | 나가면 그 주민의 차를 같이 지운다. 다시 접속하면 hello 에 타던 차 id 를 실어 보내고 서버가 다시 확인한다 |
| 중복 · 유령 차 방지 | `Island.hello` · `Island.vehicle` · `RemoteCar.setVehicle` | 같은 계정이 창을 또 열면 예전 창을 `bye{duplicate}` 로 내보냄(차 두 대 방지). 같은 차 id 를 다시 보내면 서버는 알리지 않고, 클라이언트도 같은 차면 다시 만들지 않는다. 모르는 주민의 `state`·`vehicle` 은 무시. 받는 사이 차가 바뀌면 늦게 온 예전 모델은 버린다 |
| 다른 사용자 차 조작 차단 | `Island.receive` | 모든 메시지는 보낸 사람 자신의 주민 상태만 바꾼다. 메시지에 다른 주민 id 를 넣어도 쓰지 않는다. 차 바꿈은 0.5초 간격 제한 |
| GLB 캐시 | `frontend/src/game/remoteCars.js` `ModelCache` | 차 자산 id 당 한 번만 받는다(서명 주소가 바뀌어도). 실패도 기억해서 다시 요청하지 않는다. 받은 모델은 `clone` 으로 나눠 쓰고, 매 프레임에는 위치만 옮긴다 |
| 잘못된 모델 대체 | `remoteCars.js` `usableModel` · `RemoteCar` | 메시가 없거나 크기가 비정상(유한하지 않음 · 50m 이상)이거나 불러오기 실패면 기본 차 모양. 모델이 올 때까지도 기본 차를 보여 준다. 템플릿 바퀴 값이 이상하면 기본 바퀴 |
| 보내는 쪽 | `engine.js` · `net.js` | 내 차를 서버에서 끼우면 `vehicle{id}` 전송. 그린 차·기본 차면 `null`. 서버가 거절하면 다른 사람에겐 기본 차로 보인다 |

### 검증 결과 (2026-10-20, 로컬)

| 대상 | 결과 |
|---|---|
| 백엔드 `IslandVehicleSyncTest` (신규, PostgreSQL + S3Mock, 실제 로그인 세션 두 개) | 6 tests, 실패 0 — A 차가 B 에게 표시(받은 signed URL 로 실제 GLB 다운로드 확인) · 위치·회전·타는 중 동기화 · 늦은 입장 · 퇴장 후 제거 · 재접속 복원 · 같은 계정 두 창 · 중복 메시지 1회만 알림 · 남의 차 id 거절 · 손님 거절 · 미검증 모델 `glb:null` |
| 백엔드 기존 `IslandSocketTest` | 4 tests, 실패 0 (손님·레거시 주민 흐름 그대로) |
| 백엔드 전체 `test` | 239 tests, 실패 0 |
| 백엔드 전체 `postgresTest` | 26 tests, 실패 0 |
| 프론트 `npm test` | 128 tests, 128 pass (`remoteCars.test.js` 7개 추가: 캐시 1회 요청 · 깨진 모델 대체 · 중복 메시지 · 늦은 모델 무시 · 퇴장 시 장면에서 제거 · 방향 보간) |
| 프론트 `npm run build` | 성공 (기존 1.5 MB 초과 경고 유지) |

### 수동 다중 계정 검증

**하지 않았다.** 자동 테스트는 실제 서버·DB·스토리지와 실제 로그인 세션 두 개로 WebSocket 흐름을 확인했지만, 브라우저 두 개로 화면을 직접 보지는 않았다.

다음 절차로 확인한다.

1. 백엔드 · 프론트를 띄우고 일반 창과 시크릿 창(또는 다른 브라우저)에서 서로 다른 계정으로 로그인한다.
2. A 계정: 차고에서 생성 → 저장 → 내 차로 고르기 → `V` 로 부르기. B 화면에 A 차가 AI 모양으로 보이는지.
3. A 가 차를 타고 달린다. B 화면에서 차 위치·방향이 부드럽게 따라가고, A 캐릭터가 운전석에 앉아 보이는지.
4. B 를 새로고침(늦은 입장)해도 A 차가 그 자리에 보이는지. 개발자 도구 Network 에서 같은 GLB 를 반복 요청하지 않는지.
5. A 창을 닫으면 B 화면에서 A 차가 사라지는지. A 를 다시 열고 들어오면 같은 차로 돌아오는지.
6. A 가 같은 계정으로 탭을 하나 더 열면 예전 탭이 끊기고 B 화면에 차가 한 대만 보이는지.
7. DB 에서 A 차 artifact 를 `FAILED` 로 바꾼 뒤 A 가 다시 접속하면 B 화면에 기본 차 모양으로 보이는지.

### 남은 제한

- 차 위 제작자·주인 이름 표시는 없다(주인 캐릭터 이름표만 있음). 7/12 완료 조건의 "제작자 표시"는 남았다.
- 거래소에서 산 "그린 차"(`equipDrawnCar`)는 다른 사람에게 기본 차로 보인다. 이번 범위는 AI 생성 차.
- 차를 다른 사람에게 넘기거나 소각해도 이미 섬에 떠 있는 차는 그 주인이 다시 접속하거나 차를 바꿀 때까지 그대로 보인다(접속 중 소유권 변경 알림 없음).
- 섬 상태는 서버 메모리에 있어 백엔드 한 대 기준이다(기존 제약 그대로).
- 5명 이상 · 차 여러 대 동시 렌더링 FPS 는 재지 않았다(9/12 에서).

## 10/12 부동산·개인 공간

상태: **핵심 흐름 구현 완료 (2026-10-20, 자동 테스트 기준)**. 실제 브라우저 수동 E2E는 아직 기록하지 않았다.

기존 상태 (작업 전):

- 백엔드에 부동산 테이블·API 없음. `AssetType.PROPERTY`, `CoinReasonType.PROPERTY_BUY`만 정의.
- 모든 사람이 종로 '내 집' 건물 하나를 공짜로 공유. 가구 배치는 `player_profiles.house` 자유 JSON(검증 없음)에 저장.
- 회원은 가구 인벤토리가 서버에 없어 실제로 놓을 가구가 없었다. 손님만 이번 판 메모리로 가구 배치.

완성된 사용자 흐름 (회원):

1. 종로 '내 집' 문에서 E → `서울섬 부동산` 안으로. 직원에게 말을 걸면 분양 목록(이름·종류·가격·기본 가구 수·팔림/내 집).
2. `사기` → 서버가 잔액·판매 상태·소유를 다시 확인하고 결제·자산·소유권·공간을 한 트랜잭션으로 만든다.
3. `들어가기` → 지금 섬 위치를 돌아올 자리로 서버에 남기고, 서버 배치로 방을 꾸민다.
4. `🛋️ 가구 배치` → 그 집의 기본 가구 개수 안에서 놓기·옮기기·돌리기(90도). 바뀔 때마다 서버에 저장(버전 확인).
5. 문 앞 발판 → 서버가 기억한 들어가기 전 섬 위치로 돌아간다.
6. 집 안에서 창을 닫고 다시 `이어하기` → 들어가기 전 자리에서 시작해 같은 집 안으로 자동 복귀. 배치도 그대로.

API (`PropertyController`):

| API | 설명 |
|---|---|
| `GET /api/v1/properties` | 분양 목록. `status`: AVAILABLE · SOLD · MINE · UNAVAILABLE |
| `POST /api/v1/property-parcels/{parcelId}/purchase` | `Idempotency-Key` 필수, 본문 금지(가격·소유자 조작 차단) → 201 |
| `GET /api/v1/me/properties` | 내 집과 `spaceId` |
| `GET /api/v1/me/space-presence` | 들어가 있는 공간 → 200 / 없으면 204 |
| `POST /api/v1/spaces/{spaceId}/enter` | `{ returnPosition: {x,z,ry} }`. 처음 들어갈 때 위치를 유지 |
| `POST /api/v1/spaces/{spaceId}/exit` | 돌아갈 섬 위치. 재시도 안전 |
| `GET·PUT /api/v1/spaces/{spaceId}/placements` | 배치 조회·전체 교체. `layoutVersion` 다르면 409 `STALE_VERSION` |

안전 규칙:

- 잠금 순서: players 행 → parcel 행 → space 행. 다른 사람 동시 구매는 parcel 잠금에서 줄 서고, 마지막 안전장치는 `property_instances.parcel_id` 유일 조건.
- 같은 키 재전송은 같은 응답, 다른 키 중복 구매는 `409 ALREADY_OWNED`, 남이 산 집은 `409 PARCEL_SOLD`, 잔액 부족은 `422 INSUFFICIENT_COIN`.
- 남의 공간은 조회·입장·퇴장·수정 모두 `404 SPACE_NOT_FOUND` (존재 여부도 숨김).
- 배치는 카탈로그 가구만, 방 안 좌표(|x|≤4.1, -3.1≤z≤3.0), 회전 0~3, 집별 기본 가구 개수 이하. DB CHECK 로도 막는다.
- 스키마: `V15__property_housing.sql` (진행 중인 다른 작업이 V13·V14 를 쓰고 있어 V15). 시드 필지 5개(종로 101·102·201·202·301호).

검증 (2026-10-20):

| 대상 | 결과 |
|---|---|
| 백엔드 `PropertyPostgresTest` | 9 tests, 실패 0 — 정상 구매·잔액 차감, 잔액 부족, 중복·조작 구매, 동시 구매(8명 / 한 사람 다른 키·같은 키), 중간 실패 전체 롤백, 입장·퇴장·재접속, 배치 저장·복구·거절, 타인 공간 차단 |
| 프론트 `housing.test.js` | 4 tests — 구매 재시도 키, 저장 순서·마지막 배치, 거절 시 서버 배치 복구, 로그아웃 뒤 늦은 응답 차단 |
| 전체 (origin/main 병합 후) | 백엔드 `test` 239 tests 실패 0 · `postgresTest` 35 tests 실패 0 · 프론트 `npm test` 132 pass · `npm run build` 성공(기존 1.5 MB 경고 유지) |

남은 하우징 기능:

- 회원 가구 인벤토리 연결: 가구점 구매(회원 상점은 아직 미연결) → 산 가구 배치. 지금은 집별 기본 가구만.
- 고유 가구(`owned_asset_id` 배치)와 거래소 가구 적용 — 스키마 칸만 준비.
- 재판매·양도(`PROPERTY_SELL`), 분양 예약(`RESERVED`) 운영 도구.
- 다른 주민 집 방문·초대, 멀티플레이에서 집 안 위치 표시.
- 집 크기·외관 차등(모든 호실이 같은 방 크기), 월드 위 필지 표시와 `HOUSE_EXTERIOR`.
- 배치 API 를 문서의 개별 POST·PATCH·DELETE 대신 전체 교체 PUT 으로 구현. 개별 API 가 필요하면 추가.
- 손님 집과 예전 `player_profiles.house` 는 그대로 둔다(회원 집은 더 이상 쓰지 않음).
- 실제 브라우저에서 구매→입장→배치→새로고침→퇴장 수동 E2E 기록.

## 11/12 멀티플레이 미니게임 — 벌레 잡기

상태: **구현 완료 (2026-10-20, 자동 테스트 기준)**. 실제 브라우저 여러 창 수동 검증은 남아 있다.

선택한 게임: 기존 `벌레 잡기`(`frontend/src/game/minigames/bugs.js`). 3×3 구멍 하나를 여럿이 같이 쓰고, 같은 벌레는 먼저 친 사람만 점수를 받는다. 입력이 "몇 번 구멍"뿐이라 서버 판정에 맞다.

상태 전이 (`backend/.../room/RoomStatus.java`):

```text
WAITING ⇄ READY → PLAYING → FINISHED
   └──────┴─────────┴──→ CANCELLED
```

- WAITING: 모집. 최소 2명 이상 전원 준비 → 서버가 READY(카운트다운 3초).
- READY: 준비 해제·퇴장·새 참가자 → WAITING.
- PLAYING: 서버가 벌레를 띄우고 망치질을 판정. 끝나는 시각도 서버 시계(40초).
- FINISHED: 순위(같은 점수 같은 순위)·승패·보상 확정. 2분 뒤 방 정리.
- CANCELLED: 모두 나감·10분 방치. 보상 없음.

구현 내용:

- REST `GET/POST /api/v1/rooms`, `GET /api/v1/rooms/{id}`, `POST /rooms/{id}/join|leave|ready`, `GET /api/v1/me/room`(재접속용, 없으면 204). 회원 세션만.
- WebSocket `/ws/v1/rooms/{roomId}`: 세션 쿠키의 회원 + 방 참가자만 접속. 받는 메시지는 `{t:'whack', hole}` 하나. 점수·끝내기 등 다른 메시지는 무시. 점수·결과를 받는 API는 없다.
- 망치 연타 250ms 제한, 경기 시간 밖·없는 구멍·참가자 아님은 거절. 무당벌레 감점은 0점 아래로 내려가지 않음.
- 한 사람은 진행 중인 방 하나만. 최대 인원(기본 4) 초과 `ROOM_FULL`, 중복 참가 `ALREADY_IN_ROOM`, 시작 뒤 참가 `ROOM_NOT_JOINABLE`.
- 경기 중 퇴장 = 몰수패(순위·보상 제외). 남은 사람끼리 끝까지. 모두 나가면 CANCELLED.
- 연결이 끊기면 20초 유예. 그 안에 다시 붙으면 같은 판 상태(남은 시간·벌레·점수)를 `welcome`으로 다시 받음. 같은 계정 다른 탭은 예전 소켓을 끊음. 유예가 지나면 퇴장 처리.
- 종료는 `GameRoom.finish()` 한 곳만 PLAYING→FINISHED로 바꿀 수 있어 서버 틱·중복 호출이 겹쳐도 결과 계산은 1번.
- 보상: 순위별 40·20·10·5벨, 0점은 0. `RoomRewards`가 player 행 잠금 + `business_operations`(`GAME_REWARD`, 키 `room:{sessionId}`) + `coin_transactions`(`GAME_REWARD`, reason_id=sessionId)로 지급. 같은 판을 몇 번·동시에 불러도 원장 1줄. DB 오류면 PENDING으로 남겨 5초 정리 때 같은 키로 재시도.
- 새 Flyway 마이그레이션 없음 (기존 원장·멱등 테이블 재사용).
- 프론트: 섬 HUD `🎮 게임방`(회원) → 방 목록·만들기·참가·준비·나가기 창. 시작되면 벌레 잡기 화면으로 들어가 서버 벌레·서버 점수·서버 시간만 그림. 결과 창은 서버 순위·보상. 창을 다시 열면 `GET /me/room`으로 같은 방에 다시 붙음. 로그아웃·계정 변경 시 소켓 정리.

검증 (2026-10-20):

| 대상 | 결과 |
|---|---|
| 백엔드 `test` | 264 tests, 실패 0 (`BugMatchTest` 5, `GameRoomTest` 15, `RoomApiTest` 5 추가, origin/main 병합 후) |
| 백엔드 `postgresTest` | 35 tests, 실패 0 |
| 프론트 `npm test` | 143 tests, 143 pass (`roomClient.test.js` 11개 추가) |
| 프론트 `npm run build` | 성공 (기존 1.5 MB 초과 경고 유지) |

`RoomApiTest`는 실제 서버·세션 쿠키·WebSocket 3개·PostgreSQL로 방 생성→참가→준비→서버 시작→점수 조작 시도 무시→중도 퇴장(몰수)→재접속→서버 종료→두 화면 같은 결과→보상 1줄→중복 종료·재정산 무시→방 정리를 한 판으로 돈다. 동시 보상 8건 → 원장 1줄도 확인.

남은 수동 검증:

- 실제 브라우저 2~4개 창(서로 다른 계정)으로 방 만들기→준비→한 판→결과·벨 증가 확인.
- 경기 중 새로고침·창 닫기 뒤 20초 안에 다시 `🎮 게임방`을 열어 같은 판으로 돌아오는지.
- 느린 네트워크에서 벌레가 보이는 시간과 서버 판정(내려간 뒤 0.2초 유예)이 체감상 맞는지.
- 보상 금액·판 길이 밸런스.

남은 위험·제한:

- 방은 서버 메모리에만 있다. 백엔드 재시작·여러 대 배포 시 진행 중인 판은 사라지고 보상도 없다(이미 지급된 보상은 원장에 남음). 다중 서버면 방 고정(sticky) 또는 공유 저장소가 필요.
- 경기 결과 기록은 보상 업무 작업 응답에만 남는다. `GET /me/game-results`·게임 랭킹 API는 아직 없다.
- 비회원(손님)은 게임방을 쓸 수 없다.

## 12/12 퀘스트·NPC·월드 콘텐츠 확장 (2026-10-20)

상태: **구현 완료 (로컬 자동 테스트 + 격리 DB 실제 화면 점검)**. 콘텐츠 목록은 [`QUEST_CONTENT.md`](QUEST_CONTENT.md).

구현:

- 퀘스트 데이터 확장 `V16__quest_chains.sql`: 설명·체인·단계·선행 퀘스트·NPC 대사(JSON)·정렬, 목표 장소 `quest_checkpoints`, 실행별 도착 기록 `quest_run_checkpoints`.
- 새 목표 종류 `VISIT` 와 `POST /api/v1/quest-runs/{id}/checkpoints/{code}`. 서버가 반경·밤(섬 시계)·중복·실행 상태를 검사한다.
- 선행 미완료 받기 `409 QUEST_LOCKED`, 한 번만 하는 퀘스트 재수락 `409 QUEST_ALREADY_COMPLETED`, 보상은 기존 멱등 키 + player 잠금으로 1회.
- NPC 2명(해치 안내원·한강 지킴이 물결), 퀘스트 6개(보상 합계 500벨). 회원이 받을 수 없던 팔각정 야경 도장을 서버 퀘스트로 옮김.
- 화면: NPC 머리 위 표시, 목표 장소 마커(3D·미니맵), HUD 🧭 진행 표시, 수첩의 🔒 잠김·선행 안내·장소 체크 목록·완료 날짜.

검증 (2026-10-20, `origin/main 6bf6999`(7·10·11/12 병합 포함) + 이 변경을 합친 별도 worktree):

| 대상 | 결과 |
|---|---|
| 프론트 `npm test` | 148 tests, 148 pass (이야기 퀘스트 5개 추가) |
| 프론트 `npm run build` | 성공 (기존 1.5 MB 초과 경고 유지) |
| 백엔드 `test` | 264 tests, 실패 0 |
| 백엔드 `postgresTest` | 39 tests, 실패 0 (`QuestChainPostgresTest` 4개: 데이터 완결성·NPC/목표 위치 누락, 시작→완료·잠금·중복 도착·동시 보상 4건 중 1건만 지급·재로그인 복구, 서버 시계 밤 판정, 섬 시계 식) |
| 실제 화면 (headless Chromium, 격리 PostgreSQL, 병합 전 `f8ef7ee` 기준) | 회원 가입 → 해치에게 받기 → 경복궁·광화문 도착(HUD 0/2→2/2) → 새로고침 후 2/2 복구 → 보상 30벨 → 2·3단계 → 밤 팔각정 기록·4단계 → 물결 체인 잠금 해제 확인. 목표 16곳이 모두 실제 안내판 좌표와 0.2 이내, 걸을 수 있는 자리 |

점검 중 고친 것: 해치가 돌아다니는 냥시장 산책 범위 안에 서 있어 말 걸기가 겹침 → 자리 이동. 물결도 미니게임 주민 옆이라 이동. 보상 요청 중 다시 말을 걸면 완료 대사가 되풀이됨 → 막음. 수첩 장소 목록 가운데 정렬 → 왼쪽 정렬.

검증하지 않은 것:

- 실제 키보드 이동으로 전 구간을 걸어 본 플레이(점검은 순간이동 `__game.warp` 로 도착시킴). 강남 나들이(HANGANG_2)는 자동 테스트만.
- 낮에 팔각정에 가서 안내 메시지를 받는 화면 흐름 (서버 거절은 자동 테스트로 확인).
- 모바일 화면, 여러 명 동시 진행, 실제 베타 사용자의 완주율·소요 시간.

## 4/12 베타 계측

목표: AI 차량 생성 → 저장 → 월드 운전 과정의 성공률, 실패 원인, 이탈 지점을 잰다.

상태: **구현 완료 (2026-10-20, fake provider·테스트 환경 기준)**. 문서: [`docs/analytics/BETA_ANALYTICS.md`](analytics/BETA_ANALYTICS.md)

구현 내용:

- DB `V21__analytics_events.sql` (`analytics_events`). 이벤트 7종: `generation_started|succeeded|failed`, `vehicle_save_started|saved|save_failed`, `vehicle_drive_started`.
- 공통값: `event_id`, `occurred_at`, 익명 사용자 `actor_hash`(HMAC), `job_id`, `stage`, `duration_ms`(서버 측정), `failure_code`.
- 생성·저장의 성공·실패는 **백엔드가 기록**한다(작업 접수·재생성·취소·worker 완료/실패·lease 회수·저장 요청). 트랜잭션 안의 기록은 커밋 뒤에만 쓴다.
- 프론트는 `vehicle_drive_started` 하나만 보낸다(`frontend/src/api/analyticsApi.js`, 내 AI 차 탑승 시). 조작 가능 데이터로 보고 이름 허용 목록, 세션 사용자, 소유 자산에서 서버가 작업을 찾고, 차마다 첫 운전만 남긴다.
- 중복 방지: 서버가 정한 `dedup_key` 유일 제약 + `client_event_id` 유일 제약, `ON CONFLICT DO NOTHING`.
- 개인정보 없음: 원본 이미지·파일 키·URL·이메일/로그인 id·닉네임·토큰·멱등 키 원문·오류 문장 미저장. 오류는 `[A-Z0-9_]` 코드만(DB CHECK).
- 기록 실패는 기능을 막지 않는다(별도 트랜잭션, 예외 삼킴, `analytics.events.dropped` 메트릭). `ANALYTICS_ENABLED=false` 로 기록만 끌 수 있다.
- 운영 조회: `GET /api/v1/admin/analytics/funnel?from&to` (ADMIN, 요청마다 DB 역할 확인) → 퍼널 전환율, 단계별 성공·실패율과 p50/p95 처리 시간, 단계·오류 코드별 실패 집계. psql 쿼리는 문서에 있다.

검증 (2026-10-20):

| 대상 | 결과 |
|---|---|
| 백엔드 `test` | 261 tests, 실패 0 (`AnalyticsUnitTest` 13, `AnalyticsApiTest` 8, `AnalyticsFailureIsolationTest` 1 추가) |
| 백엔드 `postgresTest` | 35 tests, 실패 0 |
| 프론트 `npm test` | 143 tests, 143 pass |
| 프론트 `npm run build` | 성공 (기존 1.5 MB 초과 경고 유지) |

남은 항목:

- 운영 환경에 `ANALYTICS_ACTOR_SECRET` 설정 (비우면 재기동마다 익명 식별자가 바뀜).
- 관리자 지정은 아직 `accounts.role` 직접 변경.
- 분석 이벤트 보존 기간·정리 정책 미정 (현재 무기한).
- 실제 브라우저 탑승 → 이벤트 기록 수동 스모크, 실제 Hunyuan 기준 처리 시간 분포 확인은 1/12 와 함께.

## 5/12 AI 차량 생성 비용·보상 서버 검증

결정 번호: D-26 (`docs/mvp3/IMPLEMENTATION_CHECKLIST.md` §0.3)

### 바뀐 정책

지금까지는 **생성·미리보기 무료, 저장할 때만 결제**였습니다 (`docs/mvp.md:790`,
`HARNESS_ENGINEERING_RULES.md` §2). 이번 작업부터는 **생성 접수에도 비용이 듭니다.**
저장은 `V9__free_vehicle_save` 이후 무료(`base_price` 0)라, 사실상 **생성 접수가 유일한 결제 지점**입니다.

| 시점 | 코인 | 정산 상태 | 원장 |
|---|---|---|---|
| 접수 (`POST /generation-jobs`) | 즉시 `-cost` | `HELD` | `VEHICLE_GENERATION` 음수 |
| 시스템 자동 재시도 (worker `fail` retryable, 임대 만료 후 재대기) | 변화 없음 | `HELD` 유지 | — |
| `SUCCEEDED` | 변화 없음 | `CAPTURED` | — |
| `FAILED` (worker 최종 실패 · GLB 검사 실패) | `+cost` | `REFUNDED` | `REFUND` 양수 |
| `TIMEOUT` (재시도 예산 소진 후 임대 만료) | `+cost` | `REFUNDED` | `REFUND` 양수 |
| `CANCELLED` — 대기 중 취소 | 즉시 `+cost` | `REFUNDED` | `REFUND` 양수 |
| `CANCELLED` — 실행 중 취소 | worker 가 손을 뗀 뒤 임대 회수 때 `+cost` | `REFUNDED` | `REFUND` 양수 |
| 사용자 재생성 (`/retry`) | 새 시도라 다시 `-cost` | 새 행 `HELD` (`charge_seq` +1) | `VEHICLE_GENERATION` 음수 |

- 비용은 서버 설정 `app.generation.cost-coins`(`GENERATION_COST_COINS`, 기본 **100**)에서만 옵니다.
  `0` 이면 무료이며 정산 행을 만들지 않습니다. 요청 본문의 금액·잔액 값은 읽지 않습니다.
- 성공한 뒤 취소 요청이 들어와 있었더라도 결과가 나왔으면 `CAPTURED` 입니다.
- 과거 원장은 고치지 않고 반대 방향 원장을 추가합니다 (`docs/mvp.md` §5.2 원칙).

### 왜 `coin_holds` 를 쓰지 않았나

`docs/mvp.md` §5.2 의 `coin_holds` 는 "잔액은 그대로 두고 사용 가능액 = 잔액 − HELD 합계"
모델입니다. 그런데 저장 결제(`SaveService`)·상점은 모두 `coin_balance` 를 그대로 보고 차감합니다.
잔액을 그대로 두면 그 경로들이 묶인 코인까지 써 버립니다. 그래서 **접수 때 실제로 빼고, 실패하면
돌려주는** 모델을 택했고, 상태 추적은 새 테이블 `generation_charges` 가 맡습니다.

### 구현

| 항목 | 위치 |
|---|---|
| 스키마: `generation_charges` + 원장 사유 `VEHICLE_GENERATION` | `backend/.../db/migration/V19__generation_charges.sql` |
| 차감·확정·환불 | `generation/charge/GenerationChargeService` (`Propagation.MANDATORY` — 작업 상태 전이와 같은 트랜잭션에서만 돈다) |
| 접수·취소·재생성 연결 | `generation/job/GenerationJobService` |
| worker 결과(성공·실패·검사 실패) 정산 | `generation/worker/WorkerJobService` |
| 임대 회수(취소·시간 초과) 정산 | `generation/worker/GenerationJobRecovery` |
| 설정 | `GenerationProperties.costCoins`, `application.yml` `app.generation.cost-coins` |
| 응답 | 접수 202 에 `chargedCoins`·`coinBalance`, 상세에 `charge {amount,status,chargeSeq,chargedAt,settledAt}` |
| 프론트 | `frontend/src/api/generationApi.js` `createJob` 이 `Idempotency-Key` 를 보낸다 |

**거래 내역**: `generation_charges` 한 행이 사용자(`player_id`)·작업(`generation_job_id`)·금액(`amount`)·
상태(`status`, `settled_job_status`)·시간(`created_at`, `settled_at`)을 담고, 실제 코인 이동은
`debit_transaction_id`·`refund_transaction_id` 로 `coin_transactions`(유형 = `reason_type`)에 연결됩니다.

**중복·동시성 방어**

| 위험 | 방어 |
|---|---|
| 같은 요청 재전송 | 유료 설정에서 접수에 `Idempotency-Key` 필수. `business_operations(VEHICLE_GENERATION)` 에 응답을 저장하고 같은 키 + 같은 본문이면 그대로 돌려줌. 다른 본문이면 `409 IDEMPOTENCY_KEY_REUSED` |
| 동시 접수 | 지갑(플레이어 행) `SELECT … FOR UPDATE` 를 **가장 먼저** 잡아 같은 사용자 접수를 직렬화. 그 뒤에 키 조회·작업 수·잔액을 판단 |
| 잔액 음수 | 잠근 잔액으로 검사 + `ck_player_coin_balance`(V1) |
| 같은 시도 이중 청구 | `uq_generation_charge_seq (job, charge_seq)`, `uq_generation_charge_held (job) WHERE HELD` |
| 성공 콜백 반복 | 첫 complete 가 임대를 반납 → 두 번째는 `409 LEASE_INVALID`. 정산 자체도 HELD 행을 잠근 뒤에만 바꾸므로 여러 번 불려도 한 번만 정산 |
| 재생성·취소 동시 요청 | 작업 행 `FOR UPDATE` 후 상태 재확인 |
| 교착 | 잠금 순서 작업 → 생성 비용 → 지갑 (저장 결제의 작업 → artifact → 지갑과 같은 방향) |

**오류 코드** (모두 기존 §13.2 어휘 재사용)

| 상황 | 응답 |
|---|---|
| 코인 부족 (접수·재생성) | `422 INSUFFICIENT_COIN` details `price`, `coinBalance` |
| 유료인데 키 없음 / 키 100자 초과 | `400 INVALID_REQUEST` |
| 같은 키 + 다른 본문 | `409 IDEMPOTENCY_KEY_REUSED` |
| 같은 키 처리 중 · 같은 시도 중복 청구 | `409 ASSET_BUSY` |

**운영 로그·메트릭** — 로거 `generation.charge`, `key=value` 한 줄, `requestId` 포함

- `event=charge_held` / `charge_captured` / `charge_refunded` (info), `charge_rejected reason=INSUFFICIENT_COIN` · `charge_duplicate` (warn)
- 공통 필드: `chargeId jobId playerId amount` (+ `balanceAfter`, 환불은 `jobStatus errorCode`)
- 메트릭 `generation.charge{action=hold|capture|refund, outcome=…}`

### 검증

`./gradlew test` (Testcontainers PostgreSQL 16 + S3Mock)

- 전체 **285 / 285 통과** (`origin/main` `3a529e4` 기준 264 + 신규 21). `postgresTest`(로컬 PostgreSQL 필요)는 실행하지 않았다.
- 신규 `GenerationChargeTest` 21개를 3회 반복 실행, 매번 21 / 21 통과.

| 요구 | 테스트 |
|---|---|
| 정상 생성과 비용 확정 | `정상_생성과_확정`, `클라이언트_금액_무시` |
| 포인트 부족 | `포인트_부족`, `재생성_재청구`(재생성 시 부족) |
| 실패·취소 환불 | `생성_실패_환불`, `검사_실패_환불`, `대기_취소_환불`, `실행중_취소_환불`, `시간초과_환불`, `시스템_재시도는_유지` |
| 같은 요청 반복 | `같은_요청_반복`, `같은_키_다른_요청`, `키_없음` |
| 성공 콜백 반복 | `성공_콜백_반복`, `환불_반복` |
| 동시 요청 | `동시_생성_요청`(6건 동시, 잔액 250), `같은_키_동시_요청`, `동시_취소` |
| 트랜잭션 오류·롤백 | `환불_중_오류_롤백`, `차감_중_오류_롤백`, `DB_제약` |

기존 테스트는 `application-test.yml` 의 `cost-coins: 0`(무료)으로 돌아 동작이 바뀌지 않았습니다.

### 남은 검증·결정

- [ ] **비용 수치 결정** — 기본 100 은 임시값입니다. 신규 가입 잔액이 0 이라
      유료 설정이면 새 사용자는 생성부터 막힙니다. 지급 경로 또는 무료 체험 정책이 필요합니다.
- [ ] **프론트 화면** — 키 전송만 넣었습니다. 비용 안내, `INSUFFICIENT_COIN` 안내, 환불 표시 UI 는 없습니다.
- [ ] **실행 중 취소 환불 지연** — worker 가 아무 보고 없이 손을 떼므로 임대 만료(기본 5분) 뒤 회수 때 환불됩니다.
- [ ] **작업 상태 lost update** — `generation_jobs` 에 `@Version` 이 없어, 임대 회수와 늦은 worker 보고가
      겹치면 작업 상태가 뒤엣것으로 덮일 수 있습니다(기존 문제). 정산은 먼저 정한 쪽으로 한 번만 일어나
      **돈은 어긋나지 않지만** 작업 상태와 정산 결과가 다르게 보일 수 있습니다.
- [ ] **오래된 HELD 점검** — `ix_generation_charges_held_created` 인덱스만 있고 알림·대사 작업은 없습니다.
- [ ] **실서버 스모크** — 실제 worker(`ai-worker`)·MinIO 로 유료 흐름을 돌려 보지 않았습니다.
- [ ] **문서 정본 갱신** — `docs/mvp.md:206·456·790`, `erd-api-design.md:775`, 하네스 불변 조건의
      "생성 무료" 문장은 팀 확인 뒤 고칩니다.
- [ ] **마이그레이션 번호** — `V19` 입니다. `main` 에 V16(quest chains)까지 있고 V17(analytics)·V18(worker heartbeats)은 다른 작업이 예약했습니다. 더 높은 번호가 먼저 병합되면 Flyway 순서 검증에 걸리므로 그때 다시 맞춰야 합니다.

## 8/12 베타 운영·장애 대응 기반 (2026-10-20)

위 표의 8/12 완료 조건(CI Runner, 백업·복원, rollback, 오류 대시보드) 가운데 이번에는 **장애 탐지·복구 기반**만 했다.
운영 절차는 [`ops/RUNBOOK.md`](ops/RUNBOOK.md).

### 구현한 것

| 항목 | 내용 | 근거 테스트 |
|---|---|---|
| liveness / readiness 분리 | `/actuator/health/liveness`(프로세스만) · `/readiness`(db + objectStorage) | `OpsHealthApiTest.정상_상태`, `readiness_구성` |
| 필수 의존성 상태 | DB(기본), 오브젝트 스토리지(HEAD bucket, 3초 제한). 장애 시 readiness 503, liveness 200 | `DependencyOutageHealthTest` |
| AI Worker heartbeat | `V23__worker_heartbeats.sql`. 내부 API 호출마다 마지막 활동 기록, `aiWorker` health(만료 시 DEGRADED) | `OpsHealthApiTest.워커_heartbeat_저장과_만료`, `워커_없음` |
| 멈춘·오래된 작업 탐지 | 밀린 QUEUED / heartbeat 끊긴 실행 / 회수 안 된 임대. 60초 점검, `event=ops_stale_jobs` | `OpsHealthApiTest.오래된_작업_탐지`, `회수_안_된_임대_탐지` |
| requestId·jobId 구조화 로그 | 모든 줄에 `rid/job/worker`, `prod`·`json-logs` 프로필은 JSON(ECS) | `OpsHealthApiTest.로그_문맥`, `OpsUnitTest.로그_문맥_*` |
| 민감정보 로그 차단 | 비밀번호·토큰·키·쿠키·서명 URL·base64 이미지·이메일 마스킹 (평문·JSON) | `OpsHealthApiTest.로그_민감정보_차단`, `OpsUnitTest.*_마스킹` |
| 필수 환경변수 검증 | prod 는 누락·예시값이면 기동 중단(값 미출력), 로컬은 경고 | `OpsUnitTest.환경변수_*` |
| 정상 종료 | graceful shutdown, 스케줄러 종료 대기, readiness `REFUSING_TRAFFIC` | `OpsHealthApiTest.정상_종료` |
| 지표 | 게이지 `generation.queue.depth`·`generation.jobs.running`·`generation.queue.oldest.age`·`generation.jobs.stale`·`ai.worker.alive`, 기존 `generation.job.*` 재사용, `GET /api/v1/admin/ops/status` | `OpsHealthApiTest.운영자_상태`, `대기열_게이지` |

외부 유료 모니터링은 연결하지 않았다. health·JSON 로그·Micrometer 이름을 그대로 붙일 수 있게만 했다 (RUNBOOK §4).

### 하지 않은 것 (8/12 남은 항목)

- CI Runner 등록 (`mvp3/TODO.md` §3)
- DB 백업·복원 절차와 복원 리허설
- 배포 rollback 절차
- 오류 대시보드 (지표·로그 수집기 선택 후)
- 생성 성공률의 기간 집계는 4/12 계측이 들어온 뒤 그쪽 집계를 쓴다. 지금 `ops/status` 는 프로세스 기동 후 누적값이다

### 배포 전 필요한 설정

- `SPRING_PROFILES_ACTIVE=prod` 와 필수 환경 변수 (`DB_*`, `STORAGE_*`, `WORKER_CREDENTIALS`, 분석 모듈이 있으면 `ANALYTICS_ACTOR_SECRET`)
- 로드밸런서·오케스트레이터 프로브를 `/actuator/health/liveness`·`/readiness` 로 지정, 종료 유예를 `SHUTDOWN_TIMEOUT`(30초)보다 길게
- 업타임 체커에 `/actuator/health/generation` 의 `"DEGRADED"` 문자열 알림
- 실제 GPU worker 처리 시간 측정 뒤 `OPS_*_STALE_AFTER` 재조정

## 9/12 동시 접속·성능 안정화 (2026-10-20)

- 브랜치: `feat/concurrency-stability` · 결과 문서: [`docs/perf/LOAD_TEST.md`](perf/LOAD_TEST.md)
- 상태: 구현·로컬 검증 완료. 운영 환경 성능은 측정하지 않았다(로컬 수치는 상대 비교용).

### 병목·결함 원인

| 원인 | 영향 | 고친 것 |
|---|---|---|
| worker 보고·회수·사용자 취소가 작업 행을 잠그지 않고 통째로 다시 씀 | 동시 complete 500, 회수가 보고 중인 작업을 되돌림, 취소가 worker 임대를 덮어씀 | 행 잠금 + 임대 재확인, 회수는 `SKIP LOCKED` |
| 내 차 목록이 차 1대당 쿼리 4~5개 (N+1), 페이지 없음 | 차가 늘수록 월드 입장이 느려짐 | 커서 페이지(기본 20·최대 50) + 일괄 fetch join |
| 상태 조회 2초 고정 폴링 | 50명·대기열 길 때 작업당 15회 조회 | 대기 중 3→10초 점진, 탭 숨김 15초, Retry-After |
| 섬 WebSocket 이 서 있는 사람의 keepalive·자기 위치까지 방송 | 접속자 수만큼 전송량 증가 | 바뀐 값만, 자기 제외 |
| 월드 차량 첫 지정이 "조회 후 INSERT" | 동시 요청 시 500 | upsert |
| 생성 대기열 상한 없음, 조회 빈도 무제한 | 몰리면 대기만 무한정 길어짐 | `503 GENERATION_QUEUE_FULL`+Retry-After, 조회 분당 600 |
| `@Scheduled` 스레드 1개 공유, 풀·Tomcat 설정 암묵 | 정리 작업 중 섬 틱 정지 가능 | 스케줄러 4, 풀 20, Tomcat 명시 |

### 전·후 (로컬, 50명, 90초 한 판)

| 지표 | 전 | 후 |
|---|---:|---:|
| 작업당 상태 조회 | 14.9 | 6.5 |
| `active-vehicle` p95 | 614ms | 223ms |
| `me/assets` p95 | 439ms | 198ms |
| WebSocket 수신 KB/클라이언트/초 | 18.9 | 16.7 |
| 오류율 · 중복 claim · 이중 결제 | 0% · 0 · 0 | 0% · 0 · 0 |
| 접수→완료 인지 시간 (나빠짐) | 31.5초 | 38.2초 |

### 검증

- 백엔드 `./gradlew test` 363/363 (최신 `main` 위, 새 동시성 테스트 포함 — 그중 8개는 수정 전 코드에서 실패 확인)
- 프론트 `node --test tests/*.test.js` 156/156, `vite build` 성공

### 남은 운영 환경 검증

- [ ] 운영 사양에서 같은 스크립트로 반복 측정 (50명 complete·save p95 흔들림 확인 포함)
- [ ] 실제 GPU worker 기준 `max-queue-depth`·폴링 상한 재조정
- [ ] 백엔드 여러 대: 빈도 제한·섬 상태 공유 저장소
- [ ] 브라우저 FPS 측정, 생성 완료 WebSocket 알림

## 관련 문서

- [MVP 1~8 설계](mvp.md)
- [퀘스트·NPC 콘텐츠 목록](QUEST_CONTENT.md)
- [MVP·베타 핵심 루프 우선순위](designs/beta-core-loop-priority.md)
- [MVP 3 구현 체크리스트](mvp3/IMPLEMENTATION_CHECKLIST.md)
- [MVP 3 남은 작업](mvp3/TODO.md)
- [창작 거래소 현재 구현](../backend/docs/CREATION_MARKET.md)
- [베타 운영 점검·장애 복구 절차](ops/RUNBOOK.md)
