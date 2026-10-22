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
| 8 | 차량 편집기 통합 | 완료 (main 머지됨 a1fad4e) | 아래 §8 | [!199](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/199) · `feat/vehicle-editor-integration` |
| 9 | 자동차 사진 업로드 안정화 | 완료 (main 머지됨 6bceb9d) | 아래 §9 | [!206](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/206) · `feat/vehicle-photo-pipeline-hardening` |
| 10 | 사진을 서울섬풍 디자인으로 | 완료 (main 머지됨 b1a28c9) | 아래 §10 | [!209](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/209) · `feat/vehicle-photo-to-game-design` |
| 11 | 미리보기·저장·장착 통합 | 완료 (main 머지됨, !222 와 함께 7642bf7) | 아래 §11 | [!218](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/218) · `feat/vehicle-design-persistence` |
| 12 | 디자인 거래 · 멀티플레이 외형 동기화 | 완료 (main 머지됨 7642bf7) | 아래 §12 | [!222](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/222) · `feat/vehicle-market-multiplayer-sync` |
| 13 | 차량 시스템 출시 검증 | 완료 (main 머지됨 085f74e) | 아래 §13 · [보고서](../qa/vehicle-release-report.md) | [!231](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/231) · `test/vehicle-release-gate` |
| 14 | 기존 카트 레이스 완성도 마감 | 리뷰 대기 | 아래 §14 | `feat/kart-racing-release-closure` |
| 15 | 카트 트랙·싱글 모드 확장 | 완료 (main 머지됨 af19700) | 아래 §15 | [!198](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/198) · `feat/kart-tracks-and-modes` |
| 16 | 서울섬 오픈월드 도로 레이스 | 완료 (main 머지됨 4c927c0) | 아래 §16 | [!212](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/212) · `feat/open-world-road-races` |
| 17 | 레이스 랭킹·고스트 | 완료 (main 머지됨 84d5039) | 아래 §17 | [!220](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/220) · `feat/racing-leaderboard-ghost` |
| 18 | 실시간 멀티플레이 레이스 | 완료 (main 머지됨 f7e83f4) | 아래 §18 | [!221](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/221) · `feat/realtime-multiplayer-racing` |
| 19 | 아이템전·대회·시즌 | 완료 (main 머지됨 31bd560) | 아래 §19 | [!229](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/229) · `feat/racing-events-and-items` |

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

## 9단계: 자동차 사진 업로드 안정화 (2026-10-22)

시작 전 점검(프런트 · 백엔드 · worker): 형식 제한 · worker 품질/여러 대/너무 작음 판정 · worker 작업 사본의 EXIF 제거 · 재시도/시간 초과 · 실패가 꾸미기를 바꾸지 않음은 이미 있었다. 아래 빈 곳만 채웠다.

### 사용자에게 보이는 변화

- **올릴 권리 확인**: "내가 찍었거나 올려도 되는 사진이에요" 를 체크해야 사진을 올릴 수 있고, 서버도 확인값이 없으면 접수하지 않는다(확인 시각 기록).
- **올리기 전 검사**: 형식(JPG · PNG · WebP) · 파일 이름 확장자 · 10MB · 짧은 변 256px · 1600만 화소를 브라우저에서 먼저 보고 바로 알려 준다. 서버도 접수할 때 해상도 · 화소를 다시 본다(예전에는 worker 까지 가서야 실패).
- **사진 정보 지우기**: 서버에 보관되는 원본에서도 EXIF · GPS(위치) · 카메라 정보 · XMP · 글 메타데이터를 지운다. 사진이 누워 보이지 않도록 방향 정보만 남긴다. 픽셀은 다시 압축하지 않는다.
- **가림 · 잘림 오류**: "차가 사진 밖으로 잘렸어요"(cropped) · "차 앞을 무언가 가리고 있어요"(blocked) 를 따로 알려 준다. 여러 대 · 흐림 · 어두움 · 밝음 · 너무 작음 · 배경 구분 실패도 원인별 문구.
- **새로고침 · 재접속 복구**: 사진 분석 칸을 열면 서버의 가장 최근 분석(하루 안)을 다시 찾아 진행 중이면 이어서 보고, 끝났으면 결과 · 실패 이유를 보여 준다(예전: 같은 페이지에서만 기억).
- **원본 지우기**: 끝난 분석의 "올린 사진 지우기" 로 원본을 바로 지운다(후보는 남음, 지운 뒤 재시도는 막힘). 안 지워도 다시 쓸 일이 없으면 1시간 뒤 정리된다(예전 7일).
- 실패 · 시간 초과 · 취소 화면에 "지금 꾸미기와 타는 차는 그대로예요" 를 보여 준다.

### 구현

| 파일 | 내용 |
|---|---|
| `backend/.../customization/PhotoMetadataStripper.java` (신규) | JPEG(APP1 Exif/XMP · APP3~13 · APP15 · COM 제거, 방향만 든 최소 EXIF) · PNG(eXIf/tEXt/zTXt/iTXt/tIME) · WebP(EXIF/XMP 청크, VP8X 플래그 · RIFF 크기) — 바이트만 걷어냄 |
| `backend/.../customization/CustomizationFileService.java` | `stripPhotoMetadata`: 새 저장 키에 쓰고 파일 행(키 · 크기 · checksum) 갱신, 커밋 뒤 옛 객체 · 롤백 시 새 객체 삭제 |
| `backend/.../customization/VehicleImageJobService.java` · `Controller` · `Dtos` | 접수: `rightsConfirmed` 필수 · 해상도/화소 검사(`too-small` · `too-many-pixels`) · 원본 정리. `GET /jobs/latest`(새로고침 복구, 없으면 204) · `DELETE /jobs/{id}/source`(끝난 분석만, 다른 기능이 같은 업로드를 쓰면 그 보존 규칙) · 재시도는 원본이 지워졌으면 `JOB_NOT_RETRYABLE`(`source-deleted`) |
| `backend/.../generation/ops/RetentionCleanup.java` | 다시 쓸 일 없는 분석 원본(진행 중 · 재시도 가능 실패/시간 초과가 없고, 3D 생성 입력 · 내 그림 스티커 원본 · 그린 탈것이 쓰지 않음)은 1시간 뒤 만료 |
| `V49__vehicle_image_consent.sql` | `vehicle_image_jobs.rights_confirmed_at` · `source_metadata_stripped` (추가만) |
| `ai-worker/.../vehicle_image/segment.py` · `errors.py` | `VEHICLE_OCCLUDED`: cropped = 한쪽 옆 테두리에만 있는 색이 높이의 25% 넘게 이어짐(배경은 테두리를 둘러쌈) 또는 차 윤곽이 옆 끝에 30% 넘게 닿음 · blocked = 높이가 겹치고 틈이 좁은 두 덩어리가 각각은 차 비율이 아니고 합치면 차 한 대 비율(진짜 두 대는 합쳐서 훨씬 넓음) |
| `shared/vehicle-customization/contract.v1.json` · `tools/build_photo_fixtures.py` · `fixtures/photos/cropped-car.jpg` · `blocked-car.jpg` | 오류 코드 추가, 새 정답 사례 2개 (기존 사진 바이트 불변) |
| `frontend/src/components/vehicleCustomization/PhotoAnalysis.jsx` · `imageFiles.js` | 권리 체크 · 올리기 전 검사(`photoProblem`) · 서버 최근 분석 복구 · 사진 지우기 · 계정 전환 오류는 조용히 버림 |
| `frontend/src/vehicle/customizationApi.js` | 새 API · 원인별 문구 · **버그 수정**: 상태 감시가 계정 전환(`SESSION_CHANGED`, status 0)을 일시적 네트워크 오류로 보고 계속 묻던 것 → 바로 멈춤 |

