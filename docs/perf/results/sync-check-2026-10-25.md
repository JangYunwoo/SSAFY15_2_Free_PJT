# 동기화 처리 확인 (1025 TODO 15번, 2026-10-25)

> 한 줄: **여러 명이 동시에 있어도 화면이 서로 맞게 보이고, 같은 보상 · 결제가 두 번 되지 않는다.**
> 새로 만든 실제 두 사람 검사(`tools/perf/sync-probe.mjs`)와 기존 테스트를 돌려서 확인했다. 로컬(같은 PC) 숫자다.

## 1. 실제 두 사람 검사 — `tools/perf/sync-probe.mjs`

A · B 두 회원을 진짜로 섬에 넣고, A 가 반지름 4m 원을 10Hz 로 20초 걷는 동안 B 가 받은 A 의 자세를 A 가 보낸 자세와 맞춰 본다.

```bash
cd backend && ./gradlew bootJar && cp build/libs/seoul-island-backend-1.0.0.jar /tmp/s13.jar
tools/perf/run-sync-probe.sh /tmp/s13.jar docs/perf/results/sync --seconds 20   # v2 · v1 한 번씩
```

| 확인 | v2 (바이너리) | v1 (JSON) | 기준 |
|---|---|---|---|
| B 가 받은 A 위치 빈도 | 9.2 Hz | 9.2 Hz | 10Hz 보내기 · 10Hz tick |
| 지연 (A 보냄 → B 받음) p50 · p95 · 최대 | 63 · 108 · 112 ms | 63 · 109 · 113 ms | p95 500ms 미만 (tick 100ms 를 기다리는 몫이 대부분) |
| 위치 오차 (축마다 최대) | **0.010 m** | 0 m | v2 는 0.02m 칸 → 반 칸 0.01m 이하 |
| 방향 오차 (최대) | 0.70° | 0.11° | v2 256단계 → 0.70° 이하 · v1 0.01 rad 반올림 → 0.29° 이하 |
| 💤 자리 비움 켜기 · 끄기 → B | 3 · 1 ms | 통과 | 2초 안 |
| 끊겼다 1초 뒤 resume 으로 다시 | 같은 번호 · B 는 퇴장 0 · 알림 입장 0 | 통과 | 퇴장 · 입장 알림 없음 |
| bye 로 나가기 → B 에 퇴장 | 2 ms | 통과 | 2초 안 |

- 결과: **v2 · v1 모두 4개 항목 통과.** 원본 JSON 은 `docs/perf/results/sync/`.
- 위치 오차 0.01m(1cm) · 방향 0.7° 는 v2 양자화 설계(B-2) 그대로이고 눈으로 구분되지 않는다.
- 지연은 서버 tick(0.1초)을 기다리는 시간이 대부분 — 다른 사람 화면은 보간으로 부드럽게 보인다(`others.js`).
- 운영(EC2) 에서도 같은 명령을 `--base https://k15b206.p.ssafy.io --bot-prefix ec2` 로 돌릴 수 있다 (봇 2명, 부하 없음 · 정리 SQL 이 같이 잡음). 14번 때 같이.

## 2. 기존 테스트로 확인한 것

돌린 테스트: 백엔드 섬 · 게임방 · 원장 · 동시성 묶음 **426개 중 423개 통과, 3개 실패 → 아래 4장에서 고쳐 모두 통과**, 프런트 `netWire · othersAoi · remoteCars · peopleToasts · vehicleMarketSync` 28개 통과.

### 섬 (실시간)

| 확인할 것 | 테스트 |
|---|---|
| 움직이면 다른 주민에게 위치가 감 · 내 위치는 나에게 안 옴 | `IslandSocketTest` |
| v1(JSON) · v2(바이너리) 주민이 한 섬에서 서로 보임 | `IslandSocketTest` · `IslandProtoV2Test` |
| 바뀐 칸만 보냄 · 느린 접속이 덮어쓰면 다음 tick 에 모든 칸 다시 | `IslandProtoV2Test` |
| 가까움 매 tick · 중간 2Hz · 먼 주민은 roster 로 대강 · 범위에 들어오면 바로 전체 자세 | `IslandInterestTest` · `othersAoi.test.js` |
| 차 타기 · 차 위치 · 방향 · 늦게 온 사람도 보임 · 내리면 사라짐 | `IslandVehicleSyncTest` · `remoteCars.test.js` |
| 같은 회원이 다른 창으로 들어오면 예전 창은 나감 (두 탭 중복 없음) | `IslandSocketTest` |
| 끊겼다 유예 안에 다시 붙으면 같은 번호 · 입장 · 퇴장 알림 없음 / 유예 지나면 퇴장 / bye 는 바로 | `IslandSocketTest` |
| 아무것도 안 보내도 pong 으로 살아 있음 (유령 퇴장 없음) | `IslandSocketTest` |
| 느린 접속이 다른 사람을 못 막음 · 최신 state 하나만 · 사건 200개 넘으면 그 접속만 닫음 | `IslandOutboxTest` |
| 여럿이 한꺼번에 들어왔다 나가도 인원이 맞음 | `IslandSocketTest` |

