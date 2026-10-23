# 실시간 멀티 카트 레이스 (18단계)

코드: `com.ssafy.seoulisland.racing.multi` (`KartRoomController`, `KartRoomService`, `KartRoomMatch`, `KartRoomTrack`, `KartRoomSocket`).
트랙 판정 데이터: `shared/kart-track-samples.json` (프런트 `scripts/export-kart-track-samples.mjs` 로 생성 · `tests/kartMulti.test.js` 가 지금 트랙 기하와 같은지 검사).
마이그레이션: `V61__kart_room_results.sql`. 방 상태는 서버 메모리, 끝난 결과만 DB.

## REST (회원)

```
GET  /api/v1/kart-rooms                 → { items:[{ id, name, kind, track, players, capacity, phase }] }   (끝나지 않은 방)
GET  /api/v1/kart-rooms/me              → 내 방 상태 | 204
POST /api/v1/kart-rooms                 { name?, kind: RANKED|FRIENDLY, track, capacity 2~4, modelCode? } → 방 상태
POST /api/v1/kart-rooms/{id}/join       { modelCode? } → 방 상태 (대기 중이면 참가자, 시작 뒤면 관전자)
POST /api/v1/kart-rooms/{id}/leave      → { ok }
```

- 오류: 400 `KART_ROOM_INVALID`(종류·트랙·인원·안 가진 모델) · 404 `KART_ROOM_NOT_FOUND` · 409 `KART_ROOM_ALREADY_JOINED`(다른 방 진행 중) · 503 `KART_ROOM_BUSY`.
- 친선전 배율 = 가진 성능 모델(또는 기본 차)의 최고 속도 / 11 → 0.9~1.15. 랭킹전은 모두 1 (같은 성능).

## WebSocket `/ws/kart-race/{roomId}` (참가 뒤)

| 보냄 | 뜻 |
|---|---|
| `{t:'ready', ready}` | 대기 중 준비 |
| `{t:'start'}` | 방장만 · 2명 이상 · 모두 준비 → 3초 카운트다운 |
| `{t:'pos', seq, x, z, h, v}` | 경주 중 내 위치 (15Hz). `seq` 가 지난 값 이하면 버림(역순 메시지) |
| `{t:'leave'}` | 나가기 (경주 중이면 DNF) |

받음: `welcome`·`state`(10Hz, 방 전체: phase · countdown · elapsed · players[ x z h v lap checkpoints rank finished finishTime dnf connected spectator factor ]) ·
`snap{x,z,h,seq}` · `denied{message}`.

## 서버 판정

- 위치: 지난 인정 위치에서 `최고 속도 × (받은 시각 차 + 0.25초) + 1m` 보다 멀거나, 중심선에서 `벽 + 1m` 밖이거나, 속도 값이 상한을 넘으면 받지 않고 `snap`.
  최고 속도 = max(21, 부스터 최고 21 × 친선전 배율).
- checkpoint · lap: 프런트와 같은 gate 규칙(진행 방향 교차 · 추적 샘플이 gate 30 샘플 안)으로 8개 순서 → 결승. 3바퀴 = 완주, 완주 시각은 서버 시계(출발 기준).
- 순위: 완주 순서 → 진행도(바퀴 × 9 + gate) → 마지막 gate 시각 → 출발 칸.
- 끊김: 20초 안에 다시 붙으면 계속, 넘으면 DNF. 경주 중 나가면 DNF, 방장이 나가도 경주는 계속(대기 중이면 방장을 넘김). 150초가 지나면 남은 사람 DNF.
- 끝나면 `kart_room_results`(방 · 사람 유일)에 기록. 랭킹전 2명 이상이면 완주 순위 [100, 60, 40, 20] 벨(`business_operations(KART_ROOM)` + `coin_transactions(GAME_REWARD)`), 친선전·DNF 0.

## 테스트

`KartRoomMatchTest`(판정 · snap · 역순 · 관전 · 재접속 · DNF · 시간 제한 · 방장) · `KartRoomTransportTest`(실제 Tomcat WebSocket 2개: 준비 · 방장 아님 거절 · 출발 · 위치 · snap · 역순 무시 · 같은 상태) · `KartRoomApiTest`(REST · 랭킹전 보상 한 번 · 친선전 0 · 안 가진 모델 400 · 409).

## 서울섬 도로 레이스 "같이 달리기" 방

카트 방과 같은 REST · 소켓 · 정산을 쓴다. `track` 에 도로 코스 id(`cityhall` · `gangnam` · `hongdae` · `riverside` · `grandtour`)를 넣으면 도로 코스 방이다.

- 코스 기하: `shared/road-race-samples.json` (프런트 `scripts/export-road-race-samples.mjs` 가 지도 길찾기로 만든 중심선 · 체크포인트 · 출발점). 서버 `RoadRoomCourse` 가 읽고, `tests/roadRoom.test.js` 가 지금 지도와 같은지 검사한다.
- 판정: 출발점 뒤 2열 출발 칸 → 체크포인트 선(코스 폭 7)을 순서대로 진행 방향으로 지나야 인정 · 마지막 체크포인트 = 결승. 코스 폭 2배(14) 넘게 벗어나거나 최고 속도(45)로 갈 수 없는 거리면 snap. 제한 시간 = 코스 시간 + 30초.
- 종류: `RANKED`(모두 표준 성능 — 프런트가 기본 차 물리로 달림 · 완주 순위 보상 100/60/40/20 한 번) · `FRIENDLY`(내 차 성능 · 보상 없음). `ITEM` 은 카트 트랙만(400).
- 응답에 `game: "ROAD" | "KART"`. 목록은 `GET /api/v1/kart-rooms?track={id}` 로 코스별.
- 레이스 공간: 출발부터 내 섬 장소를 `race:{방 id}` 로 보낸다. 섬 서버는 그 방 참가자만 이 장소를 쓰게 하고(아니면 `world`), 같은 장소 사람끼리만 채팅이 간다. 프런트(`raceSpace.js` · `others.js`)는 같은 방 사람과 그 차만 그리고, 섬에 있는 사람은 레이스 중인 사람을 그리지 않는다.