API: 접수 본문 `rightsConfirmed` 가 필수가 됐다(예전 클라이언트는 400 — 같은 MR 의 프런트 · 스모크 스크립트가 보냄). 새 엔드포인트 2개, 새 오류 코드 1개, 마이그레이션 V49.

### 검증

| 항목 | 결과 |
|---|---|
| backend `VehicleImageJobApiTest` (+7) | 권리 확인 400 / 기록 · 원본 메타데이터 제거(새 객체 · checksum · 방향 6 · 최소 EXIF · 같은 픽셀 · 옛 객체 삭제 · worker 가 새 checksum 받음) · 접수 단계 해상도 거절 · 최근 분석 / 204 / 남의 것 안 보임 · 실패 · 시간 초과 · 취소 · 가림 실패 뒤 꾸미기 · 장착 그대로 · 원본 지우기(진행 중 409 · 지운 뒤 재시도 source-deleted · 남의 것 404) · 끝난 원본 1시간 / 재시도 가능 원본 그대로 |
| backend `PhotoMetadataStripperTest` (3) | JPEG · PNG(tEXt) · 패스스루 · 두 번 걷어도 같음 · 같은 픽셀 |
| backend 전체 `./gradlew test` (15단계 머지 뒤 main 위) | 614 통과 (실패 · 오류 0) |
| worker 전체 (임시 venv) | 291 통과 — 새 정답 사례 cropped-car · blocked-car 포함, 기존 two-cars 는 그대로 MULTIPLE_VEHICLES |
| `tests/vehiclePhotoPipeline.test.js` (4) | 올리기 전 검사 표 · 원인별 문구(계약의 user 코드 전부 문구 있음) · 권리 확인 · 최근 분석(204 = 없음) · 원본 지우기 경로 · 계정 전환 시 감시가 멈추고 늦은 진행률을 적용하지 않음 |
| `npm test` 전체 | 642 중 641 (기존 도로 계획 시간 측정 1건) |
| `npm run build` · 스모크 (`e2e-drawn-vehicle.mjs --headless`) | 성공 · 23/23 |
| 실서버 사진 스모크 (`SMOKE_PHOTO=1 smoke-vehicle-customization.mjs`) | 미실행 (로컬 백엔드 자격 증명 필요) — 스크립트는 `rightsConfirmed` 를 보내도록 고침 |

### 알려진 제한

- 로고 · 번호판 · 얼굴: 후보는 색 · 마감 · 기본 스티커(stock)만 담고 사진 픽셀을 디자인에 옮기지 않는다(worker · 서버가 upload 스티커를 거절). 사진 안에서 번호판 등을 찾아 지우는 검출은 없다 — 원본은 끝나면 1시간 안에 지워진다.
- 가림 판정은 규칙 기반이다(사람 · 기둥이 차와 같은 색이면 못 잡을 수 있음). 사진에 따라 "여러 대" · "차를 찾지 못함" 으로 나올 수 있다.
- 3D 생성(`generationApi.watchJob`)의 상태 감시도 같은 계정 전환 판정을 쓰는지는 이번 범위 밖이라 확인만 필요 (13단계 출시 검증 항목).

## 10단계: 사진을 서울섬풍 차량 디자인으로 변환 (2026-10-22)

9단계가 main 에 머지된 뒤(6bceb9d) main 위에서 시작했다.

### 사용자에게 보이는 변화

- 자동차 사진을 분석하면 **서울섬풍 디자인 3종**이 먼저 나온다: **서울 장난감**(섬 팔레트 색 · 무광 · 발바닥/하트 스티커) · **레이싱**(더 선명한 차체 · 대비 보조색 · 유광 · 보조색 레이스 줄무늬, 사진에 줄무늬가 있으면 그 높이) · **미래형**(밝고 옅은 펄 차체 · 반대 색상 네온 보조색 · 메탈릭 · 번개). 아래에 "사진 색 그대로"(기존 색상 분석: 대표색 · 줄무늬)가 남는다.
- 실제 차를 복제하지 않는다: 모양은 섬 차종 템플릿 5종 중 하나, 사진에서는 색 · 단순 무늬 · 차종 후보만 가져온다. 스티커는 기본(stock) 스티커만이라 로고 · 번호판 · 글자 · 얼굴은 들어가지 않는다. 성능(차종 모델)은 바꾸지 않는다.
- **차종 후보**: 윤곽 비율(길이/높이 · 지붕 길이)로 "사진 속 차는 SUV 같아요 (확신 82%)" 를 보여 주고, 스티커는 그 차종의 창 · 바퀴 · 범퍼를 피해 붙인다. 확신이 낮으면(50% 미만) 기본 차종(오픈카) 기준으로 만들고 이유를 말한다.
- 후보를 고르면 편집기에 **저장 전 사본**으로 열린다(서버 정본은 저장해야 바뀜). 사진 속 차종의 모델을 가지고 있으면 "○○(으)로 바꾸기" 를 제안한다(강제하지 않음).
- 디자인을 만들다 실패하면 사진 색 그대로 후보만 보여 주고 그렇다고 알려 준다.

### 구현

| 파일 | 내용 |
|---|---|
| `ai-worker/.../vehicle_image/design.py` (신규) | `chassis_hint`(윤곽 → 차종 · 신뢰도 · 낮으면 OPEN + `low-confidence`), 7단계 맞음 판정의 Python 이식(`visible_ratio`, 같은 `chassis-sides.v1.json`), `designs`(3종 · 스티커는 맞을 때까지 위아래로 한 번 옮기고 안 되면 뺌), `DESIGN_VERSION` |
| `ai-worker/.../vehicle_image/candidates.py` · `pipeline.py` | 후보 = 대표색(+줄무늬) + 디자인 3종 (최대 5, 계약 그대로). `metrics.style` · 차종 후보 · `designVersion`. 디자인 실패 시 대표색만 + `designFallback`. 예전 선명하게 · 게임 팔레트 · 단순하게 후보는 디자인으로 합침 |
| `shared/vehicle-customization/fixtures/photo-design-candidates.v1.json` · `tools/build_design_fixtures.py` (신규) | worker 가 실제로 만든 후보 — worker(같은지) · 프런트(편집기가 여는지) · 백엔드(complete 가 받는지) 공통 정답 |
| `frontend/src/vehicle/photoDesign.js` (신규) · `PhotoAnalysis.jsx` | 디자인 / 사진 색 그대로 나눠 보이기, 차종 후보 문구, 실패 대체 안내 |
| `frontend/src/components/vehicleCustomization/VehicleCustomizationPanel.jsx` | 후보를 열 때 사진 속 차종으로 바꾸기 제안(가진 모델만) |

백엔드 · DB · API 변경 없음 (후보 형식 · 계약은 그대로: 추가 정보는 `metrics` 안).

### 검증

