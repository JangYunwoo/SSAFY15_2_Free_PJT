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
| 수족관 물고기 모양 | `caughtFishMesh.buildCaughtFish` (낚을 때 보는 그림체 · 체형 16가지 · 어종별 생김새) · 가구 `userData.tick` | `aquariumFish.js` 가 길이 1 로 맞춰 어종마다 한 번 만들고 복사. 못 만들면 기본 물고기 |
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
  수족관을 치우거나 바꿔서 물고기가 다 못 들어가면 배치 저장을 막는다 ("물고기를 먼저 꺼내 주세요").
- 물고기 크기: 실제 길이로 칸을 차지하고, 수족관마다 넣을 수 있는 최대 길이가 있다 (아래 "물고기 크기").
- 물 검사: 클라이언트 지도에서 뽑은 물 지도 `shared/water-mask.json` 을 서버(`fishing/WaterMask.java`)가 읽어 "지금 자리가 바다/한강인지" 확인.

### 숫자
| 무엇 | 값 | 어디 |
|---|---|---|
| 한 사람이 가질 수 있는 보트 | 5척 | `DrawnVehicleService.MAX_BOATS` |
| 보트 몸통 | 차 모델 검사 없이 `open-common` 고정 | `DrawnVehicleService` |
| 선착장 "근처" | 8칸 (서는 곳 · 배 대는 곳 · 뭍 중 가장 가까운 곳 기준) | `BoatService.PIER_REACH` |
| 낚시 시작 가능 속도 | 0.3 이하 | 낚시 설정 `boatMooring.maxSpeed` (`FishingZones`) |
| 낚는 중 "움직였다" | 0.3 × 3 = 0.9 넘음 | `FishingBoatService.MOVED_FACTOR` |
| 수족관 칸 수 | 작은 3 · 중간 6 · 큰 10 칸 | `AquariumRules.CAPACITY` · `aquariumSwim.js` `AQUARIUMS` · `items.json` `aquarium` |
| 수족관 가격 · 크기 | 900냥 1×1 · 1800냥 2×1 · 3200냥 3×1 | `shared/items.json` |
| 큰 수족관 물 높이 | 0.95m (작은 · 중간 0.42 · 0.5m) | `aquariumSwim.js` `AQUARIUMS.inner` |
| 멀리 있는 수족관 | 9칸 넘으면 덜 자주 움직임 · 18칸 넘으면 물고기 숨김 | `aquariumSwim.js` `AQUARIUM_LOD` |

### 물고기 크기
| 물고기 길이 | 차지하는 칸 |
|---|---|
| 30cm 이하 | 1칸 |
| 80cm 이하 | 2칸 |
| 150cm 이하 | 4칸 |
| 150cm 넘음 | 6칸 |

| 수족관 | 칸 | 넣을 수 있는 최대 길이 |
|---|---|---|
| 작은 | 3 | 40cm |
| 중간 | 6 | 100cm |
| 큰 | 10 | 제한 없음 |

- 어느 수족관에 들어가는지는 서버 `AquariumRules.pack` 과 클라이언트 `aquariumSwim.packFish` 가 같은 순서로 정한다:
  큰 물고기부터 → 들어갈 수 있는 가장 작은 수족관 → 남는 칸이 적은 수족관 → 배치 순서. 다 못 넣으면 넣기(`AQUARIUM_FULL`) · 배치 저장(`AQUARIUM_NOT_EMPTY`)을 막는다.
- 놓인 어느 수족관에도 길이가 안 맞으면 `AQUARIUM_TOO_SMALL` ("120cm 물고기는 큰 수족관에 넣을 수 있어요").
- 화면 크기: 길이(m) = 0.5 × (cm/100)^0.7 — 긴 물고기일수록 크고, 작은 물고기도 보인다 (8cm → 9cm · 100cm → 50cm · 320cm → 113cm).
  모형마다 높이 · 폭을 재서 수조 높이 · 깊이를 넘지 않게 줄인다 (개복치처럼 키 큰 물고기). 큰 수족관은 큰 물고기가 줄지 않게 물 높이 0.95m.
- 체형별 움직임 (`aquariumSwim.fishHabit`): 게 · 새우 · 문어는 모래 위를 기어다님, 넙치 · 가자미 · 홍어(flat)는 모래 위에 누워 천천히, 나머지는 헤엄.
  헤엄치는 물고기는 큰 것부터 아래층으로 마리마다 다른 높이(층)를 써서 덜 겹치고, 깊이보다 긴 물고기는 앞뒤 유리에 닿지 않을 만큼만 돈다.
- 높은 등급(S+ · S · A)은 몸을 가리지 않는 옅은 빛.
- 수족관 창은 `몇 마리 · 쓴 칸 / 전체 칸`, 물고기마다 칸 수, 못 넣는 물고기는 "너무 커요" · "자리 없음" 으로 보인다.

