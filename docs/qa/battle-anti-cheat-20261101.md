# 배틀로얄 조작 방지 회귀 테스트 (2026-11-01)

5번 추가할 일 3장 (C-1~C-27) + H1 입력 수 제한. 브랜치 `test/battle-anti-cheat`.

- 테스트: `backend/src/test/java/com/ssafy/seoulisland/survival/BattleAntiCheatTest.java` (25개),
  `BattleAntiCheatPostgresTest.java` (2개, `@Tag("postgres")`, Testcontainers PostgreSQL 16)
- 픽스처: `new BattleMatch(1000,new Random(7))` + 사람 4명 join/attach/start/tick(4050) — `BattleMatchTest.room()` 과 같다.
  소켓 경로는 `BattleService.receive(socketId, JsonNode)` 에 위조 JSON (가짜 `WebSocketSession`), C-22 · C-23 · C-26 은 진짜 Tomcat 소켓.
- 실행:
  - `cd backend && ./gradlew test --tests 'com.ssafy.seoulisland.survival.*'` → 281개 통과 (실패 0)
  - `cd backend && ./gradlew postgresTest --tests 'com.ssafy.seoulisland.survival.BattleAntiCheatPostgresTest' --tests 'com.ssafy.seoulisland.survival.BattlePostgresTest'` → 11개 통과

## H1 고침: 소켓 입력 수 제한

- `BattleService.Connection` 에 `InputBudget` (토큰 버킷 초당 60, 묶음 120). `receive` 맨 앞에서 센다. `chat` 은 셈에서 뺀다 (기존 도배 규칙 그대로).
- 넘친 메시지는 처리하지 않고 버린다 → `RealtimeMeters` 카운터 `battle.input.dropped` +1.
- 버리는 일이 10초 넘게 이어지면 (1초 넘게 끊기면 새로 셈) `1008 "입력이 너무 많아요"` 로 닫는다. 소켓만 끊고 경기 자리는 기존 재접속 규칙(30초 유예)을 따른다.
- 정상 전송률 확인: `battleRoyale.js` 는 `this.inputClock >= .05` 마다 `client.input()` 한 번 (초당 20개). 그 밖에 클릭 엣지(`sendFireEdge`) · 멈춤(`sendStop`) · `action` 이 사람 손 속도로 붙는다.
  정상 플레이는 60/초를 넘지 않으므로 설계 기본값(60 · 120)을 그대로 썼다.
- 같이 고침 (C-5): `input` 의 `x` · `z` · `yaw` · `pitch` 에 숫자가 아닌 값(문자열 `"NaN"`, `null` — JS 의 NaN 은 JSON 에서 null, 객체)이 오면 그 입력을 통째로 버린다.
  예전에는 0 으로 바꿔 받아 seq 가 올라갔다. 빠진 칸은 예전처럼 0.

## 결과