| 항목 | 결과 |
|---|---|
| worker `test_vehicle_image_design.py` (8) | **Python 판정 = 프런트가 만든 210 사례(보이는 비율까지 같음)** · 윤곽 비율로 차종 · 확신 낮으면 OPEN + 이유 · 빈 윤곽 · 모든 디자인 스티커가 그 차종에서 보임 · 5차종 어느 것으로 맞춰도 3종 모두 스티커 자리를 찾음 · shared fixture = 지금 출력 · 같은 사진 같은 결과 · 디자인 실패 → 대표색만 + `designFallback` · 성능 · 사진 픽셀을 담지 않음 |
| worker `test_vehicle_image_pipeline.py` (갱신) | 후보 순서 · 라벨 · 디자인 3종 특성(팔레트/무광 · 선명/유광/줄무늬 · 밝음/옅음/메탈릭) · 정답 사진 사례는 색 분석 후보 기준 |
| worker 전체 | 299 통과 |
| `tests/vehiclePhotoDesign.test.js` (3) | 사진마다 디자인 3종 + 대표색 · 모두 Customization v1 · stock 스티커만 · 편집기에서 열고 고치고 되돌리기(source → mixed) · 힌트 차종에 맞음 · 그 차종 템플릿으로 합성 · 차종 후보 문구 |
| backend `VehicleImageJobApiTest` (+1 `디자인_후보_수락`, 16건) | worker 실제 후보 5개를 complete 가 받음 · 순서 · metrics 유지 · 고르기 전 꾸미기 그대로 |
| backend 전체 `./gradlew test` | 615 통과 (실패 · 오류 0) |
| `npm test` 전체 · build · 스모크 | 653 중 652 (기존 도로 계획 시간 1건) · 성공 · 23/23 |

### 알려진 제한

- 차종 후보는 윤곽 비율 규칙이라 사진 각도(옆모습이 아닌 사진)에 약하다. 그래서 확신 50% 미만은 오픈카로 둔다. 시험 사진(그린 차)은 경차 비율이지만 확신 30% 라 오픈카다.
- 디자인 스티커 위치는 차종별로 고정 규칙(+ 맞을 때까지 한 번 이동)이다. 사진의 무늬 자리를 따라가는 것은 레이싱 줄무늬 높이뿐이다.

## 16단계: 서울섬 오픈월드 도로 레이스 (2026-10-22)

### 사용자에게 보이는 변화

- 섬 네 곳에 체크무늬 깃발과 노란 출발 고리가 생겼다. 차를 탄 채 고리에 들어가면 `🏁 ○○ 코스 시작 (E)` → 3초 카운트다운(그동안 출발 잠금) → 하늘색 고리(다음 체크포인트, 결승은 노란색)를 순서대로 지난다.
- 코스: 시청 간선(스포츠카 유리 · 직선 간선) · 강남 도심(세단 유리 · 차도와 비포장이 섞임 · **터보 금지**) · 홍대 골목(경차 유리 · 급커브) · 한강 강변(SUV 유리 · 풀밭·모래 90%). 출발할 때 어떤 차종이 유리한지 알려 준다.
- 화면 위 HUD: 체크포인트 n/N · 시간 · 남은 시간 · 경고(순서 위반 · 코스 이탈 · 복귀 벌점). 끝나면 결과 카드(기록 · 보상 벨 · 코스 최고 기록 · `🚗 벨로 새 차 사기` = 차고 성능 상점).
- 보상: 완주 = 코스 기본 + 빨리 들어온 만큼(기본의 절반까지). 미완주 0. 기본 차(오픈카)로 네 코스 모두 완주할 수 있다.

### 구현

| 파일 | 내용 |
|---|---|
| `shared/road-race-courses.json` (신규) | 코스 정의(앵커 · 테마 · 우세 차종 · 터보 · 체크포인트 · 제한 시간 · 보상 · 구간 길이) + 규칙(체크포인트 반경 3.5 · 코스 폭 7 · 이탈 6초 · 벌점 3초 · 최고 속도 45u/s) |
| `frontend/src/game/roadRaceCourse.js` (신규) | 기존 지도 칸을 `gridPath` 로 이어 경로 생성(도로 재생성 없음 · 다리 제외 · 차가 설 수 있는 칸만), 중심선 · 체크포인트 · 출발 자리, `predictTime`(Car.update 와 같은 규칙의 1차원 랩 시뮬레이션: 노면 상한 · 가속 · 제동 · 커브 반경×조향) |
| `frontend/src/game/roadRace.js` (신규) | `RoadRaceJudge`: 순서형 체크포인트, 순서 위반 경고, 순간이동 무효, 코스 밖에서는 진행 위치 고정(밖으로 돌아 앞 구간에 붙는 지름길 차단), 이탈 복귀·벌점, 제한 시간, 보상 공식 |
| `frontend/src/game/roadRaceSession.js` (신규) · `engine.js` · `RoadRaceHud.jsx` · `save.js` · `api/roadRaceApi.js` | 깃발 · 고리 · 시작 안내(E) · 카운트다운 입력 잠금 · 터보 금지 코스에서 Shift 제거 · 차에서 내림/섬 떠남 = 미완주 · 회원 저장(같은 raceId·key 재시도) · 손님 이번 접속 보상 |
| `backend/.../roadrace/*` (신규) · `V54__road_races.sql` | `POST /api/v1/road-races`(멱등 · `(player_id, race_id)` 유일 → 같은 raceId 보상 한 번 · 체크포인트 수 · 순서 · **구간 길이/최고 속도보다 빠른 구간 거절** · 제한 시간 · 벌점 모순), `GET /api/v1/road-races/records`. 형식은 `backend/docs/road-races.md` |

### 코스별 예측 시간 (초, 일반 등급, `predictTime`)

| 코스 | 오픈카 | 경차 | 세단 | SUV | 스포츠카 |
|---|---|---|---|---|---|
| 시청 간선 (터보) | 9.02 | 8.75 | 8.97 | 9.83 | **8.50** |
| 강남 도심 (터보 금지) | 18.73 | 18.88 | **17.98** | 18.25 | 18.15 |
| 홍대 골목 | 8.00 | **6.57** | 8.28 | 8.78 | 8.45 |
| 한강 강변 | 12.05 | 11.50 | 11.75 | **8.83** | 14.43 |

테스트는 4등급 모두에서 같은 차종이 1위인지 검사한다. 최상급 차도 다른 차종이 유리한 코스에서는 이기지 못한다.

### 검증

| 항목 | 결과 |
|---|---|
| `tests/roadRace.test.js` (7) | 지도 칸만 · 다리/물 없음 · 같은 경로 재현, 체크포인트·결승·서버 구간 길이 = 지도 계산, 코스별 우세 차종(4등급), **기본 차가 실제 지도(땅·물가·선로 기둥 충돌)에서 네 코스 완주**(제한 시간 안 · 구간 최소 시간 위반 없음), 순서 위반, 순간이동 무효, 이탈 복귀·벌점, 시간 제한, 보상·요청 필드 |
| `npm test` 전체 | 661 중 660 통과. 실패 1건은 기존 `roadPlan.test.js` 도로 계획 시간 측정(벽시계) |
| `npm run build` | 성공 |
| backend `RoadRaceRulesTest`(7) · `RoadRaceApiTest`(3: 보상·replay·409·미완주·기록 · 순간이동 400·키 없음·401 · 같은 raceId 동시 8건 → 저장·원장 1건) | 통과. `./gradlew test` 전체도 통과(main 의 V49~V53 을 merge 하기 전) |
| main merge 뒤 SpringBootTest | **미검증** — origin/main 에 `V53__farm.sql` 과 `V53__officetel_catalog.sql` 이 함께 있어 Flyway 가 "version 53 중복" 으로 컨텍스트를 못 띄움(이 단계와 무관, main 에서 정리 필요) |
| 브라우저 스모크 | 임시 Vite(5420) + `node scripts/smoke-road-race.mjs --headless` (손님): 깃발 4개, 코스마다 E 시작 · 카운트다운 중 W 무시 · 자동 운전(실제 keydown/keyup)으로 완주 · 결과 카드 · 벨 지급, 경기 중 좌표 이동 → "순간이동 감지 — 기록 무효" = 11/11 |

