# 차량 생태계 · 레이싱 로드맵 진행 현황

단계마다 production 코드 · 자동 테스트 · build · 수동 확인 · main 머지를 근거로 판정한다. 문서만 있으면 완료로 보지 않는다.
요청서의 `vehicle-ecosystem-master-plan.md` · `AGENTS.md` 는 저장소에 없다(2026-10-22 `origin/main` af73c39 기준). 이 문서가 단계 기록을 대신한다.

| 단계 | 내용 | 상태 | 근거 | MR |
|---|---|---|---|---|
| 1 | 현황 분석 | 완료 | `vehicle-visual-style-spec.md` §0 · §9 (근거 코드 목록) | main 머지됨 |
| 2 | 차량 미술·형태 기준 | 완료 | `docs/designs/vehicle-visual-style-spec.md` (치수표 §4.2) | main 머지됨 |
| 3 | 차종·등급·성능·가격·상점 | 완료 | `V41__vehicle_models.sql` · `backend/.../vehiclemodel` · `frontend/src/game/vehicleModels.js` · `VehicleModelShop.jsx` · `VehicleModelApiTest` | main 머지됨 |
| 4 | 실제 차량 5종 외형 | 완료 (main 머지됨, !193 에 포함 834bef8) | 아래 §4 | [!192](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/192) · `feat/vehicle-chassis-visuals` |
| 5 | 실제 주행 성능 검증·튜닝 | 완료 (main 머지됨 834bef8) | 아래 §5 | [!193](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/193) · `feat/vehicle-driving-tuning` |
| 6 | 모든 차종 색상·재질 | 완료 (main 머지됨 09fb59e) | 아래 §6 | [!195](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/195) · `feat/vehicle-materials-by-chassis` |
| 7 | 모든 차종 스티커·그림 | 완료 (main 머지됨 9058ede) | 아래 §7 | [!196](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/196) · `feat/vehicle-decals-by-chassis` |
| 8 | 차량 편집기 통합 | 리뷰 대기 | 아래 §8 | `feat/vehicle-editor-integration` |
| 9~14 | 사진 업로드 안정화 ~ 카트 마감 | 미착수 | — | — |
| 15 | 카트 트랙·싱글 모드 확장 | 리뷰 대기 | 아래 §15 | [!198](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/198) · `feat/kart-tracks-and-modes` |
| 16~19 | 오픈월드 레이스 ~ 아이템전·시즌 | 진행 중 (별도 작업) | — | — |

## 4단계: 실제 차량 5종 외형 (2026-10-22)

### 사용자에게 보이는 변화

- 상점에서 차종 탭을 고르면 섬과 같은 3D 차가 돈다. 카드에 마우스·키보드 포커스를 두면 그 등급 모습(휠·등·장식)으로 바뀐다.
- 기본 차(서버 차 없음 · 손님)와 시스템 기준 차(PROCEDURAL)에 모델을 입히면 차체도 그 차종으로 바뀐다. 그린 탈것 · AI GLB 차는 고유 겉모습 그대로 성능만 바뀐다.
- 다른 주민 화면에도 같은 차종으로 보이고, 모델을 바꾸면 커밋 직후 다시 그려진다(같은 GLB 는 다시 받지 않음).
- GLB 를 못 받으면(주소 없음 · 네트워크 · 깨진 파일) 그 차종의 절차형 차로 탄다.

![차종 5종 × 등급 4종](vehicle-chassis/s4-classes-grades.png)
![섬 기본 카메라보다 약 2배 먼 거리](vehicle-chassis/s4-island-distance.png)

왼쪽부터 OPEN · KEI · SEDAN · SUV · SPORTS. 위 그림은 뒤에서부터 ELITE(금색 별 휠 · 벨트 장식 띠) · RARE(보라 5살 휠 · 가로 띠 등) · PREMIUM(하늘색 휠 · 둥근 등) · COMMON.

### 구현

| 파일 | 내용 |
|---|---|
| `frontend/src/game/vehicleChassis.js` (신규) | 스펙 §4.2 치수표 `CHASSIS`, 차종별 조각 목록(한 번만 정의 · `rbox` geometry 캐시 · `toonMat` 재질 캐시 · 등 재질 공용), `makeChassisBody` · `chassisTemplate` · `equipChassis` · `chassisOf`. OPEN 은 기존 `makeBody` 그대로 |
| `frontend/src/game/car.js` | `makeWheel(r, hub)`: 등급 휠(원판 · 5살 · 별, 등급 색). hub 없으면 예전 바퀴 그대로. `setTemplate` 이 `attachment.hub` 전달 |
| `frontend/src/game/myVehicle.js` | PROCEDURAL 차 = 차종 템플릿 + 차종 차체 + 서버 성능. GLB 실패·주소 없음 = 같은 차종 절차형 차(`fallback: true`). AI GLB 는 몸체 그대로(휠 색만 등급) |
| `frontend/src/vehicle/proceduralVehicle.js` · `vehicleAppearance.js` | 차종이 OPEN 이 아니면 그 차체에 꾸미기 차체색·보조색만(스티커는 7단계). 캐시 열쇠에 차종·등급 포함 |
| `frontend/src/game/remoteCars.js` | 섬 카드 `tpl.bodyClass` · `tpl.grade` 로 차종 차. 차종·등급이 바뀔 때만 다시 그림. GLB 차 바퀴는 서버 붙임새 |
| `frontend/src/game/engine.js` | 손님·서버 차 없음: 이번 판 모델 차종 차(`useLocalChassis`). 계정이 바뀌거나 고른 차가 없으면 OPEN 기본 차로 되돌려 이전 계정 겉모습·성능이 남지 않음 |
| `frontend/src/components/ChassisPreview.jsx` · `VehicleModelShop.jsx` | 상점 3D 미리보기(공유 geometry·재질은 dispose 안 함). 입히기 안내가 실제로 바뀐 것(차체+성능 / 성능만)을 말함 |
| `backend/.../island/IslandVehicles.java` | 섬 카드 `tpl` 에 `bodyClass` · `grade` (서버 `effectiveModel` 규칙: 지금 주인이 가진 모델만) |
| `backend/.../vehiclemodel/VehicleModelService.java` · `island/Island.java` · `IslandAppearanceRelay.java` | 모델 적용 커밋 뒤 `ModelApplied` → 그 차를 띄운 주민 카드를 DB 로 다시 확인해 `{t:vehicle}` 방송 |

