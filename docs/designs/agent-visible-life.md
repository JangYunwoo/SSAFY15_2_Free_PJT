# 에이전트 실제 생활 · 장소 분산 · 운영 증명 (터미널 3, 2026-11-07)

에이전트가 DB에 활동을 남기는 것만이 아니라, 섬 서버가 실제로 그 장소 안에 있다고 보는 상태에서 콘텐츠를 하도록 만든다.
이 문서는 장소 레지스트리, 자리 예약, 콘텐츠 증거 계약, 관리자 읽기 DTO, 검증 결과와 남은 한계를 정리한다.

## 1. 고친 운영 결함

| 결함 | 원인 | 수정 |
|---|---|---|
| 최신 위치가 모두 `world` | 상태 보고는 20초 안에 다시 오면 저장하지 않았다. 카지노·가게·미니게임 체류는 짧아 1분 보고 사이에 끝났다 | 서버는 **장소가 바뀐 보고는 20초 안이어도 저장**한다 (`AgentEvaluation.placeChanged`). 실행기는 장소가 바뀌는 틱에 바로 보고한다 (`runner.placeBeat`) |
| 카지노 시도가 모두 `CONTENT_LOCKED` | 칩 환전 실패가 422가 아니면 모두 `CONTENT_LOCKED`로 적었다. 실제 거절은 서버가 아직 카지노 안으로 보지 않은 `NOT_AT_CASINO`(403)였다. 입장 직후 같은 틱에서 바로 API를 부를 수 있었다 | 입장하면 `life.syncPlace()`로 위치를 즉시 보내고 약 3틱을 기다린다. `NOT_AT_CASINO`이면 한 번만 다시 보낸 뒤 재시도한다. 실패 코드는 `STALE_WORLD_STATE`(30분 쉼), `CONTENT_LOCKED`(운영 스위치 503, 6시간 쉼), `INSUFFICIENT_COIN`, `NETWORK`로 나눈다 (`casinoFailure`) |
| 슬롯 자리가 실행기 안에서만 무작위로 정해짐 | 다른 실행기·사람과 같은 슬롯 좌표에 겹쳤다 | 서버 자리 예약 `casino_slot`·`casino_idle`을 쓴다. 자리가 없으면 로비에서 구경만 하고 `NO_SEAT`로 끝낸다 |
| 사람이 들어와도 에이전트가 자리를 지킴 | 자리 예약은 실행기가 보낸 `avoid`만 봤다 | 서버가 섬 서버의 실제 사람 위치를 직접 확인한다. `renew`가 `yield`를 돌려주면 에이전트가 자리를 비운다 |
| 끊긴 실행기의 자리가 lease 만료까지 묶임 | 재시작할 때 예약을 정리하지 않았다 | 로그인할 때 `DELETE /api/v1/agent/spots`로 남은 자리를 모두 반납한다 |
| 에이전트가 사람이 만든 차를 살 수 없음 | `AgentMarketGuard`가 장터 POST를 전부 막았다 | 사람이 올린 차량 매물의 **구매만** 정책 안에서 허용한다 (§5) |
| 도감 단계가 35종에서 끝나고 담당자 메모가 화면에 노출 | 고정된 1·5·15·25·35종 기준을 쓰고 `note`를 화면 DTO에 실었다 | 전체 종 수 기준 5·15·30·50·75·100% 단계를 둔다(보상 버전 `dex2`). 예전 단계는 legacy로 보존하고 `note`는 화면 DTO에서 뺐다 |

## 2. 장소 레지스트리 (`AgentPlaces`)

```text
Place  placeId(섬 서버 pl 값) · type · displayName · capacity · recommended · humanReserve · minVisible · activities[]
```

- 등록된 장소: `shop:casino`, `shop:furniture`, `shop:boutique`, `shop:noryangjin`, `shop:farmshop`, `shop:farmtower:1~3`, `mini:<게임>` 9곳, `world`
- 등록되지 않은 실내는 종류만 붙인다: `space:*`는 집, `mini:*`는 미니게임, `shop:*`는 가게
- 사람 수와 에이전트 수는 실행기가 보고한 값이 아니라 **섬 서버에 연결된 회원 위치**(`Island.placeSamples`)로 센다

```text
desiredAgents = clamp(round(recommended × timeFactor(시각, 종류) × crowd), minVisible(새벽 0), capacity − max(사람, 사람 몫))
crowd = 사람 ≥ 권장 인원 → 0.3 · 사람 있음 → 0.7 · 비어 있음 → 1
status = FULL(사람+에이전트 ≥ 수용) · OVER · UNDER · OK
```

