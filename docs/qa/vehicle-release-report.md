# 차량 생태계 출시 검증 보고서 (13단계)

- 날짜: 2026-10-22
- 기준: main `f7e83f4` (차량 4~12단계, 레이스 15~18단계 머지 뒤) + 이 브랜치 `test/vehicle-release-gate`
- 환경: Windows 11, Chrome 헤드리스(SwiftShader 소프트웨어 렌더링), 로컬 Docker
  - QA 전용 백엔드: 포트 18080, 일회용 Postgres 컨테이너(15433), QA 전용 S3 mock 버킷 → 개발 DB · 버킷은 건드리지 않았다
  - 사진 분석 worker: fake provider
- 판정
  - PASS: 기대대로 동작함
  - FAIL: 결함이 있음 (아래 결함 표에 기록)
  - BLOCKED: 이 환경에서 확인할 수 없음

## 1. 결과 요약

| 영역 | 결과 |
|---|---|
| 필수 여정 9개 | PASS 9 |
| 검증 항목 10개 | PASS 10 (frontend 1건은 차량과 무관한 시간 예산 테스트, P3-4) · 일부 BLOCKED: 실제 GPU 절대 FPS (P3-1) |
| P0 · P1 결함 | 3건 발견, 3건 모두 수정 |
| P2 · P3 | 후속 기록 6건 (P2-2 · P2-3 · P3-1~4) |

## 2. 필수 여정

| # | 여정 | 결과 | 근거 |
|---|---|---|---|
| 1 | 첫 차 받기 | PASS | 실서버 스모크 `smoke-vehicle-customization.mjs`(같은 키로 재시도해도 같은 차) · `smoke-vehicle-release.mjs`(두 계정 각자 받음) · 브라우저 A |
| 2 | 차량 상점 비교 · 구매 | PASS | `smoke-vehicle-release.mjs`: 성능 모델 목록에 차종 · 등급 · 성능 표시 → `kei-common` 800벨 구매 → 같은 키로 재시도해도 같은 응답(jsonb 키 순서만 다름)이고 코인은 한 번만 빠짐 → 차에 적용 |
| 3 | 장착 · 호출 · 탑승 · 주행 | PASS | 실서버 스모크: 장착 → 새 세션으로 재접속 → `equipMyVehicle` 주행 텍스처의 raw RGBA SHA-256 이 편집기 합성 해시와 같음 · 주행은 `vehicleDriving.test.js` · 호출 · 탑승은 `e2e-drawn-vehicle.mjs` 23/23 |
| 4 | 색 · 스티커 꾸미기 | PASS | 실서버 스모크: 업로드 스티커 정규화 · 색 · 스티커 저장 · 늦은 저장 `VERSION_CONFLICT` · cache PNG 해시 확인 · 브라우저 꾸미기 창 (스크린샷 1) |
| 5 | 사진 업로드 · 후보 선택 | PASS | 실서버 스모크: 사진 분석 QUEUED → REMOVING_BACKGROUND → COMPLETED, 대표색 #C72034 (ΔE 0.8) → `image` 로 저장 → 고치면 `mixed` → 끝난 작업 재시도 거부 |
| 6 | 저장 · 새로고침 · 재로그인 | PASS | 실서버 스모크(새 세션 복원) · `smoke-vehicle-release.mjs`(산 디자인 장착이 재로그인 뒤 그대로) · 브라우저(새로고침 뒤 같은 세션으로 섬 입장) |
| 7 | 판매 · 다른 계정 구매 · 적용 | PASS | `smoke-vehicle-release.mjs`: 120벨 판매(맞는 차종 5종 표시) → B 가 동시에 6번 사도 성공 1건 · 결제 1번 → 내 차에 장착 → 다시 팔기 `DESIGN_NOT_SELLABLE` |
| 8 | 두 계정 원격 외형 | PASS | 실서버 WebSocket: 늦게 들어온 B 가 A 의 차 모습(`tpl.look` · `seq`)을 받음 · A 가 B 의 산 디자인 색을 받음 · A 가 장착을 바꾸면 B 에게 더 큰 `seq` 로 새 모습 / 브라우저: A 화면의 B 차 차체색 = B 장착 디자인 `#2266CC` (스크린샷 2) |
| 9 | 카트 레이스 외형 | PASS | `kartVehicle.test.js`(외형 스냅샷 · GLB 실패 → 기본 카트 · 3초 넘게 늦은 모델은 버림 · 물리 · 충돌 크기 같음) · `vehicleMaterials.test.js`(카트가 장착 꾸미기 색을 씀) · 레이스 브라우저 스모크(레이스 세션 15~19단계) |

## 3. 검증 항목