DB 마이그레이션 · 새 API 없음. 섬 카드 `tpl` 에 필드 추가만(예전 클라이언트는 무시).

### 치수 (Box3 실측, 로컬 m · 바퀴 포함)

| 차종 | L × W × H 실측 | 스펙 §4.2 | 충돌 length | 바퀴 r |
|---|---|---|---|---|
| OPEN | 2.680 × 1.700 × 1.285 | 2.68 × 1.70 × 1.29 | 2.60 | 0.28 |
| KEI | 2.320 × 1.580 × 1.316 | 2.30 × 1.56 × 1.32 | 2.22 | 0.26 |
| SEDAN | 2.700 × 1.680 × 1.176 | 2.70 × 1.66 × 1.18 | 2.60 | 0.28 |
| SUV | 2.660 × 1.740 × 1.355 | 2.66 × 1.72 × 1.36 | 2.58 | 0.32 |
| SPORTS | 2.700 × 1.740 × 0.996 | 2.70 × 1.72 × 1.00 | 2.60 | 0.28 |

모두 ±0.02 이내. 폭은 바퀴 허브 바깥면(바퀴 중심 x + 0.13)까지라 스펙 표보다 0.02 넓은 쪽 끝이다.

### 검증

| 항목 | 결과 |
|---|---|
| `tests/vehicleChassis.test.js` (11) | 치수 ±0.02 · 바닥 y=0 · 원점, OPEN 동일성, 차종 구분(높이·길이 순위 · 옆/위 비율 ±5% · 고유 부품), meshTag · 앞 노랑/뒤 빨강 등, 등급은 실루엣 불변, geometry 공유 표시, 충돌 폭 1.5 · 길이 ≤ 2.6, 철도 입체교차 여유(SUV 0.36 ≥ 0.35), 창 끝 z-fighting 없음 |
| `tests/vehicleChassisEquip.test.js` (7) | PROCEDURAL 차종 외형+성능, 모델 없으면 OPEN+스티커 면, 캐시 차종 분리, 꾸미기 실패 → 같은 차종, GLB 실패 → 같은 차종 절차형(성능 유지), AI GLB 몸체 보존, 원격 차종 표시·재그리기·공유 geometry 미해제·GLB 재다운로드 없음 |
| `tests/vehicleGlb.test.js` 1건 수정 | GLB 실패 시 "예전 몸체 유지" → "OPEN 절차형 차"(4단계 요구) |
| `npm test` 전체 | 544 중 543 통과. 실패 1건은 `roadPlan.test.js` 의 도로 계획 시간 측정(벽시계)으로, 단독 실행 시 통과(4.6초). 바꾼 파일을 import 하지 않음 |
| `npm run build` | 성공 |
| backend `IslandVehicleSyncTest` (+1 `차종_외형_동기화`) · `vehiclemodel.*` · `IslandSocketTest` | 통과 |
| 수동 확인 | headless Edge + 임시 Vite(5199)로 5종 × 4등급 렌더 캡처(위 그림). 창 z-fighting 발견 → 기둥 위치 수정 → 재캡처. 실제 게임 화면(로그인 · 차고 · 두 계정 원격)은 미확인 |

### 알려진 제한 · 다음 단계로 넘김

- 신규 4차종의 옆면 스티커는 아직 없다(7단계). 지금은 꾸미기 차체색·보조색만 입는다.
- 차종별 색 영역 · 보호 영역 테스트 · finish 표현은 6단계.
- 원격 차의 차체색은 기존대로 다른 주민 기본색(`#8fc7ff`)이다(외형 동기화 확장은 12단계).
- `fitBody` 는 여전히 AI GLB 를 OPEN 외형 상자에 맞춘다(스펙 §10-3).
- 카트 레이스 외형은 14단계.

## 5단계: 실제 주행 성능 검증·튜닝 (2026-10-22)

4단계 MR 이 아직 main 에 없어 `feat/vehicle-chassis-visuals` 위에 쌓았다(4단계를 먼저 머지).

### 사용자에게 보이는 변화

