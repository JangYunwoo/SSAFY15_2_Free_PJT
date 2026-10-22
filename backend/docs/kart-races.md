# 카트 레이스 상세 기록 API

`POST /api/v1/kart-races` — 로그인한 회원의 카트 레이스 한 판을 저장하고 서버가 계산한 코인을 지급한다.
기존 `/api/players/{id}/records`, 미니게임 공통 제출, `GameCatalog` 는 바꾸지 않았다.

코드: `com.ssafy.seoulisland.kart` (`KartRaceController`, `KartRaceService`, `KartRaceRules`, `KartRaceDtos`,
`KartRaceException`, `KartRaceExceptionHandler`). 마이그레이션: `V38__kart_races.sql`.

## 요청

- 인증: 세션 쿠키(`SEOULISLAND_SESSION`). 비회원은 401 `AUTH_REQUIRED`(공통 v1 오류 형식). 게스트 저장은 서버가 지원하지 않는다.
- CSRF 토큰은 필요 없다(거래소 경로만 CSRF 대상).
- 헤더 `Idempotency-Key` 필수. 영문·숫자·`_ . : -` 1~100자(UUID 권장). 없거나 형식이 틀리면
  400 `{"code":"INVALID_IDEMPOTENCY_KEY", ...}`.

```json
{ "raceId":"uuid", "vehicleId":"uuid-or-null", "difficulty":"BEGINNER|NORMAL|EXPERT", "inputMode":"KEYBOARD|HAND|MIXED",
  "finishRank":1, "finishTime":91.234, "bestLapTime":29.812, "completedLaps":3, "checkpointCount":24,
  "driftCount":9, "boostCount":7, "offroadTime":1.45, "dnf":false }
```

- `vehicleId`, `finishRank`, `finishTime`, `bestLapTime` 은 null 가능(빠져 있어도 null). 나머지는 필수.
- `vehicleId` 는 FK 가 아닌 텍스트(`^[A-Za-z0-9_-]{1,64}$`, UUID 모양이면 소문자로 맞춤). 차를 지워도 기록은 남는다.
- 위 13개 외의 필드(`createdAt`, `rewardEligible`, `coins` 등)는 저장소의 다른 v1 API 처럼 거절한다(400 `INVALID_RACE_RESULT`).
- 시간 값은 ms 단위(소수 셋째 자리, HALF_UP)로 정규화한다. 91.2 와 91.200 은 같은 값이다.
  소수는 double 을 거치지 않고 BigDecimal 로 읽는다. 같은 키가 두 번 나오는 JSON 도 거절한다.

## 검증 → 400 `INVALID_RACE_RESULT`

```json
{"code":"INVALID_RACE_RESULT","message":"레이스 결과가 올바르지 않습니다.","requestId":"...",
 "fieldErrors":[{"field":"checkpointCount","reason":"완주하면 체크포인트 24개여야 합니다."}]}
```

틀린 필드를 모두 담는다. JSON 이 깨졌거나 객체가 아니면 `field:"body"`.

| 구분 | 규칙 |
|---|---|
| 공통 | `raceId` UUID, enum 은 대문자 목록 값만, 정수 필드는 JSON 정수, `driftCount`/`boostCount` 0~1000, `offroadTime` 0~300, `checkpointCount` 0~24 |
| 완주 `dnf=false` | `finishRank` 1~4, `completedLaps`=3, `checkpointCount`=24, 0 < `finishTime` ≤ 300, 0 < `bestLapTime` ≤ `finishTime` |
| DNF `dnf=true` | `finishRank`=null, `finishTime`=null, `completedLaps` 0~2, `laps*8 ≤ checkpointCount ≤ laps*8+8`, `bestLapTime` 은 1바퀴 이상이면 필수(0 < x ≤ 300), 0바퀴면 null |

서버 물리 재현이나 부정행위 탐지는 하지 않는다. 범위와 모순만 본다. 같은 규칙을 V38 검사 제약(`ck_kart_race_*`)도 막는다.

## 보상 (서버 계산만)

`dnf ? 0 : [120, 80, 50, 30][finishRank-1] + ceil(max(0, 150 - finishTime))`