- 계산은 5초 동안 캐시하고, 실행기는 프로세스 공용 목록을 30초 동안 캐시한다. 50명이 매 틱마다 전체를 조회하지 않는다
- 실행기(`agents/places.mjs`)
  - `admits(placeId)`: FULL이거나 사람 몫까지 찬 곳에는 들어가지 않는다
  - `weight(placeId)`: 에이전트가 모자란 곳은 최대 2.5배, 넘친 곳은 0.25배, 사람이 있는데 넘친 곳은 0.1배로 고른다
  - `shouldYield(placeId)`: 사람이 들어와 사람 몫을 침범하면 에이전트가 먼저 나간다
  - `bump`: 같은 실행기 안에서는 다음 새로고침 전에도 숫자를 바로 고쳐 한곳에 몰리지 않게 한다
- 쓰는 곳: 카지노 후보와 입장, 가구점 고르기와 둘러보기, 미니게임 종목 고르기
- 목록을 받지 못하면 배율 1로 두고 콘텐츠의 원래 규칙대로 진행한다. 장소 판단 때문에 생활이 멈추지 않는다

## 3. 입장 상태 기계

```text
APPROACH_ENTRANCE(문까지 이동) → REQUEST_ENTRY(admits) → LOAD_INTERIOR(pl 변경 + syncPlace)
→ RESERVE_SLOT(서버 lease) → PERFORM_ACTIVITY(공식 API) → RELEASE_SLOT → EXIT_INTERIOR(pl=world)
```

- 문 앞까지 가지 못하면 `TRAVEL_FAILED`, 서버가 실내로 보지 않으면 `STALE_WORLD_STATE`, 자리가 없으면 `NO_SEAT`/`SHOP_FULL`로 끝난다. 이런 경우 완료로 세지 않는다
- `finally`에서 자리 반납, 장소 수 되돌리기, 바깥 좌표 복귀를 한다. 예외가 나거나 중단돼도 실행된다

## 4. 자리 예약 (기존 `activity_spots` · `world_spot_reservations` 재사용)

- 새 시드(`V20261107113913__agent_indoor_activity_spots.sql`)
  - 카지노 슬롯 3자리 (`casinoInterior.js` `CASINO_MACHINES` 좌표)
  - 카지노 로비 4자리
  - 가구점 계산대 1자리, 진열대 6자리
- 같은 자리는 PK로 한 명만 예약된다. 실행기 두 개가 동시에 요청해도 마찬가지다 (API 테스트: 5명이 동시에 요청하면 3명만 받음)
- 사람 먼저
  - 예약할 때 그 장소에 있는 사람의 위치를 서버가 피한다
  - 연장할 때 사람이 자리에 들어와 있으면 예약을 지우고 `{renewed:false, yield:true}`를 돌려준다
- 자리 회수: lease가 만료되면 다른 에이전트가 받는다. 재시작하거나 다시 로그인하면 남은 자리를 모두 반납한다
- 자리 장소를 섬 장소로 바꾸는 규칙(`islandPlace`): `shop:`·`mini:`·`space:`는 그대로 쓰고, `water` 같은 바깥 자리는 `world`로 본다

## 5. 콘텐츠 증거 계약

각 실행은 터미널 1 평가기(`agent_action_runs`)의 `SELECTED → STARTED → RUNNING → DONE|FAILED|CANCELLED`를 그대로 쓴다. 이 터미널은 행동 계약을 새로 만들지 않는다.

| 증거 | 출처 |
|---|---|
| 선택 | `agent_action_runs.status=SELECTED` (목표, 이유 요약) |
| 월드 | `agent_events type=visibility.shown` (`how=casino/shop/home/look/minigame …`, 같은 correlationId) + `agent_heartbeats.place` |
| 서버 | 공식 API 원장: `coin_transactions`(`CASINO_CHIP_BUY/SELL` 등), `vehicle_trades`, `fish_collection_rewards`, 농장 원장 |
| 결과 | 돈, 아이템, 도감, 칭호, 내 차 선택(`player_vehicle_selections`) |