| # | 위조 시도 | 테스트 | 결과 |
|---|---|---|---|
| C-1 | 메시지 폭주 | `c01_floodOfThousandInputsKeepsOnlyTheBucketAndCountsDrops` · `c01_sustainedFloodOverTenSecondsClosesWith1008` · `c01_normalClientCadenceAndShortBurstsAreNeverDroppedOrClosed` | ✅ 1,000개 중 120개만 처리 · 880개 지표, 1초 뒤 60개, chat 제외, 10초 넘게 이어지면 1008, 초당 40개 30초 · 끊긴 폭주는 안 닫음 |
| C-2 | 50ms 안 fire 토글 100번 | `c02_hundredFireTogglesInsideOneStepFireOnce` | ✅ 발사 1번 |
| C-3 | 1초 fire 토글 | `c03_oneSecondOfToggledFireNeverBeatsTheCategoryInterval` | ✅ 권총 · 라이플 · 샷건 ≤ ceil(1/interval)+1, 빈손 근접 0.75초 간격 |
| C-4 | 순간이동 `x:1e9` | `c04_teleportCoordinatesAreOnlyADirection` | ✅ 한 step ≤ sprintSpeed×0.05 |
| C-5 | NaN · Infinity · 숫자 아님 | `c05_nanInfinityAndNonNumbersAreIgnoredWholesale` | ✅ (이 MR 에서 문자열 · null 거절 추가) 위치 · seq 그대로 |
| C-6 | seq 역행 | `c06_olderSequenceIsIgnored` | ✅ |
| C-7 | 사거리 밖 | `c07_targetBeyondRangeTakesNoDamage` | ✅ 라이플 range+5m 피해 0 (대조: 10m 는 맞음) |
| C-8 | 벽 너머 | `c08_wallBetweenBlocksAPerfectAim` | ✅ 피해 0, impact = environment |
| C-9 | `hit` · `result` 올리기 | `c09_clientHitAndResultClaimsChangeNothing` | ✅ 변화 없음, 안내도 없음 |
| C-10 | 2.7m 줍기 | `c10_pickupFromTooFarIsDenied` | ✅ denied "가까이 다가가서 주워 주세요" |
| C-11 | 벽 너머 2m 줍기 | `c11_pickupThroughAWallIsDenied` | ✅ denied |
| C-12 | 없는 · 주운 아이템 | `c12_missingOrAlreadyTakenItemIsDenied` | ✅ denied "이미 다른 사람이 주웠어요" |
| C-13 | 동시 줍기 | `c13_simultaneousPickupsOverSocketsHaveOneOwner` | ✅ 한 사람만 |
| C-14 | 죽은 사람 조작 | `c14_eliminatedPlayerCannotMoveOrAct` | ✅ input 무시, pickup · reload · heal denied |
| C-15 | 탄약 · 체력 위조 | `c15_ammoHpAndHealsInsideInputAreIgnored` | ✅ 서버 값 그대로 |
| C-16 | 회복 없는데 회복 | `c16_healWithoutHealItemDoesNothing` | ✅ |
| C-17 | 탄약 없는데 장전 | `c17_reloadWithoutReserveDoesNothing` | ✅ |
| C-18 | 장전 중 총 바꾸기 | `c18_switchingGunMidReloadDoesNotFillTheNewGun` | ✅ (대조: 안 바꾸면 장전) |
| C-19 | 결과 두 번 · 동시 | `BattleAntiCheatPostgresTest.c19_sameResultTwiceAndConcurrentlyRecordsOneRowAndOneXpGrantPerPlayer` | ✅ `battle_results` 4줄, `game_xp_grants` 사람당 1줄 (순차 · 두 스레드) |
| C-20 | 중단 판 결과 | `BattleAntiCheatPostgresTest.c20_abortedMatchCannotBeFinishedAndGrantsNothing` | ✅ 예외, 결과 · 경험치 0 |
| C-21 | 끝난 판 입력 | `c21_inputsAfterFinishChangeNothing` | ✅ input 무시, action · start · team · ready denied, 순위 그대로 |
| C-22 | 남의 방 소켓 | `c22_c23_c26_realSocketsRejectStrangersAnonymousAndOversizedFrames` | ✅ 4403 (남의 방 · 없는 방) |
| C-23 | 로그인 없이 소켓 | 〃 | ✅ 4401 |
| C-24 | 다른 창 | `c24_secondSocketForTheSamePlayerClosesTheFirstWith4009` | ✅ 첫 소켓 4009, 그 뒤 입력 무시 |
| C-25 | 방장 아닌데 시작 | `c25_nonHostStartIsDenied` | ✅ denied "방장만 시작할 수 있어요" |
| C-26 | 2,049바이트 | `c22_c23_c26_...` | ✅ 2,048바이트는 처리, 2,049바이트는 1009 로 닫힘 |
| C-27 | 결과 올리기 API | `c27_thereIsNoClientResultUploadEndpoint` | ✅ `BattleController` 에 result · finish · reward 경로 없음, POST · PUT 404/405 |

## 남은 일

- 운영에서 `battle.input.dropped` 가 0 이 아닌지 지켜보기 (배포 뒤, 관리자). 정상 사용자가 걸리면 한도를 2배로.
- Postgres 테스트(`postgresTest`)는 CI 파이프라인에서 돌지 않는다 — 로컬에서 돌렸다.