- 광장 배율이 실제 주행에 들어갔다. 스포츠카는 광장에서 0.8배로 느려지고(스펙 §4), 나머지 차종은 광장에서 차도와 같다.
- 성능 수치(서버 V41 · 상점 막대)는 바꾸지 않았다. 20개 모델 모두 스펙 값 그대로 실제 운전에서 역할대로 나오는 것을 확인했다.

### 구현

| 파일 | 내용 |
|---|---|
| `frontend/src/game/roadPlan.js` | `surfaceKind(m, k)` → `'road'` · `'plaza'`(차도·강변도로가 아닌 `T.PLAZA`) · `'offroad'`. road + plaza = 기존 `isRoadSpeedTile` |
| `frontend/src/game/seoulMap.js` | `surfaceAt(x, z)`. `roadSpeedAt` 은 그대로 |
| `frontend/src/game/movementSpeed.js` | `surfaceMultiplier`, `carSpeedLimit(physics, { surface })`. 예전 `road` 불리언도 받음. plaza 없는 템플릿은 1 |
| `frontend/src/game/car.js` | `Car.update` 가 `map.surfaceAt` 으로 상한을 정하고 `{ surface }` 를 돌려줌. 비포장 관성 규칙 그대로 |
| `frontend/tests/driveCourses.js` (신규) | 실제 `Car` 로 도는 검증 코스: 직선 100u · 골목(6u 직선 7개 + 반경 1.6u 유턴 6번, 터보 없이) · 비포장 100u · 광장 100u · 혼합 300u |

`MAX_MOVEMENT_STEP` · 터보 배율 · 서버 값 · DB · API 변경 없음.

### 코스별 실측 (60 fps, 초, 직선·비포장·광장·혼합은 터보)

| 등급 | 차종 | 직선 | 골목 | 비포장 | 광장 | 혼합 |
|---|---|---|---|---|---|---|
| 일반 | OPEN | 4.15 | 18.52 | 7.48 | 4.15 | 12.40 |
| 일반 | KEI | 4.22 | **15.68** | 7.12 | 4.22 | 12.67 |
| 일반 | SEDAN | 4.05 | 19.00 | 7.28 | 4.05 | **12.03** |
| 일반 | SUV | 4.53 | 20.50 | **5.43** | 4.53 | 12.17 |
| 일반 | SPORTS | **3.62** | 19.02 | 9.12 | 4.37 | 12.22 |
| 최상급 | OPEN | 3.83 | 17.77 | 6.90 | 3.83 | 11.38 |
| 최상급 | KEI | 4.15 | **15.08** | 7.07 | 4.15 | 12.58 |
| 최상급 | SEDAN | 3.77 | 18.60 | 6.73 | 3.77 | **11.08** |
| 최상급 | SUV | 4.23 | 19.82 | **5.07** | 4.23 | 11.23 |
| 최상급 | SPORTS | **3.33** | 18.60 | 8.38 | 4.02 | 11.17 |

고급·희귀도 같은 순위다(테스트가 4등급 모두 검사). 가장 비싼 차(최상급)도 무료 기본 차보다 혼합 코스에서 최대 11.9% 빠르다(상한 15%).

### 검증

| 항목 | 결과 |
|---|---|
| `tests/vehicleDriving.test.js` (7) | 노면 배율 · 20개 모델의 0→95% / 정지거리 / 최소 회전반경이 상점 공식과 일치, 상점 막대 = 같은 physics · 30/60/120 fps 혼합·골목 시간 3% 안 + 순위 동일 · 4등급 모두 직선 SPORTS / 골목 KEI / 비포장 SUV / 혼합 SEDAN 1위, 광장 SPORTS < SEDAN · 최상급 ≤ 기본 차 +15%, 등급 오를수록 느려지지 않음 · dt 0.05 터보로 r 0.12 기둥 관통 0건(20개) · 충돌 크기 공통 + 기본 차 1.0u 골목 통과 |
| `tests/roadPlan.test.js` (+1) | 실제 서울섬 지도 전체 칸: `surfaceKind ≠ offroad` ⇔ `isRoadSpeedTile`, 광장 칸 존재, 차도 칸은 항상 road |
| 서버·프론트 성능값 일치 | 기존 `vehicleModels.test.js`(폴백 표 = V41 시드) 통과 |
| `npm test` 전체 (4단계 포함) | 553 중 552 통과. 실패 1건은 기존 `roadPlan.test.js` 도로 계획 시간 측정(벽시계) |
| `npm run build` | 성공 |
| 스모크 (브라우저) | 임시 Vite(5391) + `scripts/e2e-drawn-vehicle.mjs --headless`: 23/23 통과(섬 소환 · W 주행 · D 조향 · V 재소환 포함) |

### 알려진 제한

- OPEN 은 우세 코스가 없는 기본 차다. 대신 혼합 코스에서 꼴찌가 되지 않는 것을 고정했다(일반 등급은 KEI 가 가장 느림).
- 골목 코스는 운전자가 커브 반경에 맞춰 감속하는 이상적 조작이다. 실제 사람 조작 차이는 13단계 출시 검증에서 본다.

## 6단계: 모든 차종 색상·재질 (2026-10-22)

4 · 5단계가 main 에 머지된 뒤(834bef8) main 위로 옮겼다.

### 사용자에게 보이는 변화