### 보트 상태 흐름
```
(없음) --고르기--> 고름 --꺼내기(선착장 8칸 안)--> 대 둠(aboard=false)
대 둠 --타기(그 선착장 8칸 안)--> 탐(aboard=true) --내리기(아무 선착장 8칸 안)--> 대 둠(내린 선착장으로 옮김)
탐 --연결 끊김--> 대 둠 (마지막 선착장, 다시 들어오면 그 선착장 뭍에서 시작)
대 둠 --회수--> 고름
```
- 꺼낸 보트는 `player_active_boats` 기본 키(player_id)라 한 사람당 한 줄만 생긴다.
- 다른 보트를 고르려면 먼저 회수 (`BOAT_RECALL_FIRST`). 띄운 보트는 지울 수 없다 (`BOAT_IN_USE`).
- 클라이언트(`ownBoat.js`)는 꺼내기 → 타기를 한 번에 한다. 이미 다른 선착장에 대 둔 보트가 있으면 서버에 보내지 않고 그 선착장을 안내한다.

### 물고기 상태
`OWNED → AQUARIUM → OWNED`. 넣기/꺼내기는 `WHERE status = ...` 조건부 한 줄 UPDATE 라 두 번 눌러도 한 번만 바뀐다.
- `AQUARIUM` 물고기는 `aquarium_space_id` 가 꼭 있다 (DB 검사 `ck_sea_fish_aquarium`).
- 판매 · 거래는 `status='OWNED'` 만 보므로 수족관 물고기는 팔 수 없다.
- 도감 · 낚시 통계 · 100마리 선물 · 편지 · 낚시 속도 감시는 `AQUARIUM` 도 "잡은 물고기"로 센다 (넣는다고 기록이 줄지 않음).
- 넣기 · 꺼내기는 집 주인만. 기존 집 편집 권한 검사(`PropertyService.spaceAccess` → `findSpace`)를 그대로 쓴다. 방문자는 `GET` 만.

### 중복 요청 (두 번 누름 · 통신 재시도)
| 동작 | 막는 방법 | 두 번째 요청 결과 |
|---|---|---|
| 보트 꺼내기 | Idempotency-Key + 플레이어 줄 잠금 + 기본 키 | 같은 답, 또는 `already: true` 와 지금 보트 자리 |
| 타기 · 내리기 · 회수 | 이미 그 상태면 그대로 성공 | 성공 (중복으로 기록) |
| 물고기 넣기 · 꺼내기 | Idempotency-Key + 조건부 UPDATE | 같은 답 (복제 · 사라짐 없음) |

클라이언트는 `pendingKeys.js` 로 "끝나기 전 재시도는 같은 키, 끝나면 새 키" 를 쓴다.

### 오류 코드 (사용자에게는 코드 없이 안내 문장만)
| 코드 | 상태 | 언제 |
|---|---|---|
| `BOAT_LIMIT` | 409 | 보트 5척을 넘겨 저장 |
| `BOAT_NOT_FOUND` | 404 | 내 보트가 아님 · 없음 |
| `BOAT_NOT_SELECTED` | 409 | 고른 보트 없이 꺼내기 |
| `BOAT_PIER_UNKNOWN` | 400 · 409 | 없는 선착장 |
| `BOAT_NOT_AT_PIER` | 422 | 선착장에서 멀리서 꺼내기 · 내리기 |
| `BOAT_FAR` | 422 | 보트가 대 있는 선착장에서 멀리서 타기 |
| `BOAT_NO_POSITION` | 409 | 섬에 들어오지 않아 위치를 모름 |
| `BOAT_NOT_LAUNCHED` | 409 | 띄운 보트 없이 타기 · 내리기 |
| `BOAT_ABOARD` | 409 | 탄 채로 회수 |
| `BOAT_RECALL_FIRST` | 409 | 띄운 채로 다른 보트 고르기 |
| `BOAT_IN_USE` | 409 | 띄운 보트 지우기 |
| `DRAWN_VEHICLE_IS_BOAT` | 422 | 보트를 도로 차로 소환 |
| `FISH_BOAT_MOVING` | 409 | 배가 움직이는 중 낚시 시작 |
| `FISH_BOAT_NOT_ON_WATER` | 422 | 물 지도상 바다 · 한강이 아닌 곳 |
| `FISH_BOAT_MOVED` | 409 | 낚는 중 배가 움직임 → 그 판 무효 |
| `FISH_BOAT_LEFT` | 409 | 낚는 중 배에서 내림 → 그 판 무효 |
| `AQUARIUM_NONE` | 409 | 집에 수족관이 없음 |
| `AQUARIUM_FULL` | 409 | 칸이 모자라 다 못 넣음 |
| `AQUARIUM_TOO_SMALL` | 409 | 물고기가 놓인 수족관 길이 제한보다 큼 |
| `AQUARIUM_FISH_REQUIRED` | 400 | 물고기를 안 고름 |
| `FISH_NOT_IN_BAG` | 409 | 가방(`OWNED`)에 없는 물고기 넣기 |
| `FISH_NOT_IN_AQUARIUM` | 404 | 수족관에 없는 물고기 꺼내기 |
| `AQUARIUM_NOT_EMPTY` | 409 | 물고기가 다 못 들어가게 수족관을 치우거나 바꾸는 배치 저장 |