### 게임방 (축구 · 서바이벌 · 카트 · 레이싱)

| 확인할 것 | 테스트 |
|---|---|
| 두 브라우저가 같은 공 · 골 · 시간을 보고, 움직임은 서버가 정함 | `SoccerTransportTest` |
| 카운트다운 · 월드 · 개인 경험이 두 소켓에 같게 | `SurvivalTransportTest` |
| 두 소켓이 같은 카트 방을 보고, 서버가 위치를 검사 | `KartRoomTransportTest` |
| 랭크 방 끝 · RP 한 번만 · 친선 방 AI · 상태 공유 | `RacingRoomApiTest` |
| 다른 창으로 붙으면 이전 창은 4009 · 20초 안에 다시 붙으면 그대로 | `RoomHubTest` |
| 한 방이 예외를 내도 다른 방은 돎 · 느린 접속이 tick 을 안 막음 | `RoomHubTest` |
| 배포 중(drain) 돌던 방은 끝까지 · 시간이 다 되면 참가자마다 보상 한 번 | `RoomDrainTest` · `RoomDrainApiTest` |
| 카트 기록: 시작한 판만 한 번 지급 · 서버 시계보다 빠른 결과 거절 · 같은 키 재전송 한 번 | `KartRaceApiTest` |

### 돈 · 보상 동시성 (같은 요청이 두 번 · 동시에)

| 확인할 것 | 테스트 |
|---|---|
| 같은 키로 동시에 보내도 한 번만 차감 · 다른 키로 동시에 보내도 한 번 | `SaveApiTest` |
| 생성 요청 동시 여러 번 → 하나만 접수 · 잔액 음수 없음 · 환불 한 번 | `GenerationChargeTest` · `ConcurrencyStabilityTest` |
| worker 여럿이 동시에 가져가도 작업마다 한 번 · 완료 보고 두 번이어도 한 번 반영 | `ConcurrencyStabilityTest` |
| 상점 · 시장 · 대출 · 복권 · 농장 · 협동 · 퀘스트 원장 | `MvpPostgresTest` · `MarketPostgresTest` · `LoanPostgresTest` · `LotteryPostgresTest` · `FarmApiTest` · `CoopPostgresTest` · `QuestChainPostgresTest` |

## 3. 남은 것 · 사람 확인

- 브라우저 화면에서 직접: 💤 표시 · 입장/퇴장 3초 묶음 알림은 사람이 창 두 개로 본다 (어제 ⑤ 확인 항목).
- EC2(실제 네트워크 · nginx 뒤) 지연은 14번 부하 테스트 때 `sync-probe.mjs` 를 같이 돌려 채운다.

## 4. 찾아서 고친 것

| 실패한 테스트 | 원인 | 고침 |
|---|---|---|
| `RacingLeagueApiTest.honestRaceIsStoredAndReplayed` (500) | **진짜 버그.** `020225b5`(10-24 14:07)가 AI 레이스 · 연습 판의 `finish_rank` 를 비워 저장하게 바꿨는데, `racing_results` CHECK 는 완주면 순위가 꼭 있어야 함 → **랭크전이 아닌 완주 기록 저장이 모두 500**(운영도 같은 코드) | 마이그레이션 `V20261025031430__racing_results_rank_optional.sql`: 완주면 기록 시간만 있으면 됨 |
| `RacingRankApiTest.abandonedRankedTicketIsForfeitedAndTierIsChecked` | `a146d34d` 데모 설정(`app.racing.demo-unlock`, 기본 켬)으로 다른 클래스 차를 받게 바뀌었는데 테스트는 예전 기준 | 테스트: 데모면 다른 클래스도 받음 · 끄면 409 둘 다 확인 |
| `FarmApiTest.a_refused_claim_builds_nothing_and_moves_no_coins` | `5c9ea35d`(10-22)가 농장을 보유 한도(5개)에서 빼기로 했는데 테스트는 6번째를 막는다고 기대 | 테스트: 6번째 텃밭도 분양 · 벨 6번 차감 |

- 고친 뒤: 위 세 클래스 + `RacingRoomApiTest` · `MigrationVersionTest` · `MigrationAndConstraintTest` 모두 통과.
- 레이싱 버그는 배포되면 바로 풀린다. 그동안 저장 못 한 연습 · AI 레이스 기록은 되살릴 수 없다(요청이 500 으로 끝남).
