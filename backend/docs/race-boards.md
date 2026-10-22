# 레이스 랭킹 · 카트 고스트 API (17단계)

코드: `com.ssafy.seoulisland.racing` (`RaceBoardController`, `RaceBoardService`, `RaceBoardDtos`) · `kart/KartGhostService` (+ `KartRaceController`).
마이그레이션: `V60__race_boards_and_ghosts.sql` (보드 부분 인덱스 2개 · `kart_ghosts`). 모두 회원 전용(세션).

## 랭킹

```
GET /api/v1/race-boards/kart?track=rookie&mode=TIME_ATTACK&scope=all|friends|me&page=0&size=20
GET /api/v1/race-boards/road?course=hongdae&rule=STANDARD|OPEN&scope=...&page=0&size=20
→ { board:{kind,key,mode,rule,scope}, page, size, total, rows:[{rank,nickname,time,bestLap,vehicle,me,ghost,raceId}], mine }
```

- 보드 = 카트 트랙 × 모드(GRAND_PRIX · TIME_ATTACK) × 규칙 STANDARD(카트는 모두 같은 성능) · 도로 레이스 코스 × 규칙.
  도로 레이스 **STANDARD = 일반(COMMON) 등급 차 기록만** (산 등급이 일반 랭킹을 차지하지 않게), OPEN = 모든 등급.
- 한 플레이어 한 줄 = 그 보드의 최고 기록(작은 시간 → 이른 서버 시각 → 작은 raceId). 새 기록이면 줄이 바뀐다.
- 동점은 같은 순위(`RANK()`), 줄 순서는 먼저 세운 기록이 위. `size` 1~50, 범위 밖·모르는 보드는 400.
- scope: `all` 전체 · `friends` 나 + 수락된 친구(친구끼리 순위) · `me` 내 줄 하나(그 보드 전체 순위). `mine` 은 scope 안에서 내 줄.
- 줄에는 닉네임 · 기록 · 차량 이름만 있다(playerId 없음).
- 도로 레이스 저장(`POST /api/v1/road-races`)은 이제 `vehicleModelCode` 가 실제로 가진 모델(또는 기본 `open-common`)이어야 한다(아니면 400).

## 카트 고스트 (타임어택)

```
PUT /api/v1/kart-races/{raceId}/ghost   { simVersion, hz, seed, checksum(8 hex), finishTick, inputs:[[tick,throttle,brake,steer,drift,recover],...] }
  → 200 { raceId, replay }   같은 판 같은 내용 재전송 replay=true · 다른 내용 409 IDEMPOTENCY_CONFLICT
GET /api/v1/kart-ghosts?track=rookie&from=me|top
  → { raceId, nickname, mine, trackId, mode, finishTime, simVersion, hz, seed, checksum, finishTick, inputs }  없으면 404
```

- 내 저장된 **타임어택 완주** 기록에만(그 밖 400, 남의/없는 기록 404).
- 서버는 물리를 돌리지 않지만 기록과 trace 를 맞춰 본다: `finishTime − finishTick/hz` 는 복구 벌점 2초의 정수배(±2ms),
  입력 1~20000개 · tick 1~finishTick 오름차순 · throttle/brake 0~1 · steer −1~1 · drift/recover 0/1.
- 재생(프런트 `kartGhost.js`)은 `simVersion` 이 지금 `SIM_VERSION` 과 같고, 혼자 경기로 다시 돌린 완주 tick · checksum 이 저장값과 같을 때만 보인다.
  고스트는 따로 만든 경기라 플레이어와 부딪히지 않는다.

## 테스트

`RaceBoardApiTest` — 전체/친구/나 · 동점 같은 순위 · 페이지 · 기록 갱신(줄 1개) · 모드별 보드 분리 · 400/401 · 고스트 저장·replay·409·벌점 맞춤·불일치 400·그랑프리 400·남의 기록 404·조회 · 도로 레이스 STANDARD/OPEN.