### 알려진 제한

- 우세 차종은 예측 주행(벽 없는 1차원 시뮬레이션) 기준이다. 실제 섬에는 강변 가로등 같은 작은 충돌체가 있어 사람 조작 차이가 크다(강변 실제 완주 20~40초).
- 강남 도심의 세단 우세 폭은 0.7~4% 로 작다(세단은 고르게 무난한 차라 터보 금지 혼합 코스에서만 앞선다).
- 서버는 물리를 재현하지 않는다: 체크포인트 수 · 순서 · 구간 최소 시간 · 제한 시간 · 벌점 모순만 본다. 회원 저장 흐름의 브라우저 확인은 로컬 백엔드를 띄울 수 없어 SpringBootTest 로 대신했다.
- 코스는 출발→결승 한 방향이고 다른 주민과 함께 달리지는 않는다(18단계).

## 11단계: 미리보기·저장·장착 통합 (2026-10-22)

10단계가 main 에 머지된 뒤(b1a28c9) main 위에서 시작했다. 목록 · 이름 바꾸기 · 복제 · 장착 · draft(탭 사본)와 저장본 분리 · 미리보기 = 섬 외형(8단계)은 이미 있었고, 빈 곳을 채웠다.

### 사용자에게 보이는 변화

- **저장 기록(snapshot)**: 꾸미기를 저장할 때마다(만들기 · 고치기 · 이름 바꾸기 · 복제) 그 버전이 바꿀 수 없는 기록으로 남는다 — 디자인(색 · 보조색 · 마감 · 스티커) · 템플릿 버전 · 저장 때 차의 차종 · 등급 · 모델 · 사진 출처(분석 작업 · 후보 · 디자인 종류) · 데이터 해시. 꾸미기 목록에 "SUV 희귀 · 📷 · v3" 처럼 보인다. 12단계에서 판매하는 것은 이 기록(불변 판매본)이고, 꾸미기는 계속 고칠 수 있는 개인 사본이다.
- **사진 출처**: 사진 분석 후보를 골라 저장하면 출처가 남는다(서버가 내 작업 · 끝난 분석 · 실제 후보인지 확인, 꾸민 출처는 400).
- **장착 중인 디자인 지우기**: 예전에는 막혔다. 이제 지우면 안전한 기본 디자인(스티커 없음 · 모든 차종에 맞음)을 새로 만들어 장착하고, 섬의 차 · 다른 주민 화면도 바로 바뀐다. 마지막 하나는 여전히 지울 수 없다. 지운 디자인의 기록은 남는다.
- **옛 데이터**: 예전 형식 · 깨진 꾸미기는 오류 대신 안전한 기본값으로 연다(알아볼 수 있는 색 · 마감만 살리고 스티커는 뺌) — 섬의 차도 같은 규칙. 편집기에서 저장하면 지금 형식이 된다.
- 같은 요청 재시도(응답을 못 받아 다시 누름)는 같은 Idempotency-Key 라 한 번만 저장된다(만들기 · 복제, 사진 출처까지 같은 요청일 때만).

### 구현

| 파일 | 내용 |
|---|---|
| `V56__customization_snapshots.sql` | `vehicle_customization_snapshots` (preset 이 지워지면 연결만 NULL · 기록 유지, (preset, version) 하나) |
| `backend/.../customization/CustomizationStore.java` | 저장 · 수정 때 `recordSnapshot`(그때의 성능 모델 · 정본 JSON 해시), `attachPhotoOrigin`, 응답 `snapshot`, `snapshots` 목록 |
| `backend/.../customization/CustomizationService.java` · `Controller` · `Dtos` | 만들기 `origin` 확인(내 작업 · COMPLETED · 이 차 · 실제 후보 · source image/mixed) · 지문에 포함, 장착 디자인 삭제 → 기본 디자인 만들어 장착 후 삭제 + 섬 재방송, `GET /customizations/{id}/versions` |
| `backend/.../customization/CustomizationChassisGuard.java` | `modelOf` (주인이 가진 모델만, 아니면 기본 모델) |
| `frontend/src/vehicle/presets.js` | `snapshotLabel` · `safeCustomization` |
| `frontend/src/vehicle/proceduralVehicle.js` | 섬의 차: 옛 · 깨진 문서는 안전한 기본값(`userData.lookFallback`) — 예전에는 적용 실패 |
| `frontend/src/components/vehicleCustomization/*` · `customizationApi.js` | 저장 기록 표시 · 장착 디자인 지우기 허용 · 지운 뒤 목록 다시 받아 기본 디자인 열기와 섬 차 다시 입히기 · 사진 출처 전송 · 옛 문서 안내 |

API: 응답에 `snapshot` 추가, 만들기 본문에 선택 `origin`, 새 `GET …/versions`. 동작 변경: 장착 중인 preset 삭제가 409 → 204(기본 디자인으로 전환). 마이그레이션 V56 (main 의 V54 도로 레이스 · V55 오피스텔 뒤).

### 검증

| 항목 | 결과 |
|---|---|
| backend `VehicleCustomizationApiTest` (+3, 19건) | 저장 기록: v1 OPEN/일반/open-common · 해시 = 정본 JSON SHA-256 · 같은 키 재시도 같은 preset · 차종을 바꾼 뒤 저장한 v2 는 SUV/희귀/suv-rare · 지난 기록 불변 · 버전 목록 · 남의 것 404 · 사진 출처: 기록됨 · 없는 후보/수동 디자인/남의 작업 400 · 장착 디자인 삭제: 기본 디자인 장착 · 스티커 없음 · 모든 차종 맞음 · 지운 디자인 기록 유지 |
| backend `삭제_가드와_버전` 수정 | 하나뿐인 장착 preset 은 `LAST_CUSTOMIZATION` (예전 `ACTIVE_CUSTOMIZATION`) |
| `tests/vehicleDesignPersistence.test.js` (4) · `vehicleProcedural.test.js` 수정 | 기록 표시 · 옛/깨진 문서 안전한 기본값(색 · 마감만 살림) · 사진 출처는 사진 디자인만 · 재시도 같은 키 · 같은 본문 · 지운 뒤 기본 디자인 열기 · 섬 차가 옛 문서를 기본값으로 입음 |
| backend 전체 `./gradlew test` (최신 main · V56) | 677 통과 (실패 · 오류 0) |
| `npm test` 전체 (최신 main) · build · 스모크 | 704 / 704 통과 · 성공 · 23/23 |

### 알려진 제한

- 이 기능 전에 만든 preset 은 다음 저장 때부터 기록이 생긴다(일괄 생성 없음).
- 기록 목록 화면(버전 되돌리기)은 없다 — API 만 있다(12단계 판매 · 13단계 출시 검증에서 필요하면).

## 12단계: 디자인 거래 · 멀티플레이 외형 동기화 (2026-10-22)