- 꾸미기의 차체색 · 보조색 · 마감(무광 · 유광 · 메탈릭)이 5차종 모두에 같은 규칙으로 입혀진다. 유리 · 바퀴 · 휠아치 · 등 · 좌석은 바뀌지 않는다.
- 마감은 그린 탈것과 같은 툰 차이(명암 단계 + 가장자리 빛)로 보인다. 금속 반사 · PBR 은 쓰지 않는다.
- **다른 주민 화면**에서도 절차형 차가 주인이 장착한 색 · 보조색 · 마감으로 보인다(예전: 모두 하늘색 `#8fc7ff`). 주인이 다른 꾸미기를 장착하거나 장착 중인 꾸미기를 고치면 커밋 뒤 바로 바뀐다.
- **카트 레이스**도 절차형 차면 장착 꾸미기의 차체색을 쓴다(예전: GLB 칠 색만 읽어 절차형 차는 기본 카트색).

### 구현

| 파일 | 내용 |
|---|---|
| `frontend/src/vehicle/vehicleAppearance.js` | `paintMaterial(hex, finish)`: 색 보정 없는 툰 + 마감(명암 단계 · 가장자리 빛). `buildChassisColoredBody` · `buildCustomizedBody` 가 마감을 입힘. `disposeCustomizedBody` 는 칠 재질마다 한 번만 정리 |
| `frontend/src/vehicle/drawing3d/finish.js` | `withRim(material)` 분리(그린 탈것 `finishMat` 은 그대로 이것을 씀) |
| `frontend/src/game/remoteCars.js` | `readLook(tpl.look)` → 차종 차에 주인 색 (`buildChassisColoredBody`). 다시 그리는 열쇠에 `look.k`(preset id@version). 바꿀 때 이 차가 가진 칠 재질만 정리(`releaseBody`) |
| `frontend/src/game/engine.js` | 카트 외형 snapshot: 절차형 차는 `activeCustomization.data.bodyColor` |
| `backend/.../island/IslandVehicles.java` | 절차형 차 카드 `tpl.look = { b, s, f, k }`(장착 preset 의 차체색 · 보조색 · 마감 · id@version). 스티커 · 업로드 파일은 보내지 않음. 못 읽으면 생략(보는 쪽 기본색) |
| `backend/.../customization/CustomizationService.java` | `CustomizationChanged` 이벤트: 장착 · 장착 preset 데이터 수정 · 만들며 장착 |
| `backend/.../island/IslandAppearanceRelay.java` | 커밋 뒤 `CustomizationChanged` → 그 차 카드를 DB 로 다시 확인해 `{t:vehicle}` 방송(차종 적용과 같은 경로) |

DB 마이그레이션 · 새 API 없음. 섬 카드 `tpl` 에 `look` 필드 추가만(예전 클라이언트는 무시).

### 검증

| 항목 | 결과 |
|---|---|
| `tests/vehicleMaterials.test.js` (7) | 5차종 색 영역(body · secondary 각 1개 이상, 지정 색) · 모든 mesh 가 스펙 §5.3 태그 · 보호 영역 색 불변(2등급 × 2색 · 마감), 신규 4차종 보호 재질은 공유 객체 · 같은 색 두 대도 칠 재질 분리, 한 대 정리가 다른 차 · 공유 재질을 건드리지 않음 · 마감 = MeshToonMaterial(금속 · 거칠기 · 환경맵 없음), 세 마감의 명암 단계가 다름 · 야간: 5차종 모두 앞 2 · 뒤 2 등이 빛을 받지 않는 재질, 앞뒤 색 다름 · 원격: 카드 색 표시, 같은 look 은 다시 안 그림, 바뀌면 새로 그리고 예전 칠 재질 정리, 이상한 look 은 기본색 · 재접속: 저장된 정본(id@version)에서 같은 차종 · 색 · 마감, 같은 정본은 캐시 재사용 |
| backend `IslandVehicleSyncTest` (+1 `꾸미기_색_동기화`, 8건) · `IslandSocketTest` (6건) | 통과. 실제 로그인 두 계정: A 기준 차 → B 가 기본 색 look 받음 → A 가 장착 preset 수정(PATCH) → B 가 커밋 뒤 새 색 · 마감 받음 |
| `npm test` 전체 (4~6단계) | 560 중 559 통과. 실패 1건은 기존 `roadPlan.test.js` 도로 계획 시간 측정(벽시계) |
| `npm run build` | 성공 |
| 스모크 (브라우저) | 임시 Vite(5391) + `scripts/e2e-drawn-vehicle.mjs --headless` 23/23 |
| 실서버 꾸미기 스모크 (`smoke-vehicle-customization.mjs`) | 미실행: 로컬 백엔드는 GPU worker · `.env` 가 있어야 뜬다(`scripts/dev.sh`). 대신 위 백엔드 통합 테스트(실제 HTTP · WebSocket)로 확인 |

### 알려진 제한

- 카트는 아직 차체색만 쓴다(보조색 · 마감 · 스티커 · 휠은 14단계).
- 원격 차는 스티커 없이 색만 보인다(검증된 합성 snapshot 전달은 7 · 12단계).
- OPEN(기존 `makeBody`)의 유리 · 좌석 재질은 예전처럼 차마다 만든다(색은 바뀌지 않음, 공유는 신규 4차종만).

## 7단계: 모든 차종 스티커·그림 (2026-10-22)

6단계가 main 에 머지된 뒤(09fb59e) main 위에서 시작했다.

### 사용자에게 보이는 변화

