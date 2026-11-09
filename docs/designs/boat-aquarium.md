# 내가 그린 보트 · 보트 낚시 · 집 수족관

낚시를 "내가 그린 보트"와 "집 수족관"으로 잇는다.
흐름: 보트 그리기 → 저장 → 선착장에서 꺼내기 → 탑승 → 바다 → 멈추고 낚시 → 집 → 수족관에 넣기.

## 1. 재사용하는 것 (새로 만들지 않음)

| 필요한 것 | 기존 것 | 어떻게 쓰나 |
|---|---|---|
| 보트 그리기 화면 | `DrawCanvas.jsx` (지우기 · 되돌리기 · 다시하기) · `GaragePanel.jsx` · `DrawnVehicleBuild.jsx` (생성 → 꾸미기 → 미리보기) · `DrawnRideActions.jsx` (이름 · 저장 · 재시도 키) | 차고에 "자동차 / 보트" 고르기만 더함. 보트는 `vehicleType: 'BOAT'` 로 저장 |
| 그림 → 3D | `vehicle/drawing3d/*` (`generateVehicle` · `meshDoc` · `loadSavedModel`) | 그대로. 차와 같은 3D 몸통을 배 선체 위에 얹음 |
| 저장 · 목록 · 고치기 · 지우기 | `drawn_vehicles` 표 · `DrawnVehicleService` (Idempotency-Key · revision · 소유 404 · 200냥) | `vehicle_type` 열 (`CAR` / `BOAT`) 하나만 더함 |
| 원본 그림 올리기 | `generationApi.uploadImage` → `uploaded_files` | 그대로 |
| 물 위 이동 | `watertaxi.js` `WaterTaxi` (탑승 · 하선 · WASD 항해) · `boatSail.js` `sailStep` (물 칸만 · 다리 기둥 충돌) · `gangwonNav.boatWater` (지도 밖 · 땅 막음) | 내 보트 = 수상택시와 같은 항해 코드 + 내 그림 몸통 |
| 선착장 | `watertaxi.js` `PIERS` · `world.piers` | 그대로. 서버에도 같은 좌표를 둠 |
| 보트 위 낚시 | `FishingBoatService.boatSpot` (place `boat` · 속도 0.3 이하) · `checkStillAboard` (내리면 무효) · `boatFishing.js` | 그대로 + 서버 물 지도 검사 + 낚는 중 움직이면 무효 |
| 물고기 | `sea_fish_catches` (상태 `OWNED` · `SOLD` · `BUSINESS` …) · 가방 · 도감 · 판매 (모두 `status='OWNED'` 만 팖) | 상태 `AQUARIUM` 을 더함. 판매는 손대지 않아도 막힘 |
| 수족관 가구 | `shared/items.json` 가구 · `placed_assets` · `PUT /spaces/{id}/placements` (주인만 · layoutVersion) · 방문자 읽기 전용 | 가구 3종 (작은 · 중간 · 큰 수족관) 추가 |
| 수족관 물고기 모양 | `caughtFishMesh.buildCaughtFish(fish, {lite})` · `animateCaughtFish` · 가구 `userData.tick` | 수조 안에서만 헤엄 |
| 중복 요청 | `BusinessOperations.execute` (같은 키 = 같은 응답) + 조건부 UPDATE | 보트 꺼내기 · 물고기 넣기/꺼내기 |
| 관리자 | 관리자 `FishingAdmin` 화면 · `/api/v1/admin/fishing` | "보트 · 수족관" 칸 추가 |

## 2. 새로 만드는 것

### DB (마이그레이션 1개)
- `drawn_vehicles.vehicle_type` `CAR`(기본) / `BOAT`.
- `player_boat_selections` — 고른 보트 (플레이어당 1).
- `player_active_boats` — 꺼낸 보트 (플레이어당 1, 기본 키가 막음). 선착장 · 탑승 중 여부.
- `sea_fish_catches.status` 에 `AQUARIUM` + `aquarium_space_id` · `aquarium_at`.
- `boat_aquarium_events` — 실패 · 중복 요청 기록 (관리자 화면).

### 서버 규칙
- 보트는 차 등급 한도 · 거래소 · 레이싱 · 차 소환에 끼지 않는다. 보트는 5대까지.
- 꺼내기: 고른 보트가 있어야 · 선착장 근처여야 · 이미 꺼냈으면 새로 만들지 않고 그 보트 자리를 알려 줌.
- 회수: 내린 뒤에만. 회수해야 다른 보트를 고를 수 있음.
- 하선: 선착장 근처에서만. 연결이 끊기면 보트는 선착장으로 돌아가고 탑승이 풀림.
- 수족관 물고기는 집 단위로 센다 (가구 id 는 배치를 저장할 때마다 바뀌므로). 수용량 = 그 집에 놓인 수족관 크기 합.
  수족관을 치워서 수용량이 모자라면 배치 저장을 막는다 ("물고기를 먼저 꺼내 주세요").
- 물 검사: 클라이언트 지도에서 뽑은 물 지도 `shared/fishing-water-mask.json` 을 서버가 읽어 "지금 자리가 바다/한강인지" 확인.

### 물고기 상태
`OWNED → AQUARIUM → OWNED`. 넣기/꺼내기는 `WHERE status = ...` 조건부 한 줄 UPDATE 라 두 번 눌러도 한 번만 바뀐다.

## 3. API 요약

| 동작 | API |
|---|---|
| 보트 저장 · 고치기 · 지우기 | `POST/PUT/DELETE /api/v1/me/drawn-vehicles` (`vehicleType: "BOAT"`) |
| 내 보트 · 고른 보트 · 꺼낸 보트 · 선착장 | `GET /api/v1/me/boats` |
| 탈 보트 고르기 | `PUT /api/v1/me/boats/{id}/selected` |
| 꺼내기 (Idempotency-Key) | `POST /api/v1/me/boats/launch {pierId}` |
| 타기 · 내리기 · 회수 | `POST /api/v1/me/boats/board` · `/disembark` · `/recall` |
| 수족관 보기 | `GET /api/v1/spaces/{spaceId}/aquarium` |
| 넣기 · 꺼내기 (Idempotency-Key) | `POST /api/v1/spaces/{spaceId}/aquarium/fish {catchId}` · `.../fish/{catchId}/take` |
| 관리자 관측 | `GET /api/v1/admin/fishing/boat-aquarium` (관리자 낚시 탭 아래) |

## 4. 물 지도

`shared/water-mask.json` 은 `frontend/scripts/bake-water-mask.mjs` 로 굽는다. 지도를 바꾸면 다시 굽는다
(`frontend/tests/ownBoat.test.js` 가 다르면 실패시킨다).

## 5. 남은 것 (이번에 안 한 것)

- 다른 주민 화면에서는 남의 보트가 수상택시 모양으로 보인다 (내 화면에서만 그린 모양). 섬 소켓에 "탄 보트 id" 를 실어야 함.
- 새 화면 문구(수족관 창 · 선착장 메뉴 · 차고 보트 탭)는 한국어만 있다. 영어 i18n 키는 후속.
- 서버는 보트가 땅 위로 갔는지 이동마다 보지는 않는다 (클라이언트 sailStep 이 막고, 서버는 낚시 · 꺼내기 · 내리기 때 물 지도로 확인).