| 항목 | 결과 | 수치 · 근거 |
|---|---|---|
| frontend 전체 test · build | PASS | 713 중 712 통과 · build 성공. 실패 1건은 차량과 무관한 도로 계획 시간 예산 테스트 `roadPlan` "planning time scales…" (이 QA 기기에서 중앙값 182.9ms, 예산 177.5ms 로 3% 넘음 · 혼자 돌려도 같음, P3-4) |
| backend 일반 · PostgreSQL 전체 test | PASS | `./gradlew test` (Testcontainers Postgres 16, main `f7e83f4` 기준): 709 통과 · 실패 0 · 오류 0 |
| worker 전체 unittest | PASS | 299 / 299 |
| 두 계정 브라우저 E2E | PASS | `vehicle-release-browser.mjs` 7/7 (A 는 브라우저, B 는 실서버 WebSocket) |
| 30 · 60 · 120fps 주행 비교 | PASS | `vehicleDriving.test.js` "30 / 60 / 120 fps give the same course times within 3% and the same rankings" · 가장 느린 프레임(dt 0.05)에서도 기둥을 뚫지 않음 |
| 차량 10대 FPS · 메모리 | PASS (상대 비교) / BLOCKED (절대값) | 다른 차 0대 → 10대: FPS 15.8 → 16.2, p99 75.1 → 75.1ms, geometry 655 → 655, texture 58 → 58. 헤드리스 SwiftShader(CPU 렌더링)라 절대 FPS 는 실제 GPU 기기를 대표하지 않음 |
| GLB · 텍스처 반복 로드 | PASS | 같은 GLB 차 10대가 20번 들어왔다 나감(주소는 매번 다른 서명): GLB 요청 1번, geometry 655 → 655, texture 58 → 58, heap 968 → 511MB(GC 뒤). 스티커 그림은 해시 캐시(`vehicleMarketSync.test.js`) |
| 네트워크 지연 · 중복 요청 · 계정 전환 | PASS (결함 1건 수정) | 같은 키 재시도(상점 · 디자인 · 꾸미기) · 동시 구매 · 응답 없음/5xx 는 같은 키, 4xx 는 새 키 · 늦게 온 원격 모습 버림 · **AI 차 생성 진행 확인이 계정 전환 뒤에도 이전 계정으로 계속 묻던 결함 수정 (P1-1)** |
| 깨진 사진 · GLB · snapshot fallback | PASS | 브라우저: 없는 GLB → 그 차종 기본 차 · 깨진 외형(`b:'red'`) → 기본색 차종 차 / 사진: 가려짐 · 잘림 · 화질은 9단계 테스트 / 옛 · 깨진 꾸미기 문서 → 안전한 기본값(11단계 `vehicleDesignPersistence.test.js`) |
| 접근성 · 키보드 조작 | PASS | 꾸미기 창의 조작 요소 56개 모두 이름 있음(색 고르기는 `<label>`) · 디자인 장터를 Enter 로 펼침 · Tab 12번 모두 창 안에서 이동 |

## 4. 스크린샷

| 파일 | 내용 |
|---|---|
| `screenshots/01-customization-and-design-market.png` | 계정 A: 저장 · 장착한 "출시 검증" 디자인(저장 기록 "오픈카 일반 · v1"), 단계 막대, 색 · 스티커 패널 |
| `screenshots/02-two-accounts-remote-look.png` | 계정 A 화면에 B 가 들어옴("B02b8님이 서울섬에 놀러 왔어요"). 다른 주민의 차는 그 주민이 운전할 때만 보이므로 차체 자체는 장면 데이터로 확인함 (B 차 차체색 `#2266CC`) |

## 5. 결함

### P0 · P1 (모두 수정)

| ID | 내용 | 영향 | 수정 |
|---|---|---|---|
| P0-1 | main 에 Flyway 버전 V56 이 둘(`customization_snapshots` · `casino_roulette`). 두 MR 이 몇 분 차이로 머지됨 | main 백엔드가 기동하지 못함 | !226 (`fix/migration-v56-duplicate`)으로 룰렛을 V58 로 옮김. 같은 때 머지된 농장 V58 과 다시 겹친 것은 팀이 룰렛을 V59 로 옮겨 해결함. 지금 main 은 V56~V61 이 겹치지 않음 |
| P1-2 | 산 디자인을 "내 차에 입히기"로 적용해도 합성 그림(cache PNG)을 올리지 않음 | 다른 주민 화면에는 산 디자인의 색만 보이고 스티커는 안 보임. 편집기에서 한 번 저장해야 보였음 | 이 브랜치: 적용 직후 저장할 때와 같이 `cacheArtifacts` 를 부름 (`VehicleCustomizationPanel.jsx` `licenseApplied`) |
| P1-1 | `generationApi.watchJob` 이 계정 전환(`SESSION_CHANGED`, status 0)을 일시적 네트워크 오류로 보고 최대 5번 더 물음 | 이전 계정의 AI 차 생성 진행이 새 계정 화면에 섞일 수 있음 (9단계에서 사진 분석 쪽만 고쳤던 같은 문제) | 이 브랜치: `SESSION_CHANGED` 면 바로 멈춤, 진짜 네트워크 오류는 그대로 다시 시도 (`vehicleReleaseGate.test.js` 2건) |