11단계 브랜치(저장 기록 snapshot) 위에서 시작했다. 차 소유권 거래(`VehicleMarketService`)와 GLB 캐시 · 색 리비전 · 섬 카드 `tpl.look` 은 이미 있었고, 디자인 사용권 거래와 원격 외형의 빈 곳을 채웠다.

### 사용자에게 보이는 변화

- **디자인 장터** (꾸미기 화면 아래 🛍️, 탭: 사기 · 산 디자인 · 팔기). 차는 그대로 두고 디자인만 사고판다.
  - 팔기: 지금 연 꾸미기의 **지금 버전(바꿀 수 없는 저장 기록)** 을 1~1,000,000벨에 올린다. 판 사람도 디자인을 그대로 가지고, 여러 사람에게 팔 수 있다. 판 뒤에 원본을 고쳐도 산 사람 디자인은 산 때 그대로.
  - 사기: 사기 전에 **맞는 차종**(스티커가 창 · 바퀴 · 범퍼에 가리지 않는 차종)과 저장 때 차종 · 등급이 보인다. 같은 디자인은 한 번만 살 수 있고(두 번 결제 없음), 내 디자인은 살 수 없다.
  - 산 디자인: 판매가 멈춰도 남는다(영구 사용권). "내 차에 입히기" → 내 차의 새 꾸미기로 만들고 차종이 맞으면 바로 장착 · 섬의 차도 바로 바뀜. 맞지 않으면 꾸미기로만 받는다.
  - 다시 팔기 금지: 산 디자인과 그 복사본, 산 디자인과 똑같은 디자인은 팔 수 없다. 직접 올린 스티커가 있는 디자인도 아직 팔 수 없다(그 파일은 판 사람 것).
  - 성능은 사고팔지 않는다: 디자인은 색 · 마감 · 스티커뿐이라 순위 레이스 성능에 영향이 없다.
- **다른 주민의 차 모습**: 늦게 온 예전 모습 메시지는 버리고(서버 순서 번호 `seq`), 다시 접속 · 늦게 들어옴 · 주소 재서명 때 스티커 그림을 다시 받지 않는다(내용 해시로 기억). 만료된 주소로 실패하면 기억하지 않고 다음 메시지의 새 주소로 다시 받는다. GLB 는 예전처럼 차 id 로 한 번만.

### 구현

| 파일 | 내용 |
|---|---|
| `V57__design_market.sql` | `design_listings` (저장 기록 하나 · 기록당 판매 중 하나), `design_licenses` ((기록, 구매자) 유일 · 대금 = 판매자 몫 + 수수료 · 자기 구매 금지), `vehicle_customizations.license_id`, 코인 사유 `DESIGN_LICENSE_BUY/SELL` |
| `backend/.../customization/DesignMarketService.java` · `DesignMarketController.java` | 목록 · 올리기(Idempotency-Key, 산 디자인 · 업로드 스티커 · 같은 해시 거절) · 멈추기(판 사람만) · 사기(구매자 · 판매자 UUID 순 잠금 → 멱등 → 판매 글 잠금 → 사용권 · 구매자 차감 · 판매자 입금 한 트랜잭션, 수수료 `app.market.fee-bps`) · 내 사용권 |
| `backend/.../customization/CustomizationService.java` · `Store` · `Dtos` | `applyLicense` (기록 JSON 을 내 차 id 로 바꿔 다시 검증 · 맞으면 장착 + 섬 재방송), 복제가 사용권 표시를 따라감 |
| `backend/.../global/error/ErrorCode.java` · `shared/vehicle-customization/contract.v1.json` | `DESIGN_NOT_SELLABLE` · `DESIGN_ALREADY_LISTED` · `DESIGN_NOT_FOR_SALE` · `DESIGN_ALREADY_LICENSED` (409) |
| `backend/.../island/Island.java` | 차 모습에 `seq` (보낼 때마다 커짐 · 시계 기준이라 서버 재시작에도 줄지 않음) |
| `frontend/src/game/remoteCars.js` | 더 작은 `seq` 버림 · `artImage` 해시 캐시(LRU 32, 실패는 기억 안 함) |
| `frontend/src/vehicle/designMarket.js` · `components/vehicleCustomization/DesignMarket.jsx` · 패널 | API · 같은 동작 같은 키(`keyRing`) · 맞는 차종 · 오류 문구, 계정 · 차가 바뀌면 key 로 새로 그림 |

API: `GET/POST /api/v1/design-listings`, `DELETE /api/v1/design-listings/{id}`, `POST /api/v1/design-listings/{id}/purchase`, `GET /api/v1/me/design-licenses`, `POST /api/v1/design-licenses/{id}/apply`. 섬 차 모습에 `seq` 추가(없는 예전 메시지도 그대로 받음). 마이그레이션 V57.

### 검증

| 항목 | 결과 |
|---|---|
| backend `DesignMarketApiTest` (3) | 팔기 → 맞는 차종 보임 → 사기(코인 1000→800, 판매자 +190, 수수료 10, 원장 2줄, 차 소유권 그대로) · 같은 키 재시도 같은 응답 · 다른 키 `DESIGN_ALREADY_LICENSED` · 두 번째 구매자 · 원본 수정 뒤에도 산 디자인 그대로 · 남이 멈추기 `NOT_OWNER` · 멈춘 뒤 새 구매 `DESIGN_NOT_FOR_SALE` · 사용권 남음 · 내 차에 입히기(내 차 id · 장착) · 다시 팔기와 복사본 팔기 `DESIGN_NOT_SELLABLE` · 남의 사용권 404 / 거절: 중복 올리기 · 자기 구매 · 코인 부족(아무것도 안 남음) · 가격 0 · 업로드 스티커 / **동시 구매 8건(다른 키) → 201 하나 · 사용권 하나 · 차감 한 번** |
| backend `FarmMigrationTest` | 코인 사유 enum = DB 제약 (V57 포함) |
| `tests/vehicleMarketSync.test.js` (5) | 같은 동작 같은 키(응답 없음 · 5xx 유지, 성공 · 4xx 새 키) · 맞는 차종 · 오류 문구 · 요청 본문(가격 · 대상 차만) · 스티커 그림 해시 캐시(재서명 주소 다시 안 받음 · 만료 주소 실패 뒤 새 주소로) · 원격 차 늦은 `seq` 버림 · 재접속 같은 모습 같은 차체 · 그림 두 장 한 번만 · `seq` 없는 예전 메시지 |
| `npm test` 전체 · build · 스모크 | 709 / 709 통과 · 성공 · 23/23 |
| backend 전체 `./gradlew test` | 680 통과 (실패 · 오류 0) |

### 알려진 제한

- 직접 올린 스티커(upload)가 있는 디자인은 팔 수 없다(파일 소유 · 검수 정책이 정해지면 열 수 있음). 사진 디자인은 기본 스티커만 써서 팔 수 있다.
- 판매 가격 바꾸기는 없다 — 멈추고 다시 올린다. 판매 알림 메일은 보내지 않는다.
- 산 디자인과 "똑같은" 디자인 다시 팔기는 해시로 막지만, 색을 조금 바꾼 디자인은 새 디자인으로 본다.

## 17단계: 레이스 랭킹과 고스트 (2026-10-22)

### 사용자에게 보이는 변화