- 경차 · 세단 · SUV · 스포츠카에도 스티커와 내가 올린 그림이 붙는다. 같은 꾸미기는 어느 차종에서든 **같은 실제 자리 · 같은 크기**에 그려진다(모든 차종이 seoul-car 와 같은 1024×512 옆면 캔버스 · 같은 1 px = 0.00254 m 투영, 이미지 오른쪽 = 차 앞).
- 창문 · 바퀴(아치) · 앞뒤 범퍼에는 스티커가 그려지지 않는다(보호 마스크). 바퀴 아치 테두리는 덮을 수 없다.
- 꾸미기 편집기는 고른 차의 **지금 차종** 옆면으로 미리 보여 주고, 스티커가 그 차종에서 절반 넘게 가리면 "경차에는 스티커 2번이 창문에 가려져요" 처럼 이유를 보여 주며 장착 버튼을 막는다.
- 서버도 같은 판정으로 막는다: 안 맞는 꾸미기 장착 · 장착 중인 꾸미기를 안 맞게 고치기 · 장착 꾸미기와 안 맞는 차종 모델 적용 → `409 CHASSIS_INCOMPATIBLE` + 이유(차종 · 몇 번 스티커 · 창/바퀴/범퍼/차체 밖).
- **다른 주민 화면**에도 스티커가 보인다. 원본 업로드 주소가 아니라 서버가 크기 · 형식 · raw RGBA 해시를 확인하고 다시 저장한 합성 cache PNG(그 차종으로 합성한 것)의 짧은 서명 주소만 보내고, 받는 쪽은 해시를 다시 확인한다.

![같은 스티커 두 장(불꽃 · 별, 오른쪽 면)을 경차 · 세단 · SUV · 스포츠카에 — 별은 앞바퀴 아치에서 잘린다](vehicle-chassis/s7-decals-by-chassis.png)

### 구현

| 파일 | 내용 |
|---|---|
| `frontend/src/vehicle/chassisSides.js` (신규) | 차종 조각 목록(`vehicleChassis.CHASSIS_PARTS`)에서 옆면 영역(차체 패널 · 창 · 바퀴 아치/테두리 · 범퍼 · 보조색 띠)을 만들고 마스크 3장 + 편집기 바탕 그림을 그림. `chassisTemplateFor(cls, base)` 는 `loadTemplate()` 결과와 같은 꼴(합성기 · 미리보기 · 3D 면이 그대로 씀). OPEN 은 기존 seoul-car 템플릿 그대로 |
| `shared/vehicle-customization/templates/chassis-sides.v1.json` (신규, 생성물) | 차종별 영역 + 마스크 raw RGBA SHA-256 + 맞음 규칙. `node frontend/scripts/build-chassis-sides.mjs [--check]` |
| `shared/vehicle-customization/fixtures/chassis-fit-cases.v1.json` (신규, 생성물) | 프런트 판정 사례 42 스티커 × 5 차종 — 백엔드가 같은 답인지 검사 |
| `frontend/src/vehicle/decalFit.js` (신규) | 맞음 판정: 스티커 사각형 16×16 점을 정변환해 보이는 비율 ≥ 0.5. 이유 = 가장 많이 가린 것(창 → 차체 밖 → 바퀴 → 범퍼 → 등 순서로 분류) |
| `frontend/src/vehicle/vehicleAppearance.js` | 3D 스티커 면을 그 차종 차체에 raycast(차종별 캐시), `buildCustomizedBody` 가 차종 차체 사용 |
| `frontend/src/vehicle/proceduralVehicle.js` | 장착 차가 신규 차종이면 그 차종 템플릿으로 합성해 붙임. 안 맞으면 색만 + `userData.decalBlocked`(이유) |
| `frontend/src/game/remoteCars.js` | `tpl.look.art` 의 cache PNG 두 면을 받아 해시 확인 → 차종 차체에 붙임. 늦은 결과 · 해시 불일치는 버리고 색만 |
| `frontend/src/components/vehicleCustomization/VehicleCustomizationPanel.jsx` · `customizationApi.js` | 편집기 미리보기 · cache 합성을 지금 차종 템플릿으로, cache 에 `bodyClass` 기록, 안 맞으면 이유 표시 + 장착 막기, `CHASSIS_INCOMPATIBLE` 문구 |
| `backend/.../customization/ChassisFit.java` (신규) | 같은 JSON · 같은 식의 판정 (렌더링 없음) |
| `backend/.../customization/CustomizationChassisGuard.java` (신규) | 스티커 크기(stock 목록 · `customization_decal_files`), 차의 지금 차종(주인이 가진 모델만), `409 CHASSIS_INCOMPATIBLE` |
| `backend/.../customization/CustomizationService.java` · `CustomizationStore.java` · `CustomizationFileService.java` | 장착 · 만들며 장착 · 장착 preset 수정에서 검사, 저장 때 `compatible_body_classes` 기록 · 응답 `compatibleBodyClasses`, cache 에 `body_class`, cache 가 붙으면 섬에 다시 알림 |
| `backend/.../vehiclemodel/VehicleModelService.java` | 모델 적용 전 장착 꾸미기가 새 차종에 맞는지 |
| `backend/.../island/IslandVehicles.java` · `Island.java` | 카드에 지금 version · 지금 차종으로 합성된 cache 두 면(저장 키는 카드 안에만), 보낼 때 서명 주소 · 해시로 `tpl.look.art` |
| `backend/.../generation/save/SaveService.java` · `SaveDtos.java` | 내 차 목록 항목에 `bodyClass` (편집기가 차종 템플릿을 고름) |
| `V46__customization_chassis_fit.sql` | `vehicle_customizations.compatible_body_classes` (NULL = 이전 행, 읽을 때 계산), `vehicle_customization_artifacts.body_class` (기존 행 OPEN). 추가만, 기존 데이터 보존 |
| `shared/vehicle-customization/contract.v1.json` | 오류 코드 `CHASSIS_INCOMPATIBLE` (409) |