- 실행기 결과에는 터미널 1 계약(`docs/agents/core-contract.md`)의 `serverProof`·`worldProof`를 채운다. 둘 다 있어야 확인된 성공이다
  - 카지노: `{spins, chipsBought, chipsSold, net}` + `{place:'shop:casino', seat}`
  - 쇼핑: `{itemId, price}` + `{place, at:'counter'}`
  - 제작 차: `{tradeId, listingId, price}` + `{activeVehicle, vehicleAssetId}`
- 실패 코드는 터미널 1의 실패 표(`failure-v1`)에 있는 코드를 쓴다. 새 열거형은 만들지 않는다
  - 서버가 실내로 보지 않음: `STALE_WORLD_STATE`
  - 자리 없음: `NO_SEAT`
  - 정책 거절: `FORBIDDEN`
  - 먼저 팔림: `CONFLICT`

- 선택 기록만 있으면 성공이 아니다. 10분 넘게 `SELECTED`로 남은 실행은 `selectedNotStarted` 경고가 된다
- 서버 결과만 있고 화면 증거가 없으면 `doneButInvisible` 경고가 된다

### 제작 자동차 거래 (`agents/carmarket.mjs` + `AgentMarketGuard`)

- 차 목표(`carGoal.final`)가 있는 성향만 6시간에 한 번 매물을 본다. 탈 차가 이미 있으면 거의 보지 않는다
- 서버 정책 (`AgentMarketGuard.decide`)
  - 에이전트가 올린 매물은 사지 않는다
  - 등록 뒤 30분은 사람만 살 수 있다
  - 가격 상한은 `app.agents.vehicle-market.max-price`(기본 20000)이다
  - 지갑의 절반이 넘는 차는 사지 않는다
  - 하루에 한 대만 산다
  - 한 판매자에게서는 7일에 에이전트 3대까지만 산다
- 결제, 소유권 이전, 동시 구매(한 명만 성공)는 기존 `VehicleMarketService` 원장이 처리한다. 409를 받으면 다음 매물로 넘어가고, 403·422를 받으면 하루 쉰다
- 같은 매물을 다시 사려 하면 같은 `Idempotency-Key`를 쓴다 (`purchaseKey`)
- 사면 `PUT /me/worlds/{seoul-island}/active-vehicle`로 내 차를 지정하고 `t:'vehicle'`로 섬에 띄운다. 이후 이동할 때 실제로 탄다 (`vehicle.used` 증거)

### 낚시 도감 200종 칭호

- 단계: 전체의 5·15·30·50·75·100%. 200종이면 10·30·60·100·150·200종이다
- 전체 종 수는 `seoulisland.fishing.dex-total-species`로 정한다 (0이면 지금 공개된 어종 수)
- 보상 코드 `dex2:p<비율>`은 `(player_id, reward_code)` 유일 키라서 재접속·동시 어획·재정산에도 한 번만 지급된다
- 예전 `dex:N` 칭호는 회수하지 않는다. 받은 사람에게만 도감에 `이전 칭호`로 보인다
- 처음 낚은 어종이면 결과 안내 맨 위에 `새로운 물고기예요! 도감에 등록됐어요.`가 보인다. 결과는 `등급·어종·크기`, `누적·판매가·도감`, `조작 안내`를 각각 다른 요소로 나누고 CSS `gap`으로 띄운다

## 6. 관리자 읽기 DTO (터미널 2 화면용, 화면 수정 없음)

`GET /api/v1/admin/agents/places?hours=24`

```json
{
  "places": [{"placeId","type","displayName","capacity","humanReserve","humans","agents","desiredAgents","need","status","slots","freeSlots","activities"}],
  "content": [{"activity","selected","started","done","failed","cancelled","selectedNotStarted","doneButInvisible","lastShownAt"}],
  "casino": {"players","bought","sold","net"},
  "ownership": {"agents","homeOwners","homeVisits","vehicleOwners","vehicleRides","outfitChanges","carMarketPurchases"},
  "placeHistory": [{"placeId","beats","agents","lastAt"}],
  "warnings": [{"code","title","action"}]
}
```

경고 코드:

| 코드 | 뜻 |
|---|---|
| `CROWDED_WITH_HUMANS` | 사람이 있는 장소에 에이전트가 너무 많다 |
| `ALL_WORLD` | 상태 보고 50개 이상이 모두 `world`다 |
| `SELECTED_NOT_STARTED` | 선택했지만 시작하지 않은 실행이 있다 |
| `CASINO_LOCKED` | 카지노 잠금 실패가 3번 이상이다 |

실행기용 목록은 `GET /api/v1/agent/places`다 (에이전트 계정만).