- 시간 보너스는 150초 미만에서만 붙는다(300초까지 저장은 허용). 예: 2위 118.42초 → 80 + ceil(31.58) = 112.
- 지급은 `business_operations(operation_type='KART_RACE')` + `coin_transactions(reason_type='GAME_REWARD', leg_type='PRIMARY', reason_id=kart_races.id)`.
  별도 보상 원장은 없다. `(business_operation_id, leg_type, player_id)` 유일 조건이 중복 지급을 막는다.
- DNF 는 0코인으로 저장한다. 원장 금액 0 은 금지(`ck_coin_transaction_amount`)라 coin_transactions 행이 없고, business_operation 만 남는다.

## 응답 (첫 저장·재전송 모두 200)

```json
{ "raceId":"uuid", "replay":false,
  "result":{"dnf":false,"finishRank":2,"finishTime":118.42,"bestLapTime":37.81,"completedLaps":3,"checkpointCount":24},
  "reward":{"awardedCoins":112,"totalCoins":934},
  "records":{"bestFinishTime":118.42,"bestLapTime":37.81,"newBestFinish":true,"newBestLap":true},
  "createdAt":"2026-10-21T01:51:50.123456Z" }
```

- `totalCoins` 는 이 판 반영 직후 잔액, `createdAt` 은 서버 시각(µs, UTC ISO-8601).
- `records` 는 이 판 이후 플레이어 전체 최고 기록(난이도·차량·입력 방식 무시). 기록이 없으면 null.

### 최고 기록 규칙

- DNF 와 null 시간은 제외. 작은 시간이 이긴다. 동률이면 서버 `created_at` 이 이른 쪽, 그다음 `race_id` 가 작은 쪽(PostgreSQL uuid 순서).
  따라서 기존 기록과 같은 시간은 새 기록이 아니다.
- 별도 표 없이 `kart_races` 를 `(finish_time|best_lap_time, created_at, race_id)` 순서로 조회한다(부분 인덱스
  `ix_kart_races_best_finish`, `ix_kart_races_best_lap`). 같은 트랜잭션 안에서 players 행을 잠근 뒤 계산하므로 같은 플레이어의 동시 요청과 어긋나지 않는다.
- `newBestFinish`/`newBestLap` 은 이 판이 그 순서에서 1등이 되었을 때만 true.

## 멱등성

정본 요청 해시 = 소문자 hex SHA-256(`kart-race-v1|raceId|vehicleId|difficulty|inputMode|dnf|finishRank|finishTime|bestLapTime|completedLaps|checkpointCount|driftCount|boostCount|offroadTime`,
null 은 `~`, 시간은 소수 셋째 자리 고정). `business_operations.request_hash` 와 `kart_races.request_hash` 에 같은 값을 저장한다.

| 상황 | 결과 |
|---|---|
| 같은 플레이어 + 같은 키 + 같은 본문 | 200, 저장된 정본 응답에서 `replay=true` 만 바꿈 (`totalCoins`·`createdAt`·`records` 모두 첫 저장 값) |
| 같은 플레이어 + 같은 raceId + 다른 키 + 같은 본문 | 200 replay (새 business_operation 을 만들지 않음) |
| 같은 키 + 다른 본문, 또는 같은 키 + 다른 raceId | 409 `IDEMPOTENCY_CONFLICT` |
| 같은 raceId + 다른 본문 | 409 `IDEMPOTENCY_CONFLICT` |

409 본문: `{"code":"IDEMPOTENCY_CONFLICT","message":"race identity already has a different payload","requestId":"..."}`.

- 경주 저장·최고 기록 계산·business_operation·coin_transaction·잔액 증가는 한 트랜잭션이다. 검증 실패(400)는 키를 소비하지 않는다.
- 동시 중복 요청: players 행 `FOR UPDATE` 로 한 줄로 세우고, 그래도 유일 제약 위반(`DataIntegrityViolationException`)이 나면
  새 트랜잭션에서 다시 읽어 replay 또는 409 로 수렴한다. 500 을 내지 않는다.