API 호환: 응답에 필드 추가만(`compatibleBodyClasses`, `preview.*.bodyClass`, 목록 `bodyClass`), cache PUT 의 `bodyClass` 는 선택(없으면 OPEN). 새 오류 코드 하나.

### 검증

| 항목 | 결과 |
|---|---|
| `tests/vehicleDecalsByChassis.test.js` (7) | shared JSON · fit 사례 = 코드 결과(마스크 golden 해시) · 마스크 불변식(보호 ⊂ 차체, 보조 ∩ 보호 = ∅, 창 · 아치 · 범퍼 위 차체 픽셀 0) · 5차종 × 2면 이미지 오른쪽 = 차 앞(2D 픽셀 · 3D 면 u→+z, 면 방향 ±x) · z-order 바꾸면 해시 다름, 같은 입력 같은 해시, cache 로 보내는 해시 = 합성 해시 · 차종 정보 · 판정(아래 차체 = 5차종 모두, 창 · 바퀴 · 범퍼 막힘과 이유, 크기 모름, 10개 제한) · 장착 차 차종 차체에 스티커 면 2장 / 안 맞으면 색만 + 이유 · 원격 cache PNG 해시 확인, 불일치 → 색만, 늦은 결과 버림 |
| `tests/vehicleApi.test.js` 1건 수정 | cache PUT 본문에 `bodyClass` (의도한 계약 추가) |
| backend `ChassisFitTest` (2) | 프런트가 만든 210 사례에서 맞음 · 이유 · 비율이 모두 같음 · 경계(크기 모름, 빈 꾸미기, 모르는 차종, 문구) |
| backend `VehicleCustomizationApiTest` (+1 `차종_스티커_호환`, 16건) | 맞는 차종 저장 · 응답, 오픈카 장착 → 스포츠카 모델 적용 409(차종 그대로) → 스티커 없는 꾸미기로 바꾼 뒤 적용 → 높은 별 장착 409(details: SPORTS · 0번 · outside) · 만들며 장착 409(아무것도 안 생김) · 장착 preset 안 맞게 수정 409(version 그대로) · 장착 안 한 preset 은 수정 가능 · cache `bodyClass` 기록 / 모르는 차종 400 · 목록 `bodyClass` |
| backend `IslandVehicleSyncTest` (8, 꾸미기 동기화 확장) | 두 계정: 장착 preset 의 두 면 cache 가 붙으면 B 가 `tpl.look.art` 서명 주소 · 해시를 받음, 저장 키는 안 보냄 |
| backend 전체 `./gradlew test` | 통과 (exit 0) |
| worker 전체 (`python -m unittest discover -s tests`, 임시 venv) | 291 통과 (계약 파일에 오류 코드 추가만) |
| `npm test` 전체 | 603 중 602 통과 (실패 1건은 기존 도로 계획 시간 측정) |
| `npm run build` | 성공 |
| 스모크 (브라우저) | 임시 Vite(5391) + `scripts/e2e-drawn-vehicle.mjs --headless` 23/23 |

### 알려진 제한

- 판정 기준(보이는 비율 0.5)은 스티커 **사각형** 기준이다. 투명한 여백이 많은 그림은 실제보다 덜 보이는 것으로 계산될 수 있다.
- 차종을 바꾸면 그 차종으로 합성한 cache 가 새로 올라오기 전까지 다른 주민에게는 색만 보인다(편집기에서 저장하면 지금 차종으로 올라감). 주행 중 자동 재합성 · 업로드는 8 · 11단계(편집기 통합 · 저장 흐름)에서.
- 편집기는 아직 차종을 고르는 단계가 없다(지금 차종으로만 미리 봄) — 8단계.
- 스포츠카 뒤 스포일러 옆면도 차체 패널로 잡혀 있어 아주 작은 스티커는 그 위에도 붙을 수 있다.

## 8단계: 차량 편집기 통합 (2026-10-22)

7단계가 main 에 머지된 뒤(9058ede) main 위에서 시작했다.

### 사용자에게 보이는 변화

