# 서울섬 오픈월드 도로 레이스 API (16단계)

코드: `com.ssafy.seoulisland.roadrace` (`RoadRaceController`, `RoadRaceService`, `RoadRaceRules`, `RoadRaceCourses`, `RoadRaceDtos`, `RoadRaceExceptionHandler`).
코스 정의: `shared/road-race-courses.json` (프런트 `roadRaceCourse.js` 와 같은 파일). 마이그레이션: `V54__road_races.sql` · `V20261023023817__road_race_tickets_reward_cap.sql`(출발 티켓 · 하루 보상 한도).

## 코스

| id | 이름 | 우세 차종 | 특징 | 체크포인트 | 제한 | 기본 보상 |
|---|---|---|---|---|---|---|
| `cityhall` | 시청 간선 코스 | SPORTS | 간선 직선 · 터보 | 8 | 60초 | 60 |
| `gangnam` | 강남 도심 코스 | SEDAN | 차도·비포장 섞임 · **터보 금지** | 6 | 60초 | 60 |
| `hongdae` | 홍대 골목 코스 | KEI | 좁은 길 · 급커브 | 6 | 45초 | 50 |
| `riverside` | 한강 강변 코스 | SUV | 강변 풀밭·모래 90% | 8 | 70초 | 70 |
| `grandtour` | 서울 일주 코스 | KEI | 운전면허시험장 출발·도착 한 바퀴 · 서쪽 끝 다리로 남하 · 다른 한강 다리로 북상 · 큰길 위주 | 16 | 170초 | 140 |

경로는 지도에 이미 있는 칸을 길찾기로 이은 것이다(새 도로 없음 · 다리는 `bridges: true` 인 서울 일주 코스만). 서버는 지도 계산을 하지 않고 JSON 의
`segments`(체크포인트 사이 길이, 프런트 테스트가 지도와 일치를 검사)만 쓴다.

## `POST /api/v1/road-races/start` (회원 · 출발 티켓)

`{ "raceId":"uuid", "courseId":"hongdae" }` → 200 `{ raceId, startedAt }`. 프런트는 3초 카운트다운을 시작할 때 부른다.
같은 raceId 재호출은 처음 시각 그대로 · 남의 raceId 나 다른 코스면 409. 새로 출발하면 그 플레이어의 안 쓴 티켓은 지운다.

## `POST /api/v1/road-races` (회원 · `Idempotency-Key` 필수)

```json
{ "raceId":"uuid", "courseId":"hongdae", "vehicleModelCode":"kei-common", "finished":true,
  "finishTime":18.99, "splits":[3.1,6.0,9.2,12.4,15.7,18.99], "returns":0, "offCourseTime":0.5 }
```

- `splits[i]` = i번째 체크포인트 통과 시각(초, 복귀 벌점 포함 누적). 완주면 코스 체크포인트 수와 같고 `finishTime` = 마지막 값.
- 검증(400 `INVALID_RACE_RESULT`): 모르는 필드·코스, 체크포인트 수, 시각이 늘어나는 순서, **구간마다 `구간 길이 / maxWorldSpeed(45)` 보다 짧으면 거절(순간이동)**,
  제한 시간 초과, `returns × 3초 > finishTime`, 미완주인데 기록 시간.
- 보상: 완주 = 기본 + min(기본/2, ceil(max(0, 제한×0.75 − 기록))). 미완주 0. 서버만 계산.
- 멱등: 카트와 같다. 같은 플레이어 + 같은 키 또는 같은 raceId + 같은 본문 → 저장된 응답 `replay=true`, 다른 본문 → 409. `(player_id, race_id)` 유일 → 같은 raceId 보상 한 번.
- 출발 티켓(409): 티켓이 없거나 · 남의 것 · 다른 코스 · 이미 씀 → `RACE_NOT_STARTED`, 30분 지남 → `RACE_EXPIRED`.
  완주면 달린 시간 = `finishTime − returns × 3` 이 `지난 서버 시간 + 1.5초` 보다 길면 `RACE_TOO_FAST`,
  `지난 서버 시간 − 카운트다운 3초 − 여유 20초` 보다 짧으면 `RACE_TOO_SLOW`. 같은 키·본문 재전송은 티켓 검사 전에 replay 로 돌려준다.
- 하루 게임 보상 한도(`app.game-reward.daily-cap`, 기본 3000 · 한국시간 오전 5시 초기화): 카트·도로·랭킹전 방·협동 공사의 GAME_REWARD 합계.
  넘는 만큼은 주지 않고 `awardedCoins` 는 실제로 준 금액(0 일 수 있음)이다.
- 응답: `{ raceId, replay, result{courseId, finished, finishTime, checkpointCount, returns}, reward{awardedCoins,totalCoins}, records{bestTime,newBest}, createdAt }`.

`GET /api/v1/road-races/records` → `{ records: [{ courseId, bestTime, races, finishes }] }`.

## 테스트

`RoadRaceRulesTest`(DB 없음) · `RoadRaceApiTest`(HTTP·세션·PostgreSQL: 보상·재전송·409·미완주·기록·순간이동 400·401·같은 raceId 동시 8건 → 저장·원장 1건 · 출발 티켓 없음/너무 빠름/너무 늦음/복귀 벌점 · 하루 한도).