안내 문장은 서버 `ApiProblem` 메시지와 클라이언트 `boatAquariumApi.js` `BOAT_AQUARIUM_ERROR` 두 곳에 있다
(`frontend/tests/boatAquarium.test.js` 가 서버 코드마다 안내가 있는지 확인).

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

- 칸 글자: `s` 바다 · `h` 한강 · `r` 개울 · `b` 다리 · `.` 땅. 줄마다 "개수+글자" 로 줄여 적는다.
- 선착장: 수상택시 선착장(`pierDefs.js`) + 섬 선착장(강원 · 농장 · 노들). 각자 서는 곳 · 배 대는 곳 · 뭍 좌표.
- 낚시 가능: 바다(`s`) · 한강(`h`)만. 배 가장자리가 땅에 걸쳐도 둘레 3칸 이상이 물이면 그 물로 본다.

## 5. 관리자 관측

`GET /api/v1/admin/fishing/boat-aquarium` (관리자 낚시 탭 아래 "보트 · 수족관").

| 칸 | 뜻 |
|---|---|
| `boatsDrawn` · `boatOwners` | 지우지 않은 보트 수 · 보트 가진 사람 수 |
| `boatsLaunched` · `boatsAboard` | 지금 물에 띄운 보트 · 그중 타고 있는 보트 |
| `aquariumsPlaced` · `aquariumHomes` | 놓인 수족관 수 · 수족관 있는 집 수 |
| `fishInAquariums` | `AQUARIUM` 상태 물고기 수 |
| `events24h` | 최근 24시간 동작 · 결과(`FAILED`/`DUPLICATE`) · 코드별 횟수, 많은 순 50줄 |
| `recent` | 최근 30건 (시간 · 동작 · 결과 · 코드 · 닉네임) |

기록은 `boat_aquarium_events` 에 별도 트랜잭션(REQUIRES_NEW)으로 남겨, 본 요청이 실패해도 지워지지 않는다.

## 6. 시험

| 파일 | 확인하는 것 |
|---|---|
| `backend/.../boat/BoatServiceTest` (postgres) | 그리기→고르기→꺼내기→타기→내리기→회수 · 두 번 꺼내도 한 척 · 고른 보트 · 선착장 필요 · 회수 전 바꾸기 금지 · 끊기면 선착장에 안전히 · 보트는 차 기능에 안 낌 · 배낚시는 진짜 물 + 멈춤 |
| `backend/.../property/AquariumServiceTest` (postgres) | 넣기/꺼내기 정확히 한 번 · 수용량 · 큰 물고기는 칸을 더 쓰고 맞는 수족관 필요 · 나누기 규칙 · 수족관 물고기 판매 불가 · 주인만 · 자기 가방 물고기만 · 물고기 든 수족관 치우기 금지 |
| `backend/.../fishing/WaterMaskTest` | 선착장은 물 위 · 한강/바다는 낚시 가능, 땅/지도 밖은 불가 · 가까운 선착장 |
| `backend/.../fishing/FishingBoatServiceTest` | 기존 배낚시 (진짜 물 좌표로 옮김) |
| `frontend/tests/boatAquarium.test.js` | 칸 · 길이 제한 · 나누기 순서가 서버와 같음 · 큰 물고기가 크게 보임 · 물고기 수조 밖으로 안 나감 · 멀면 덜 움직임/숨김 · 기본 물고기 · 재시도 키 · 오류 코드 숨김 · 모든 코드에 안내 · 선착장 메뉴 · 관리자 표 |
| `frontend/tests/ownBoat.test.js` | 꺼내기→타기 · 빨리 두 번 눌러도 한 번 · 재시도는 같은 키 · 다른 선착장 안내 · 내리기 실패 시 배에 그대로 · 계정 바뀌면 초기화 · 물 지도가 지금 지도와 같음 |

postgres 시험은 `./gradlew postgresTest --tests ...` 로 돈다 (`test` 는 postgres 태그를 뺌).

## 7. 남은 것 (이번에 안 한 것)

- 다른 주민 화면에서는 남의 보트가 수상택시 모양으로 보인다 (내 화면에서만 그린 모양). 섬 소켓에 "탄 보트 id" 를 실어야 함.
- 새 화면 문구(수족관 창 · 선착장 메뉴 · 차고 보트 탭)는 한국어만 있다. 영어 i18n 키는 후속.
- 서버는 보트가 땅 위로 갔는지 이동마다 보지는 않는다 (클라이언트 sailStep 이 막고, 서버는 낚시 · 꺼내기 · 내리기 때 물 지도로 확인).