- 꾸미기 탭 맨 위에 **단계 표시**: 차 고르기 → 꾸미기 → 비교하기 → 저장하기 → 장착하기. 끝난 단계는 ✓, 지금 단계는 강조되고 단계가 바뀌면 "지금: …" 제목으로 키보드 포커스가 옮겨진다(`aria-current="step"`).
- **초보 / 고급 모드** (계정마다 기억, 처음엔 초보). 초보: 색 · 마감 · 스티커 붙이기 · 끌어 옮기기 · 선택 스티커 지우기 · 저장 · 장착만. 고급: 위치 · 크기 · 회전 · 뒤집기 · 투명도 · 순서(z-order) 세부 조정 + 사진으로 만들기.
- **🚗 주행 모습**: 섬에서 타는 차와 같은 함수로 만든 3D 차(차종 차체 · 등급 휠 · 스티커)를 바로 보여 준다. 지금 차종에 안 맞는 꾸미기면 섬에서처럼 색만 보인다고 알려 준다.
- **차종 바꾸기**(가진 성능 모델이 둘 이상일 때): 새 차종에 맞는 스티커는 그대로 두고, 창 · 바퀴 · 범퍼에 가리는 스티커만 이유와 함께 물어본 뒤 뺀다(되돌리기로 살릴 수 있음). 장착 중인 꾸미기면 먼저 맞게 저장한 뒤 차종을 바꾸고, 그 차종으로 합성한 cache 를 다시 올린다(다른 주민 화면의 스티커).
- 자동 저장은 이 탭의 사본(draft)만 바꾸고, 서버 정본은 저장 버튼으로만 바뀐다(기존 규칙 유지). 저장 실패 · 버전 충돌이면 편집 중 사본과 마지막 서버 상태를 그대로 둔다.
- **계정이 바뀌면** 이전 계정의 차 · 꾸미기 · 알림 · 올린 그림 · 모드를 모두 비우고 새 계정 것으로 다시 읽는다. 바뀌기 전에 보낸 요청의 늦은 응답(목록 · 열기 · 저장 · 장착 · 차종 바꾸기)은 화면에 섞지 않는다.

### 구현

| 파일 | 내용 |
|---|---|
| `frontend/src/vehicle/editorFlow.js` (신규) | 단계 계산 `flowStep`, 모드 `MODE_FEATURES` · `loadMode`/`saveMode`(저장소 실패 시 초보), 차종 바꾸기 `keepCompatible`, 늦은 응답 막기 `requestGuard` |
| `frontend/src/vehicle/lookBody.js` (신규) | `buildLookBody` · `buildLookModel`: 섬 차(`proceduralVehicle`)와 편집기 주행 모습이 같이 쓰는 3D 생성 |
| `frontend/src/vehicle/editorState.js` | `keepDecals` 동작 (되돌리기 기록에 남음) |
| `frontend/src/vehicle/proceduralVehicle.js` | 차종 차 생성을 `buildLookBody` 로 |
| `frontend/src/components/vehicleCustomization/VehicleCustomizationPanel.jsx` | 단계 표시 · 모드 · 주행 모습 · 차종 바꾸기 · 계정 전환 초기화와 늦은 응답 무시 · 단계 포커스 |
| `frontend/src/components/vehicleCustomization/DrivingLook.jsx` (신규) · `ChassisPreview.jsx` | 편집 멈춘 뒤 0.3 초에 한 번 다시 만들어 회전 미리보기. 꾸민 차가 가진 칠 · texture 재질만 정리 |
| `frontend/src/styles/vehicleCustomization.css` | 단계 · 모드 · 주행 모습 |
| `backend/.../generation/save/SaveService.java` · `SaveDtos.java` | 내 차 목록에 `grade` · `modelCode` (주행 모습 등급 휠 · 차종 바꾸기) |

DB · 새 API 없음(목록 응답 필드 추가만).

### 검증

| 항목 | 결과 |
|---|---|
| `tests/vehicleEditorFlow.test.js` (7) | 단계 순서 · 초보가 3번(색 · 스티커 · 저장하고 장착)에 모든 단계 완료 · 모드 기능 표 · 계정별 모드 기억 · 저장소 예외에도 초보 · 차종 바꾸기: 맞으면 그대로 / SPORTS 는 창에 가리는 스티커만 빠짐 · 빼기 되돌리기/다시 · 5차종 모두 되돌리기 · 다시 하기 · 처음 상태로 · 비교가 미리보기 픽셀(합성 해시)까지 따라감 · 늦은 응답 무시 · **5차종 모두 편집기 주행 모습 = 섬 차**(양면 스티커 texture 해시 · 차체 칠 색 · 바퀴 4개) |
| backend `VehicleCustomizationApiTest` (목록 `grade` · `modelCode` 추가 검사) · 전체 `./gradlew test` | 통과 |
| `npm test` 전체 | 610 / 610 통과 |
| `npm run build` | 성공 |
| 스모크 (브라우저) | 임시 Vite(5391) + `scripts/e2e-drawn-vehicle.mjs --headless` 23/23 |

### "신규 사용자 3분" 기준

- 초보 모드 기본값에서 새 사용자가 할 일: 기본 차 받기(1) → 색 고르기(1) → 스티커 고르기(1) → "저장하고 장착"(1) = **4번 누르기**(단계 표시가 다음 할 일을 보여 줌). 위 테스트가 상태 전이로 같은 흐름을 고정한다.
- **실측(사람 · 실서버)은 미실행**: 회원 흐름 브라우저 확인에는 로컬 백엔드가 필요하고, 백엔드는 DB · 오브젝트 저장소 자격 증명(`.env`)이 있어야 뜬다. 13단계 출시 검증에서 두 계정 브라우저 E2E 와 함께 잰다.

### 알려진 제한

- 차종 바꾸기 버튼은 가진 모델 중 차종마다 가장 높은 등급 하나만 보여 준다(등급 고르기는 성능 상점에서).
- 주행 모습은 회전 미리보기 하나다(섬 조명 · 밤 효과는 섬에서 확인).

