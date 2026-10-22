# 서울섬 오픈월드 도로 레이스 API (16단계)

코드: `com.ssafy.seoulisland.roadrace` (`RoadRaceController`, `RoadRaceService`, `RoadRaceRules`, `RoadRaceCourses`, `RoadRaceDtos`, `RoadRaceExceptionHandler`).
코스 정의: `shared/road-race-courses.json` (프런트 `roadRaceCourse.js` 와 같은 파일). 마이그레이션: `V54__road_races.sql`.

## 코스

| id | 이름 | 우세 차종 | 특징 | 체크포인트 | 제한 | 기본 보상 |
|---|---|---|---|---|---|---|
| `cityhall` | 시청 간선 코스 | SPORTS | 간선 직선 · 터보 | 8 | 60초 | 60 |
| `gangnam` | 강남 도심 코스 | SEDAN | 차도·비포장 섞임 · **터보 금지** | 6 | 60초 | 60 |
| `hongdae` | 홍대 골목 코스 | KEI | 좁은 길 · 급커브 | 6 | 45초 | 50 |
| `riverside` | 한강 강변 코스 | SUV | 강변 풀밭·모래 90% | 8 | 70초 | 70 |

경로는 지도에 이미 있는 칸을 길찾기로 이은 것이다(새 도로 없음 · 다리 제외). 서버는 지도 계산을 하지 않고 JSON 의
`segments`(체크포인트 사이 길이, 프런트 테스트가 지도와 일치를 검사)만 쓴다.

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
- 응답: `{ raceId, replay, result{courseId, finished, finishTime, checkpointCount, returns}, reward{awardedCoins,totalCoins}, records{bestTime,newBest}, createdAt }`.

`GET /api/v1/road-races/records` → `{ records: [{ courseId, bestTime, races, finishes }] }`.

## 테스트

`RoadRaceRulesTest`(DB 없음) · `RoadRaceApiTest`(HTTP·세션·PostgreSQL: 보상·재전송·409·미완주·기록·순간이동 400·401·같은 raceId 동시 8건 → 저장·원장 1건).