- 카트 결과 화면(회원 · 저장 완료)과 도로 레이스 결과 카드에 랭킹이 붙는다: `전체 / 친구 / 나` 탭, 5줄씩 `이전 · 다음`, 내 줄은 노랗게, 동점은 같은 순위. 줄에는 순위 · 닉네임 · 기록 · 차량 이름만 보이고, 고스트가 있는 기록은 👻.
- 카트 랭킹은 트랙 × 모드(그랑프리 · 타임어택)마다, 도로 레이스 랭킹은 코스 × 규칙(`일반 등급` = 일반 등급 차만 · `모든 등급`)마다 따로다. 비싼 등급 차는 일반 랭킹에 오르지 않는다.
- 타임어택에서 새 최고 기록을 세우면 그 판이 고스트로 저장된다. 다음 타임어택부터 내 최고 기록(없으면 1위)의 반투명 하늘색 카트가 같이 달린다(부딪히지 않음). 시뮬레이션 버전이 바뀌었거나 다시 돌린 결과가 맞지 않는 고스트는 보이지 않는다.

### 구현

| 파일 | 내용 |
|---|---|
| `backend/.../racing/RaceBoardService` · `RaceBoardController` (신규) | `GET /api/v1/race-boards/kart` · `/road`: 플레이어당 최고 기록 1줄(시간 → 서버 시각 → raceId), `RANK()` 동점, scope all/friends(수락된 친구끼리)/me(전체 순위), 페이지(size ≤ 50), 도로 STANDARD = COMMON 등급만 |
| `backend/.../kart/KartGhostService` (신규) · `KartRaceController` | `PUT /api/v1/kart-races/{raceId}/ghost`(내 타임어택 완주 기록만 · `finishTick/hz` 와 기록 시간 차 = 벌점 2초 정수배 · 입력 범위·순서 · 같은 내용 replay / 다른 내용 409), `GET /api/v1/kart-ghosts?track&from=me|top` |
| `backend/.../roadrace/RoadRaceService` | 도로 레이스 기록의 성능 모델은 실제로 가진 모델(또는 기본 차)만 — 랭킹에 거짓 등급을 적지 못하게 |
| `V60__race_boards_and_ghosts.sql` | 보드 부분 인덱스 2개 · `kart_ghosts`(카트 기록 FK · checksum · finish tick · 입력 JSON) |
| `frontend/src/game/minigames/kartGhost.js` (신규) | `ghostBody`(trace → 서버 형식) · `quantize`(입력 소수 넷째 자리 — 녹화와 재생이 같은 값) · `GhostRunner`(따로 만든 혼자 경기를 tick 마다 같이 진행) · `verifyGhost`(버전 · 완주 tick · checksum) |
| `kart.js` · `engine.js` · `api/raceBoardApi.js` · `RaceBoard.jsx` · `ResultScreen.jsx` · `RoadRaceHud.jsx` | 타임어택은 늘 입력 trace 기록 · 고스트 불러와 미리 검증 후 반투명 카트로 동기 표시 · 새 최고 기록이면 고스트 업로드 · 랭킹 컴포넌트 |

### 검증

| 항목 | 결과 |
|---|---|
| `tests/kartGhost.test.js` (4) | 서버 형식(6칸 · 오름차순 · 버전·seed) · 벌점 식, 트랙 3개 모두 고스트 재생 = 같은 완주 tick · checksum, 다른 버전 · 입력 하나 조작 · 틀린 checksum → 안 보임, 고스트와 같이 달려도 플레이어 경기 checksum 동일 · 충돌 0 |
| `npm test` 전체 | 684 / 684 통과 · `npm run build` 성공 |
| backend `RaceBoardApiTest` (3) | 전체/친구/나 · 동점 같은 순위 · 기록 갱신 줄 1개 · 페이지 · 모드별 분리 · 400/401 · 고스트 저장·replay·409·벌점 맞춤·불일치 400·그랑프리 400·남의 기록 404·조회·보드 👻 · 도로 STANDARD/OPEN |
| backend `RoadRaceApiTest`(+가지지 않은 모델 400) · `KartRaceApiTest` · 전체 `./gradlew test` | 통과 (아래 V53 중복 파일 하나를 로컬에서만 빼고) |
| 브라우저 스모크 | 임시 Vite(5420) + `node scripts/kart-browser.mjs ghost --headless`: 테크니컬 타임어택 완주 → 고스트 본문(입력 7123개 · finishTick 8214), 같은 트랙 다시 → 미리 검증 통과 · 고스트 tick = 내 tick · 충돌 0, 버전 999 고스트 → 숨김 = 3/3. 회원 랭킹 화면은 로컬 백엔드를 띄울 수 없어 SpringBootTest 로 대신 |

**마이그레이션 번호:** 작업 중 origin/main 에 V53 이 둘(farm · officetel) 있어 통합 테스트를 한때 로컬에서만 officetel 을 빼고 돌렸다. main 이 officetel 을 V55 로 옮긴 뒤 merge 하고 이 단계 마이그레이션을 V60 으로(main 이 V56~V59 를 먼저 씀) 바꿔 통합 테스트(RaceBoardApiTest · RoadRaceApiTest · KartRaceApiTest · KartTrackRulesTest)를 다시 돌려 통과했다. 프런트는 704 / 704.

### 알려진 제한

- 랭킹 · 고스트는 회원 전용이다(손님은 이번 접속 최고 기록만).
- 고스트는 타임어택만(그랑프리는 AI 와 부딪힌 결과라 혼자 재생하면 달라짐).
- 서버는 고스트 물리를 다시 돌리지 않는다. 재생하는 쪽이 checksum 으로 거른다. 랭킹 기록 자체의 이상치 거절은 카트 트랙별 최소 랩(15단계) · 도로 레이스 구간 최소 시간(16단계) 그대로다.

## 18단계: 실시간 멀티플레이 레이스 (2026-10-22)

17단계(!220) 위에 쌓아 !220 → !221 순서로 머지했다.

### 사용자에게 보이는 변화

- 카트 `모드` 버튼에 `멀티 레이스` 가 생겼다(회원). 화면 아래 대기실에서 `랭킹전 방 만들기`(모두 같은 성능 · 보상) · `친선전 방 만들기`(내 차 성능 모델 배율 0.9~1.15 · 보상 없음) · 열린 방 목록에서 `참가`(이미 시작한 방은 `관전`).
- 방에서는 참가자 · 방장 👑 · 준비 상태 · 연결 상태가 보이고, 모두 `준비` 하면 방장이 `출발`. 3초 카운트다운 동안은 움직일 수 없다.
- 달리는 동안 다른 사람 카트가 부드럽게 따라 보이고(100ms 보간), HUD 순위는 서버가 정한다. 서버가 위치를 받아들이지 않으면 "위치가 서버와 어긋나 되돌렸어요" 와 함께 마지막 인정 자리로 돌아간다.
- 끝나면 서버 결과(순위 · 기록 · DNF)를 보여 준다. 랭킹전 완주 순위 보상(100 · 60 · 40 · 20벨)은 서버가 한 번만 준다. 잠깐 끊겨도 20초 안에 다시 붙으면 이어 달린다.

### 구현