## 15단계: 카트 트랙과 싱글 레이스 모드 확장 (2026-10-22)

### 사용자에게 보이는 변화

- 카트 출발 전 화면에 `트랙` · `모드` 버튼이 생겼다. 트랙은 면허시험장 초보 코스(기존 그대로) · 남산 테크니컬(좁은 길 · 연속 헤어핀) · 올림픽대로 스피드(넓은 길 · 긴 직선 · 부스터 4개).
- 모드: AI 그랑프리(AI 3대 · 순위 보상) · 타임어택(혼자 · 기록만, 코인 0) · 연습(혼자 · 99바퀴 · 기록·보상 없음, 지난 시간·베스트 랩 표시).
- 결과 화면과 출발 화면의 최고 기록은 트랙·모드마다 따로다(회원: 서버 · 손님: 이번 접속). 미니맵은 트랙 크기에 맞춰 그린다.

### 구현

| 파일 | 내용 |
|---|---|
| `shared/kart-tracks.json` (신규) | 트랙 정의(중심선 제어점 · 출발 위치 · 폭 · 벽 · 패드 · 바퀴 · 체크포인트 · 제한 시간 · 서버 최소 랩). 프런트·백엔드 공용 |
| `frontend/src/game/minigames/kartTracks.js` (신규) | 정의 → `getTrack(id)`(한 번만 기하 생성) · `validateTrack`(gate 8개·간격, 폭 순서, 다른 구간 중심선 ≥ 벽×2+2m = 벽 너머 지름길 없음, 커브 반경 ≥ 2.5m, 패드·출발 격자·복귀 자리 길 위, 최소 랩 ≤ 길이×0.6/최고속도) · `MODES` · `raceSetup` · `modeReward` |
| `kartTrack.js` · `kartRace.js` | `buildTrack(shape, def)` · 바퀴당 gate 수·바퀴 수를 트랙에서. checksum 은 초보 코스면 예전과 같음 |
| `kart.js` · `kartPresentation.js` | 트랙 배경 트랙별 캐시(보이기만 전환), 트랙·모드 버튼, 혼자 모드 HUD, 미니맵 맞춤(`fitMap`) |
| `kartRecord.js` · `save.js` · `engine.js` · `ResultScreen.jsx` | 요청에 `trackId`·`mode`(15필드), 연습은 저장 안 함(`practice` 상태), 손님 기록 트랙·모드별, 출발 화면 내 기록 |
| `backend/.../kart/KartTracks.java` (신규) · `KartRaceRules` · `KartRaceService` · `KartRaceController` | 트랙·모드 검증(없으면 rookie 그랑프리), 트랙별 최소 랩·완주 시간 거절, 타임어택 1위만 · 보상 0, 트랙·모드별 최고 기록, `GET /api/v1/kart-races/records`. 해시: rookie 그랑프리는 예전 v1 그대로 |
| `V48__kart_tracks_and_modes.sql` | `track_id`·`mode` 열(기본값 = 예전 기록 보존), 검사 제약, 보상 제약 교체, 최고 기록 인덱스에 트랙·모드 |

### 검증

| 항목 | 결과 |
|---|---|
| `tests/kartTracks.test.js` (14) | 데이터 공용·초보 코스 = 기존 기하·checksum, 3트랙 검증 통과 · 지름길/좁은 길/과한 최소 랩 거절, 트랙마다 합법 3바퀴 = 24 checkpoint · best lap ≥ 서버 최소, 트랙마다 순간이동·중간 gate 지름길·역주행·결승 지름길 무효, 복귀 자리 길 위, **트랙마다 고정 seed 20경기 AI 3대 전원 완주(같은 KART_PHYSICS · 정지·벽 탈출 0)**, 모드 설정·보상, 연습 미저장, 미니맵 |
| `npm test` 전체 | 615 / 615 통과 (main rebase 후) |
| `npm run build` | 성공 |
| backend `KartTrackRulesTest`(8) · `KartRaceApiTest`(+1 트랙·모드 기록·타임어택 0·409·400·records) · 기존 kart 테스트 | 통과 |
| backend `./gradlew test` 전체 | 601 중 600 통과. 실패 1건 `AnalyticsApiTest`(이벤트 순서 flake, 카트와 무관 · 단독 재실행 통과) |
| 브라우저 스모크 | 임시 Vite 5420 + `node scripts/kart-browser.mjs tracks --headless`: 트랙 3 × 모드 3 = 9/9 통과(손님 · 그랑프리 4대/타임어택 1대 완주 24 checkpoint · 연습 1바퀴 뒤 나가기 → 저장 없음). 회원 저장 흐름은 로컬 백엔드를 띄울 수 없어 SpringBootTest(`KartRaceApiTest`)로 대신 |

### 알려진 제한

- 트랙 배경은 같은 소품(라바콘·나무·시험장 건물)을 재배치한 것이고 트랙별 고유 장식은 없다.
- 타임어택은 보상이 없다(혼자 늘 1위라 순위 보상 파밍 방지). 고스트·랭킹은 17단계.
- 서버는 여전히 물리를 재현하지 않는다. 범위·모순 + 트랙별 최소 랩만 본다(17단계에서 체크포인트 구간 검증 추가 예정).
