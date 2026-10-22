# 차량 생태계 · 레이싱 로드맵 진행 현황

단계마다 production 코드 · 자동 테스트 · build · 수동 확인 · main 머지를 근거로 판정한다. 문서만 있으면 완료로 보지 않는다.
요청서의 `vehicle-ecosystem-master-plan.md` · `AGENTS.md` 는 저장소에 없다(2026-10-22 `origin/main` af73c39 기준). 이 문서가 단계 기록을 대신한다.

| 단계 | 내용 | 상태 | 근거 | MR |
|---|---|---|---|---|
| 1 | 현황 분석 | 완료 | `vehicle-visual-style-spec.md` §0 · §9 (근거 코드 목록) | main 머지됨 |
| 2 | 차량 미술·형태 기준 | 완료 | `docs/designs/vehicle-visual-style-spec.md` (치수표 §4.2) | main 머지됨 |
| 3 | 차종·등급·성능·가격·상점 | 완료 | `V41__vehicle_models.sql` · `backend/.../vehiclemodel` · `frontend/src/game/vehicleModels.js` · `VehicleModelShop.jsx` · `VehicleModelApiTest` | main 머지됨 |
| 4 | 실제 차량 5종 외형 | 리뷰 대기 (main 미머지) | 아래 §4 | [!192](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/192) · `feat/vehicle-chassis-visuals` |
| 5 | 실제 주행 성능 검증·튜닝 | 리뷰 대기 (4단계 위에 쌓음, !192 다음에 머지) | 아래 §5 | [!193](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/193) · `feat/vehicle-driving-tuning` |
| 6~19 | 색상·재질 ~ 아이템전·시즌 | 미착수 | — | — |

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