### P2 · P3 (후속)

| ID | 내용 | 제안 |
|---|---|---|
| P2-2 | 직접 올린 스티커가 있는 디자인은 팔 수 없음 (12단계 제한) | 파일 소유 · 검수 정책이 정해지면 허용 |
| P2-3 | 레이스 19단계 MR !229 가 리뷰 대기 중 (자동 머지 설정이 권한에 막힘) | 리뷰어 머지 |
| P3-1 | 실제 GPU 기기에서 절대 FPS 를 재지 않음 (BLOCKED) | 실제 기기에서 `vehicle-release-browser.mjs` 를 `--headless` 없이 실행 |
| P3-2 | 실서버에서 두 브라우저 실시간 카트 레이스는 돌리지 않음 (BLOCKED, 레이스 18단계 보고) | QA 서버에서 두 창으로 확인 |
| P3-3 | 꾸미기 실서버 스모크가 11단계 이전 동작(장착 preset 삭제 거부)을 기대하고 있었음 | 이 브랜치에서 스크립트 수정 (장착 preset 을 지우면 기본 preset 으로 바뀌고, 마지막 하나는 지울 수 없음) |
| P3-4 | `roadPlan.test.js` "planning time scales…" 시간 예산을 이 QA 기기에서 3% 넘김 (182.9ms / 177.5ms). 다른 기기 · 레이스 세션에서는 통과 보고 | 벽시계 대신 작업량(탐색 노드 수)으로 예산을 재거나 기기 여유를 두기 (도로 담당) |

## 6. 이 단계에서 바뀐 것

| 파일 | 내용 |
|---|---|
| `frontend/src/api/generationApi.js` | P1-1 수정 · 테스트용 `get` · `wait` 주입 |
| `frontend/tests/vehicleReleaseGate.test.js` | P1-1 회귀 테스트 |
| `frontend/src/components/vehicleCustomization/VehicleCustomizationPanel.jsx` | P1-2 수정 |
| `frontend/scripts/smoke-vehicle-customization.mjs` | 11단계 삭제 규칙에 맞춤 (P3-3) |
| `frontend/scripts/smoke-vehicle-release.mjs` | 두 계정 실서버 여정 (상점 · 디자인 거래 · 재로그인 · WebSocket 원격 외형) |
| `frontend/scripts/vehicle-release-browser.mjs` | 브라우저 E2E · 성능 · 반복 로드 · fallback · 키보드 · 스크린샷 |
| `docs/qa/screenshots/*.png` | 스크린샷 2장 |

## 7. 다시 돌리는 법

```bash
# QA 전용 DB (개발 DB 와 따로)
docker run -d --name seoulisland-release-qa-pg -e POSTGRES_USER=seoulisland -e POSTGRES_PASSWORD=release-qa-only -e POSTGRES_DB=seoulisland -p 15433:5432 postgres:16
curl -X PUT http://localhost:9000/seoulisland-release-qa
cd backend && DB_URL=jdbc:postgresql://localhost:15433/seoulisland DB_USERNAME=seoulisland DB_PASSWORD=release-qa-only \
  STORAGE_BUCKET=seoulisland-release-qa STORAGE_ACCESS_KEY=release-qa STORAGE_SECRET_KEY=release-qa-secret \
  WORKER_CREDENTIALS=smoke-worker:smoke-secret-0123456789 ./gradlew bootRun --args='--app.worker.autostart=false --server.port=18080'
cd ai-worker && WORKER_ID=smoke-worker WORKER_SECRET=smoke-secret-0123456789 BACKEND_URL=http://localhost:18080 GENERATION_PROVIDER=fake python -m seoulisland_worker
cd frontend && BACKEND_PORT=18080 npx vite --port 5173
SMOKE_API=http://localhost:18080 SMOKE_PHOTO=1 node scripts/smoke-vehicle-customization.mjs
SMOKE_API=http://localhost:18080 SMOKE_DB_CONTAINER=seoulisland-release-qa-pg node scripts/smoke-vehicle-release.mjs
node scripts/vehicle-release-browser.mjs --headless
```

(QA 저장소 키 · 비밀번호는 로컬 일회용 컨테이너 · S3 mock 전용 값이다)