## 7. 검증 결과

- 백엔드
  - `AgentPlacesTest` (순수 규칙: 사람 먼저, 시간대, 상태, 종류, 장소 바뀜, 자리→섬 장소, 차 구매 정책 7개 경계)
  - `AgentPlacesApiTest` (장소 목록 권한, 5명 동시 예약 → 3명, 재전송은 같은 자리, 모두 반납, lease 만료 회수, 관리자 DTO 경고, 장소 바뀐 상태 보고)
  - `FishCollectionServiceTest`·`FishingAdminServiceTest` (새 단계, legacy 보존, 한 번만 지급, `note` 없음)
- 실행기 `agents/test/places.test.mjs`
  - 장소 목록: 사람 몫, 쏠림 배율, 캐시, 장애 때 지난 목록 유지
  - 자리 예약: 한 명만, 사람에게 양보, 재시작 반납
  - 카지노: 정상 손익, `STALE_WORLD_STATE`는 한 번만 재시도, `CONTENT_LOCKED`는 6시간 쉼, `NO_SEAT`, 베팅 중 양보
  - 제작 차: 거르기, 같은 키, 409 다음 매물, 정책 거절 시 하루 쉼
  - 10→30→50명 시뮬레이션
- `agents/test/shopping.test.mjs`: 계산대 자리 예약, 구경만, 모든 자리 반납
- 프런트 `fishDex.test.js`: 결과를 칸으로 나눔, 새 어종 문구, CSS gap, `note`를 그리지 않음

### 10 → 30 → 50명 모의 운영 (`node agents/tools/simulate-places.mjs`, 24시간 모의, 2분 단위, 저녁 사람 최대 8명)

| 에이전트 | 수용 초과 | 사람 몫 침범 | 같은 자리 두 명 | 전원 대기 | 실내 비율 | 한 종류 최대 비율 | 판단 p95 |
|---|---|---|---|---|---|---|---|
| 10 | 0 | 0 | 0 | 0 | 0.65 | 0.51 (미니게임 8곳 합계) | 0.004ms |
| 30 | 0 | 0 | 0 | 0 | 0.54 | 0.50 | 0.002ms |
| 50 | 0 | 0 | 0 | 0 | 0.43 | 0.47 | 0.001ms |

- 첫 실행에서는 50명일 때 사람이 몰려 들어오며 수용 초과가 19스텝 생겼다
- 사람이 들어오면 초과한 에이전트가 먼저 나가는 규칙(`shouldYield`)을 넣은 뒤 0이 됐다 (양보 3회)

이 표는 실행기 코드와 서버 식을 같은 규칙으로 흉내 낸 **규칙 검증**이다. 실제 섬 서버, 브라우저 화면, DB 원장을 대조한 운영 결과가 아니다.

## 8. 남은 한계

- **옷가게 실제 입장 불가**
  - 성수 옷가게 문은 에이전트 걷기 지도의 가장 가까운 칸에서 41m 떨어져 있다 (`walkgrid.json`에 `boutique` 자리 없음)
  - `node agents/tools/bake-walkgrid.mjs`로 지도를 다시 구우면 노량진 시장과 카페 자리가 빠진다. 그래서 이번에는 다시 굽지 않았다
  - 옷 구매는 기존 큰 결정 루프의 원격 구매(운영 폴백)를 그대로 쓴다. 산 뒤 착용, 코디 저장, 다른 화면 외형 반영(`visibility.shown how=look`)은 그대로 동작한다
- **농사·미니게임·메인스토리·NPC 동행**: 기존 실행기(`farm.mjs`, `minigame.mjs` `mini:` 장소, `story-orchestrator.mjs`)를 그대로 쓴다. 이번에 바꾼 것은 미니게임 종목 분산뿐이다. 레이싱·배틀의 실제 입력 플레이는 추가하지 않았다
- **50명 24시간 실운영, 실제 화면과 원장 대조, 3분 대표 시연 영상**: 로컬에 Docker·DB가 없어 실행하지 못했다. 배포 뒤 `GET /api/v1/admin/agents/places?hours=24`의 `placeHistory`·`content`·`warnings`와 화면 관찰로 확인해야 한다
- **운영 기준선 SQL**: 운영 DB 접근 권한이 없어 이 문서에 수치를 넣지 못했다. 배포 전후로 같은 DTO를 저장해 비교한다 (`agent_eval_snapshots`와 같은 방식)