- 일시적인 DB 장애(`TransientDataAccessException` — 잠금 대기 초과·쿼리 시간 초과 등, `CannotCreateTransactionException`,
  `DataAccessResourceFailureException`, 수렴하지 못한 유일 제약 위반) → 503 + `Retry-After: 1`
  `{"code":"RACE_SAVE_UNAVAILABLE","message":"...","requestId":"...","retryable":true}`. 같은 키·같은 본문으로 다시 보내면 된다.

## 마이그레이션 `V38__kart_races.sql`

`kart_races` 표 하나와 부분 인덱스 두 개. 주요 열: `player_id`(FK players), `race_id` uuid, `business_operation_id`(FK, 유일),
`request_hash` char(64), 입력 필드 전부(`finish_time`·`best_lap_time`·`offroad_time` 은 NUMERIC(6,3)), `awarded_coins`,
`response_json` jsonb(정본 응답), `created_at`. 제약: `UNIQUE(player_id, race_id)`, 완주/DNF 모양·범위·보상 검사 제약.
기존 표는 바꾸지 않는다. V28 은 다른 브랜치 몫으로 비워 두었다 — V28 이 나중에 머지되면 Flyway 기본 설정(outOfOrder=false)에서는
적용되지 않으므로 머지 순서를 맞춘다.

## 테스트

- `KartRaceRulesTest` — 검증 규칙별 경계, 보상 공식, 정본 해시 (DB 없음)
- `KartRaceExceptionHandlerTest` — 503/409 매핑
- `KartRaceApiTest` — 실제 HTTP·세션·PostgreSQL(Testcontainers): 첫 저장·재전송·충돌·DNF·최고 기록·400·401 (`./gradlew test`)
- `KartRacePostgresTest` (`@Tag("postgres")`) — 8스레드 동시 중복(같은 키 / 같은 raceId 다른 키), V38 적용, 검사 제약 (`./gradlew postgresTest`)

## 15단계: 트랙 · 싱글 모드 (`V48__kart_tracks_and_modes.sql`)

- 요청에 `trackId`(`rookie|technical|speed`, `shared/kart-tracks.json`)와 `mode`(`GRAND_PRIX|TIME_ATTACK`)가 더해져 15개 필드다.
  둘 다 빠지거나 null 이면 예전과 같은 초보 코스(rookie) 그랑프리다. 연습(`PRACTICE`)은 저장 대상이 아니라 400 이다.
- 바퀴 수 · 바퀴당 체크포인트 · 최소 랩 시간은 트랙 규칙(`KartTracks`, 프런트와 같은 JSON). 최소 랩보다 짧은 `bestLapTime`,
  `laps × 최소 랩` 보다 짧은 `finishTime` 은 400 이다 (트랙 길이 × 0.6 / 최고 속도 21m/s 이하로 잡아 정상 주행은 거절하지 않음).
- 타임어택: 혼자 달리므로 완주 순위는 1만 허용, 보상 0 (기록만). 그랑프리만 순위 보상.
- 최고 기록(`records`)은 (플레이어, 트랙, 모드)마다 따로 계산한다. 예전 기록은 V48 기본값으로 모두 rookie 그랑프리다.
- 정본 해시: rookie 그랑프리는 예전 `kart-race-v1|...` 문자열 그대로(배포 전후 재전송 호환), 그 밖은 `kart-race-v2|<v1 필드>|trackId|mode`.
- 응답 `result` 에 `trackId`·`mode` 가 더해진다(V48 전에 저장된 응답의 재전송이면 null).
- `GET /api/v1/kart-races/records` (회원) → `{ "records": [{ "trackId", "mode", "bestFinishTime", "bestLapTime", "races", "finishes" }] }`
  기록이 있는 트랙·모드만, 트랙 정의 순서 → 모드 순서.
- V48: `track_id`·`mode` 열(기본값 rookie·GRAND_PRIX), 형식·모드·타임어택 순위 검사, 보상 검사 교체(타임어택 0), 최고 기록 부분 인덱스를 트랙·모드 포함으로 다시 만듦.
- 테스트: `KartTrackRulesTest`(DB 없음), `KartRaceApiTest.트랙_모드별_기록과_타임어택_보상_0`.