| 파일 | 내용 |
|---|---|
| `backend/.../racing/multi/KartRoomMatch` (신규) | 방 정본 상태: 대기 → 카운트다운 → 경주 → 끝, 준비 · 방장 출발(2명 이상 · 모두 준비), 위치 검사(seq 역순 버림 · 받은 시각 × 최고 속도 · 벽 · 속도 값 → snap), gate · lap · 완주 시각 · 순위, 재접속 20초, 나가면 DNF, 방장 넘김, 150초 제한, 늦은 참가 = 관전 |
| `KartRoomTrack` (신규) · `shared/kart-track-samples.json` | 프런트 트랙 중심선 점으로 서버가 같은 투영 · gate 교차 판정 |
| `KartRoomService` · `KartRoomSocket` · `KartRoomController` (신규) · `V61__kart_room_results.sql` | REST 방 목록 · 만들기 · 참가 · 나가기, WebSocket `/ws/kart-race/{roomId}` 10Hz 상태, 친선전 배율(가진 모델만), 끝난 방 결과 저장 · 랭킹전 보상(방 · 사람 유일 → 한 번) |
| `frontend/.../kartMulti.js` · `kartRoomClient.js` · `kartMultiSession.js` (신규) | 보간 버퍼(역순 상태 버림 · 큰 점프는 바로 · 짧은 외삽), 15Hz 위치 보고(seq), REST+소켓 연결 · 재접속, 대기실 DOM · 출발 칸 · snap · 다른 카트 · 서버 결과 |
| `kart.js` · `kartTracks.js` · `kartRecord.js` · `engine.js` · `ResultScreen.jsx` | `MULTI` 모드, 서버가 경주를 시작하기 전엔 시뮬레이션 정지, 다른 트랙 방에 들어가면 그 트랙으로, 결과는 서버 순위(단일 기록 API 안 부름) |

### 검증

| 항목 | 결과 |
|---|---|
| `tests/kartMulti.test.js` (7) | 서버용 트랙 점 = 지금 기하, 랭킹전 같은 성능 · 친선전 배율, 보간(중간 · 역순 버림 · snap · 외삽 상한), 15Hz · seq, 소켓 클라이언트(snap · denied · 지난 소켓 무시 · 재접속 · 시간 지나면 중단 · 4009), 세션(경주 전 보고 없음 · 보고 · 보간 · snap · 트랙 전환 · 서버 결과), 멀티 결과는 단일 기록 API 안 부름 |
| `npm test` 전체 | 711 / 711 · `npm run build` 성공 |
| backend `KartRoomMatchTest`(5) · `KartRoomTransportTest`(1, 실제 Tomcat WebSocket 2개) · `KartRoomApiTest`(2, HTTP · PostgreSQL) | 통과 |
| backend 전체 `./gradlew test` | 통과 |
| 브라우저 스모크 | 임시 Vite(5420) + `node scripts/kart-browser.mjs multi --headless`: 서버 대신 페이지 안 가짜 방으로 대기실 버튼 → 방 만들기 → 준비 → 출발 → 카운트다운 중 움직임 0 · 보고 0 → 경주 중 보고 35개(seq 1~35) · 20m 이동 · 다른 카트 표시 · HUD "1위 / 2명" → snap 으로 되돌림 → 서버 결과(1위 40.00초 · 2위 DNF) = 통과. **실제 서버와 두 브라우저로 같이 달리기는 로컬 백엔드를 띄울 수 없어 미실행**(서버 쪽은 Transport · Api 테스트로 대신) |

### 알려진 제한

- 카트끼리 부딪히지 않는다(서로 다른 화면의 물리라 서버가 충돌을 정할 수 없음 — 비충돌 레이스).
- 서버는 물리를 다시 돌리지 않고 "갈 수 있는 거리 · 트랙 안 · 속도 값" 만 본다. 그 안에서의 조작(예: 부스터 없이 부스터 속도)은 막지 못한다.
- 방은 서버 한 대의 메모리에 있다(서버를 여러 대로 늘리면 방 공유가 필요).
- 대기실은 카트 화면 아래 버튼 줄이라 방 이름을 정하거나 인원을 바꾸는 화면은 없다(기본 4명).

## 19단계: 아이템전 · 대회 · 시즌 (2026-10-22)

### 사용자에게 보이는 변화

- 멀티 대기실에 `아이템전 방 만들기` 가 생겼다(모두 같은 성능 · 보상 없음 · 랭킹 제외). 트랙의 상자 자리를 지나면 🚀 부스터 · 🛡️ 방패 · 🎯 미사일 중 하나가 생기고 HUD 에 `🎯 미사일 (Q)` 처럼 보인다. Q 로 쓰면 서버가 효과를 정한다(미사일 = 바로 앞 순위 한 명이 1.2초 느려지고 빙글, 방패는 한 번 막음).
- 카트 결과 화면(회원)에 대회 · 시즌 줄이 붙는다: `🏁 오늘의 대회`(그날 트랙 타임어택) · `🏆 이번 주 대회` · 내 순위 · 남은 시간, 끝난 대회는 `보상 받기`(1위 300 · 2~3위 150 · 4~10위 80 · 참가 20벨, 한 번만), 켜진 시즌 이름 · 트랙 · 상위 N 배지.
- 시즌 상위 기록자는 배지(예: 🍁 가을 레이서)를 받고 랭킹 줄 닉네임 앞에 보인다. 성능은 바뀌지 않는다.
- 운영자는 시즌을 만들고 켜고 끌 수 있다(API · 화면 없음).

### 구현

| 파일 | 내용 |
|---|---|
| `KartRoomMatch` · `KartRoomService` | `ITEM` 방: 상자 4곳(20·45·70·90%) · 한 바퀴 한 번, seed 난수 `ITEM_ODDS` 1/3 씩(사람 정보 안 받음), `useItem` → 서버 이벤트(boost · shield · hit · blocked · miss · got), 남의 아이템은 `?`, 보상 0 |
| `racing/events/RaceCupService` (신규) | 날짜로 정하는 일일 · 주간 대회(서울 시간 · 트랙 순환), 타임어택 기록 순위, 끝난 뒤 14일 안 보상 한 번(players 잠금 + `race_cup_claims` 유일 · 동시 요청 수렴) |
| `racing/events/RaceSeasonService` · `RaceEventController` (신규) | 시즌 만들기 · 켜기(하나만) · 끝내기(최종 순위 보존 + 상위 N 배지), 현재 시즌 · 결과 · 내 배지, 운영자 확인(accounts.role) · CSRF 경로 추가 |
| `V64__race_events_and_seasons.sql` | `kart_room_results.kind` 에 ITEM, `race_cup_claims`, `race_seasons`(켜짐 하나 부분 유일), `race_season_results`, `player_race_badges` |
| `RaceBoardService` · `RaceBoardDtos` | 랭킹 줄에 최근 배지 이모지 |
| `frontend/.../kartItems.js` (신규) · `kartMultiSession.js` · `kartRoomClient.js` · `kart.js` | 이벤트를 내 카트에만 적용(부스터 · 맞음 감속·회전), 이벤트 id 로 한 번씩, Q 로 사용, HUD 아이템 칸, 대기실 버튼 |
| `RaceEvents.jsx` · `api/raceEventApi.js` · `RaceBoard.jsx` · `ResultScreen.jsx` · `engine.js` · `api/v1.js` | 대회 · 시즌 줄 · 보상 받기, 배지 표시, 운영자 시즌 경로 CSRF |

### 검증

| 항목 | 결과 |
|---|---|
| `tests/kartItems.test.js` (2) | 효과는 서버 이벤트로만(부스터 · 맞음 · 내가 쏜 건 나에게 영향 없음 · 방패), 클라이언트에 난수 없음, 이벤트 한 번씩 · 들어오기 전 이벤트 건너뜀, 아이템 없거나 기록전 방이면 사용 안 보냄 |
| `npm test` 전체 | 713 중 712 통과. 실패 1건은 기존 `roadPlan.test.js` 도로 계획 시간 측정(벽시계, 단독 실행 통과) · `npm run build` 성공 |
| backend `KartRoomItemTest`(4) · `KartRoomApiTest`(+아이템전 0코인 · 기록전 기록 그대로) · `RaceEventApiTest`(2) | 통과 |
| backend 전체 `./gradlew test` | 통과 |
| 브라우저 스모크 | 임시 Vite(5420) + `node scripts/kart-browser.mjs items --headless`(페이지 안 가짜 방): 대기실에 아이템전 버튼 → 아이템 받음 HUD "🎯 미사일 (Q)" → Q 사용 1회 전송 → 맞음 이벤트로 12.8 → 2.0 m/s · SPIN = 통과. 같은 방식 `multi` 통과. 회귀로 `tracks` 9/9 · `ghost` 3/3 다시 통과. 대회 · 시즌 화면은 로컬 백엔드를 띄울 수 없어 SpringBootTest 로 대신 |

### 알려진 제한

- 아이템전 상자는 보이는 3D 상자가 없다(HUD · 미니맵 없이 트랙 자리 규칙만). 다음 작업으로 상자 모형을 붙이면 된다.
- 대회 보상 수령은 결과 화면에서만 열린다(대회 전용 화면 없음).
- 시즌 운영 화면은 없고 API 로만 한다. 꾸미기 보상은 배지(랭킹 표시)뿐이고 카트 외형 꾸미기 아이템과는 연결하지 않았다(꾸미기 영역은 다른 작업 범위).

## 13단계: 차량 시스템 출시 검증 (2026-10-22)

전체 결과 · 수치 · 스크린샷 · 결함 표는 [`docs/qa/vehicle-release-report.md`](../qa/vehicle-release-report.md).

- 필수 여정 9개 PASS (QA 전용 실서버 · 일회용 DB · 두 계정 · 브라우저). 검증 10항목 PASS, 실제 GPU 절대 FPS 는 BLOCKED.
- 수정한 P0 · P1:
  - main Flyway V56 중복 (!226)
  - AI 차 생성 진행 확인이 계정 전환 뒤에도 계속됨
  - 산 디자인 적용 뒤 다른 주민에게 스티커가 안 보임
- 새 검증 도구: `frontend/scripts/smoke-vehicle-release.mjs` (두 계정 실서버 여정), `frontend/scripts/vehicle-release-browser.mjs` (브라우저 E2E · 성능 · 반복 로드 · fallback · 키보드).
- 전체: backend 709 통과 · frontend 713 중 712 (차량과 무관한 도로 계획 시간 예산 1건) · build · worker 299 · 브라우저 7/7 · 실서버 스모크 9 + 5 단계.

## 14단계: 카트 레이스 외형과 출시 검증 마감 (2026-10-22)

### 사용자에게 보이는 변화

- 카트 레이스에서 내 차의 꾸미기가 그대로 보인다: 차체색 · 보조색 · 마감 · 스티커 · 차종 부품 · 등급 휠. 예전에는 차체색만 칠했다.
  - 꾸민 절차형 차는 섬과 같은 몸체를 레이스용으로 새로 만들어 카트 크기에 맞춘다(섬 차 캐시는 그대로).
  - 꾸미기가 없는 기본 카트도 보조색을 범퍼 줄 · 뒤 날개에 칠한다.
  - 3초 안에 못 만들면 기본 카트로 시작하고, 늦게 만든 몸체는 버린다(경기 중 교체 없음).
- 외형은 모습만이다: 모든 카트가 `KART_PHYSICS` · 같은 collider 이고, 같은 seed · 입력이면 외형과 상관없이 120Hz checksum 이 같다. 일반 순위 경기는 모두 같은 물리.

### 구현

| 파일 | 내용 |
|---|---|
| `frontend/src/game/minigames/kartVehicle.js` | 절차형 경로(`raw.procedural` → `buildProceduralBody` → 카트 크기 + 등급 휠 `makeWheel(hubStyle)`), 실제 적용한 필드만 `applied`, 기본 카트 보조색, 늦은 몸체 · 경기 끝 몸체 `disposeCustomizedBody` |
| `frontend/src/vehicle/proceduralVehicle.js` | `buildProceduralBody` (캐시 없이 새 몸체 — `loadProceduralBody` 도 이것을 씀) |
| `frontend/src/game/engine.js` | `kartAppearance`: 보조색 · 마감 · 스티커(`data.decals` — 예전에는 없는 경로를 읽음) · 차종 부품 · 등급 휠 · 절차형 응답 |
| `frontend/src/game/minigames/kart.js` | `perf.marks.ready` — 순수 로딩과 countdown 을 따로 잼 |
| `frontend/scripts/kart-browser.mjs` | perf: 로딩 · countdown · 외형 준비 시간 따로, 연속 경기 프레임 측정 고침(2번째부터 0프레임) / 새 `looks` 모드(꾸민 외형 반복 진입 · 퇴장 메모리) |

### 검증 (로컬 · Chrome 헤드리스 · Intel Iris Xe D3D11 · QA 백엔드)

| 항목 | 결과 |
|---|---|
| `tests/kartAppearanceRelease.test.js` (5) | 3차종 · 등급에서 보조색 · 마감 · 스티커 · 부품 · 휠 적용 · 레이스 몸체를 버려도 섬 차 캐시 그대로 · 차종에 안 맞는 스티커는 적용했다고 하지 않음 · 3초 넘긴 몸체는 버림 · 기본 카트 보조색 · 외형과 상관없이 같은 checksum · 모든 카트 `KART_PHYSICS` |
| 카트 테스트 전체 (`kartTracks` · `kartPhysics` · `kartGhost` · `kartVehicle` · 위) | 51 / 51. 트랙마다 AI 그랑프리 20경기 모두 완주 · 같은 seed · 입력 같은 checksum · SIM_HZ 120Hz 기준 · 고스트 재생 checksum |
| 실서버 `kart-browser e2e` | 회원 완주 · countdown 2.94초 · 기록 저장 · 보상 229 / GLB 실패 → 기본 카트로 완주 / 같은 기록 다시 보내기 → 기록 1개 · 원장 1개 · 같은 응답 |
| FPS (`perf`, 3경기 중앙값) | 평균 108fps · 1% low 59.5fps · 순수 로딩 0.0011초 · countdown 3.018초 · 외형 준비 0.214초 |
| 메모리 (`memory`, 경기 20번) | heap 532.7 → 532.0MB · geometry 709 → 709 · texture 64 → 64 |
| 꾸민 외형 반복 (`looks`, 20번) | 7개 필드 모두 적용 · heap −0.01% · geometry 792 → 792 · texture 59 → 59 |
| `npm test` 전체 · build | 732 중 731 · 성공 (실패 1건은 도로 계획 시간 예산 — 13단계 보고서 P3-4) |

### 알려진 제한

- DNF 는 테스트로 확인했다: 프런트 `kartRace.test.js`(시간 초과 → 모두 DNF · DNF 보상 0), 백엔드 `KartRaceApiTest.DNF는_0코인_원장_없음` · `KartRaceRulesTest`(DNF 체크포인트 · 바퀴 수 · 순위/시간 거절). 브라우저로 그만두기를 따로 돌리지는 않았다.
- GLB 차는 지금처럼 차체색만 칠한다(GLB 에는 스티커 자리 템플릿이 없음).
