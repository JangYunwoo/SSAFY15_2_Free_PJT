# 서버 역할 분리 (main · arena · racing) 운영 문서

1번 작업(게임 서버 분리·확장·무중단 운영)의 코드 경계 · 라우팅 · 자원 · 배포 · 롤백 절차.
**목적은 처리량 증가가 아니라 장애 · GC · 배포 영향 격리**다. EC2 한 대(4 vCPU · 16GB)의 물리 자원은 그대로다.

상태: `작업완료` (2026-10-31) — 코드 · EC2 적용 · 장애 주입 · 배포/롤백 리허설 · 배포 스크립트 연결 · 분리/통합 비교.
결과: [`docs/perf/results/ec2/EC2-역할분리-2026-10-31.md`](../perf/results/ec2/EC2-역할분리-2026-10-31.md) · 운영에 들어간 파일 사본: [`deploy/roles/ec2/`](../../deploy/roles/ec2/)

## 1. 역할과 소유권 (2단계)

같은 JAR · 같은 이미지를 `APP_ROLES` 만 바꿔 띄운다. **비어 있으면 통합 모드** (예전과 완전히 같음).

| 역할 | REST | WebSocket | 게임 tick (gameTickScheduler) | 예약 작업 |
|---|---|---|---|---|
| `main` | 아래 두 줄 밖의 모든 `/api/**` | `/ws/island` | 섬 · 협동 · 카지노 | 전부 (아래 표) |
| `arena` | `/api/v1/soccer/**` · `/api/v1/survival/**`(배틀로얄 포함) · `/api/v1/duckboat/**` | `/ws/[색/]soccer\|survival\|battle\|duckboat/{방}` | 축구 · 서바이벌 · 배틀로얄 · 오리배 | 없음 (drain 확인 · 캐시 새로고침만) |
| `racing` | `/api/v1/kart-rooms/**` · `/api/v1/racing/rooms/**` | `/ws/[색/]kart-race\|racing/{방}` | 카트 방 · 레이싱 방 | 없음 (drain 확인 · 캐시 새로고침만) |

- 역할이 아닌 게임방 Bean(Service · Socket · Controller)은 **만들지 않는다** (`@ConditionalOnAppRole`). 섬 소켓은 main 에서만 등록.
- 결과 · 보상 · 경험치 · 시즌 · 랭킹 서비스(`*Results`, `*Rewards`, `GameXpService`, `RacingRewardService` …)는 DB 서비스라 모든 노드에 있다.
  게임방이 끝난 노드가 그 자리에서 멱등 키로 지급한다 (기존 서버 검증 · 멱등 보상 그대로).
- main 의 다른 REST Bean 은 arena · racing 에도 만들어지지만 **`RoleRouteFilter` 가 421 로 막아** 처리되지 않는다 (아래 6장).

### 방 하나 = 프로세스 하나

- 게임 종류가 역할 하나에만 속하고, 역할마다 한 색(blue/green)만 기본 upstream 이다 → 새 방은 늘 그 색 한 프로세스에서 생긴다.
- 방 입장 응답의 소켓 주소에 색이 박힌다(`/ws/blue/soccer/{방}`, `RoomDrain.socketPath`). 게임 이름이 역할을 정하고 색이 프로세스를 정한다
  → **방 소유 노드 = 소켓 경로 자체**. 별도 소유자 테이블이 없어 노드 간 동기화가 필요 없다.
- 재접속: 프론트 `RoomSocket` 이 입장 때 받은 경로로 다시 붙는다 (최대 20초, 서버가 자리를 들고 있음). 새로고침하면 그 게임의
  `/api/v1/<게임>/...` 이 그 역할 노드로 가서 "내 방" 을 다시 받는다.
- 배포 drain 중 새로고침: 게임방 REST 응답마다 `si_arena` · `si_racing` (통합 모드 `si_rooms`) 쿠키에 응답한 색을 싣는다
  (`NodeAffinityFilter`). nginx 가 쿠키 색으로 먼저 보내고, 꺼졌거나 drain 으로 새 방을 503 거절하면 다른 색(backup)으로
  넘긴다 → 돌던 방의 `me` 는 옛 색이, 새 방은 새 색이 받는다. 견본 `deploy/nginx/seoulisland-roles.conf.sample`.
- 로그인 세션은 Spring Session JDBC (모든 노드 공유). 게임방 메모리는 노드 안에만 있다.

### 노드 장애 정책

| 상황 | 결과 | 보상 |
|---|---|---|
| 배포 (drain) | 새 방은 새 색, 돌던 방은 옛 색에서 끝까지 (최대 10분) | 정상 결과 |
| drain 10분 초과 · 정상 종료 신호 | 서버가 "점검으로 판이 끝났어요" 로 닫음 (`RoomDrain`) | 참가 보상 (`RoomDrainRewards`, 멱등) |
| 프로세스 강제 종료 (OOM · kill -9) | 판 취소. 클라이언트는 20초 재접속 후 종료 안내 | 지급 안 함. 확정 전 결과는 DB 에 없음 → 중복 없음. 배틀로얄은 다음 기동 때 `BattleStore.abortPreviousRun` 이 정리 |
| main 장애 | arena · racing 판은 계속 (메모리 · tick 독립). 새 로그인 · 상점 · 섬은 멈춤 | 결과 저장은 DB 가 살아 있으면 정상 |

지갑 · 원장은 결과 저장 트랜잭션 안의 멱등 키로 한 번만 바뀐다 (기존 구조, 노드 분리로 바뀌지 않음).

### 섬 소유권 · 정상 교체 vs 강제 종료 (14번 T5 · T6)

섬은 방이 하나뿐이고 소켓 경로(`/ws/island`)에 색이 없다 → 경로로 소유자를 못 정한다. 대신 **PostgreSQL advisory lock `island:world`**
(키 `hashtextextended('island:world', 0)`, `MainJobGate` 와 같은 방식 · 별도 테이블 없음)를 쥔 main 하나만 hello 를 받는다 (`IslandOwnership`).

- 설정 `app.island.owner-lock` (env `ISLAND_OWNER_LOCK`) — **기본 `false`**: 잠금 없이 늘 owner (지금 운영 · 통합 모드 · 로컬 · 테스트 그대로).
- 켜면: main 기동 때 전용 커넥션(풀에서 하나 고정)으로 1초마다 `pg_try_advisory_lock` 을 시도 (`island-owner` 스레드, 섬 tick 아님).
  섬은 메모리 값 `owner` 만 읽는다 (섬 잠금 · tick 안 DB 없음).
- owner 가 아닌 프로세스에 온 hello → `{t:reconnect, in:1000~2000}` + 닫기 `4002 not-owner`. 화면은 백오프로 다시 붙는다 (옛 화면도 같음).
- drain 시작(`POST /api/internal/v1/drain` 또는 종료 신호): hello 그만 받기 → 섬 사용자 모두에게 `{t:reconnect, in:0~3000}` →
  보내기 줄 비우기(최대 1초) → **잠금 해제** → 새 색이 1초 안에 잡음. 해제는 reconnect 를 줄에 넣은 뒤다 (`IslandOwnerHandoverTest`).
- 잠금 커넥션이 끊기면(DB 재시작 · 망) `owner=false` + 모두에게 `reconnect`(1~3초), 다음 시도에 이 프로세스나 다른 색이 다시 잡는다.
- 메시지로는 소유권 · drain 을 못 바꾼다 (화면이 보낸 `reconnect` · `drain` · `owner` 는 무시, `IslandOwnerHandoverTest` 위조 케이스).
- 보기: `/actuator/health` 의 role `island.owner`, 내부 `drain/status` · 운영 화면 노드 표의 `islandOwner` · `islandOwnerLock`,
  지표 `island.owner{color}` (0/1, **main 노드 합 = 1**, 2 면 경보 — 잠금이 켜져 있으면 있을 수 없음. 잠금이 꺼진 채 blue/green 이 겹치면 2 가 정상).
  DB 에서: `SELECT pid, granted FROM pg_locks WHERE locktype='advisory'`.

**운영에서 켜기 (사람 · 승인, 이 MR 범위 밖)**: main `.env.runtime` 에 `ISLAND_OWNER_LOCK=true` → main 재배포 리허설(운영 사용자 없는 시간)에서
섬 이동 · 동승 안내 · `island.owner` 가 한 노드만 1 인지 확인. 배포 스크립트(`deploy/`)는 지금 그대로 써도 된다 — 새 색으로 nginx 를 돌린 뒤
옛 색에 `POST /api/internal/v1/drain` 을 부르는 순서면 된다 (그 전에는 새 색이 owner 가 아니라 섬 hello 를 1~2초 간격으로 돌려보냄 →
**nginx 전환과 drain 호출 사이가 길면 그만큼 섬 접속이 막힌다**. 전환 직후 바로 drain 을 부르는지 EC2 스크립트에서 확인 필요).
`ISLAND_RESUME_SECRET` 은 blue/green 같은 값이어야 공개 번호가 이어진다 (운영 env 확인).

| 상황 | 섬 사용자 | 동승 · 운전 교체 · 대기 요청 · 트램 | 보상 · 돈 |
|---|---|---|---|
| main 정상 배포 (drain, 잠금 켬) | drain 시작 때 0~3초 흩어 새 색으로, 알림 없음 (공개 번호 · 위치 · 차 그대로). 섬 둘이 동시에 받는 구간 없음 | 끝남 + 안내 "서버가 바뀌어서 차에서 내렸어요" (`welcome.restarted` · `boot`). 빌린 차는 각자 자기 차로 | 영향 없음 (DB) |
| main 정상 배포 (잠금 끔 = 지금) | nginx 전환 뒤 새 접속은 새 섬, 옛 접속은 옛 컨테이너 종료(`ContextClosedEvent`) 때 `reconnect` → 최대 drain 대기 동안 섬 두 개 | 같음 | 영향 없음 |
| 짧은 망 끊김 (같은 프로세스, ≤20초) | 같은 번호로 이어짐 | **유지** (T3) | 영향 없음 |
| 강제 종료 (kill -9 · OOM) | DB 커넥션이 끊겨 잠금이 풀림 → 다른 색이 떠 있으면 그쪽, 없으면 재기동한 프로세스가 잡음. 화면은 백오프(최대 15초) + 기동 시간 뒤 resume | 끝남 + 안내 | 확정 전 판은 DB 에 없음 → 중복 없음. 배낚시 진행 판은 7번 규칙(VOID + 미끼 1개 되돌림, 멱등) |

**강제 종료 뒤 이어지는 것 / 사라지는 것** (숨기지 않는다 — 화면 안내 · 이 표):

| 상태 | 강제 종료 뒤 | 근거 |
|---|---|---|
| 공개 번호 (회원) | ✅ 이어짐 | HMAC(`ISLAND_RESUME_SECRET`, blue/green 같은 값 필수) |
| 공개 번호 (손님) | ✅ `rt` 가 유효하면 | 같음 |
| 마지막 위치 | ✅ 브라우저가 hello 로 보냄, 섬 지도 안일 때만 | `Island.helloPose` |
| 내 차 (카드 · 자리) | ✅ hello `vehicle` 다시 verify, 차 자리는 hello `car` | 빌린 차(T2)는 verify 가 `not-owner` → 화면이 자기 차로 |
| 돈 · 보상 · 경험치 · 출항권 | ✅ DB, 멱등 키 | 기존 |
| 배낚시 진행 판 · 미끼 | ✅ 정리 (VOID + 미끼 되돌림 한 번) | 7번 작업 규칙 |
| 채팅 기록 | ✅ DB (`IslandChatHistory`) | 기존 |
| 동승 · 좌석 · 운전 교체 · `ride.hold` | ❌ 중단 → 안내 | 동승은 DB 에 저장하지 않음 (14번 결정 3) |
| 대기 중 동승 요청 · 거절 쿨다운 | ❌ 사라짐 | 영향 작음 |
| 트램 탑승 · NPC 동행 · 대화 hold | ❌ 중단 | NPC 는 다음 접속에서 계획표 자리로 |
| 자리 비움 💤 · 도배 막기 상태 | ❌ 초기화 | 재기동 직후 몇 초 도배 막기 없음 (감수) |

다른 프로세스로 넘어온 접속: 새 섬은 `welcome.restarted:true` (resume 인데 이 섬에 없던 사람, hello `boot` 가 이 섬과 다름) + 지표
`island.resume.cross_process`. 같은 섬에서 20초 유예가 지난 경우(boot 같음)는 아님 → 화면 문구 "연결이 오래 끊겨서" 로 구분.

### 섬 동기화 운영 지표 (14번 T8)

관리자 콘솔 운영 개요(9번 2-e)의 노드 카드 아래 **"섬 동기화"** 칸 (섬 지표가 있는 노드 = main 만) · 같은 값은 `/actuator/metrics/<이름>`.
카운터는 그 프로세스가 뜬 뒤 누적(재시작하면 0), 백분위는 Micrometer 최근 약 2분 창. 등급 · 경고는 서버(`OpsOverviewService.island`)가 정한다.
임계치 env: `OPS_ISLAND_RIDE_LAG_WARN_MS`(200) · `OPS_ISLAND_FAST_LAG_WARN_MS`(5) · `OPS_ISLAND_RESUME_RATE_WARN`(0.95) · 섬 유실 `ISLAND_LOST_MIN`(5).

| 지표 (actuator) | 운영 화면 칸 (`OpsMetrics` 필드) | 뜻 | 기준 / 경고 |
|---|---|---|---|
| `island.ride.fast.lag` (Timer) | 빠른 길 서버 지연 p95 (`islandFastLagP95Ms`) | 운전자 move 를 받은 순간 → 동승자 rc 보내기 줄에 넣은 순간 (서버 안, 소켓 스레드) | p95 ≥ 5ms → warn `ISLAND_FAST_LAG` |
| `island.ride.client.lag` (분포, ms) | 동승 화면 지연 p95 (`islandRideLagP95Ms`) | 동승자 화면이 1분마다 `{t:stat, rideLagP95}` 로 알린 값 (아래 "화면 보고") | p95 ≥ 200ms → warn `ISLAND_RIDE_LAG` |
| `tick.lag` · `tick.time{game=island}` | 섬 tick p99 (`islandTickP99Ms`) | 기존 | p99 < 20ms (전체 tick 경고는 기존 `TICK_SLOW`) |
| `island.resume` · `island.resume.expired` · `island.resume.cross_process` | 재접속 성공률 (`islandResume` · `islandResumeExpired` · `islandResumeCross`) | 유예 안 이어짐 · 같은 섬에 유예가 지나 새로 들어옴 · 다른 프로세스에서 넘어옴 | resume / (resume + expired) < 95% (표본 20 이상) → warn `ISLAND_RESUME_LOW` |
| `island.ride.ended{reason}` | 동승 끝 (`islandRideEnded` · `islandRideRestart` · `islandRideGrace`) | 끝난 동승자 수. `leave` 내림 · `driver_off` 운전자가 내려 줌/내림 · `grace` 끊긴 채 유예 지남 · `restart` 서버가 바뀜(강제 중단) · `swap_return` 넘겨받은 차를 세움 · `friend` 친구 끊기 · `seats` 그린 탈것으로 좌석 줄어듦 | `grace` · `restart` 비율 관찰 |
| `island.ride.denied{reason}` | 동승 끝 칸의 "거절" (`islandRideDenied`) | `full` · `busy` · `far` · `not-friend` · `declined` · `expired` · `gone` … | `full` · `busy` 추세 |
| `island.move.flag{reason}` · `island.move.dropped{reason}` · `island.move.warp{why}` | 이동 판정 (`islandMoveFlag` · `islandMoveDropped`) | T4 | observe 2주 값으로 enforce 결정 (사람) |
| `island.owner{color}` | 섬 유실 칸의 "섬 소유" (`islandOwner`) | T5 | 노드 합 > 1 → critical `ISLAND_TWO_OWNERS` |
| `island.lost` · `island.handoff` | 섬 유실 (`islandLost` · `islandHandoff`) | 기동 뒤 첫 hello 부터 1분 안에 다른 프로세스에서 넘어온 사람(공개 번호마다 한 번)을 hello `handoff`(옛 서버의 `reconnect` 를 받고 옴)로 나눔. 안내 없이 온 사람이 `ISLAND_LOST_MIN` 이상이고 안내 받고 온 사람보다 많으면 `island.lost` +1 (기동마다 한 번, 직전 프로세스 강제 종료 추정), 안내 받고 온 사람이 있으면 `island.handoff` +1 | `island.lost` > 0 → warn `ISLAND_LOST` (0 이 정상) |

**화면 보고 `{t:stat, rideLagP95}` (화면 값 — 믿지 않음)**: 프론트 `rideLagStat.js` 가 받은 rc 마다 "가장 빨리 온 점보다 늦은 만큼"과
화면 보간 지연(120ms) 중 큰 값 + 내 왕복 시간(시계 맞추기 RTT, 대칭 가정)을 모아 1분마다 p95 하나를 보낸다 (rc 가 20개 미만이면 안 보냄).
서버(`Island.stat`)는 **지금 동승 중(서버 판정)일 때만 · 55초에 한 번만 · 0 ~ 10초 사이 유한 숫자만** 지표에 넣고 나머지(문자열 · 음수 · 무한대 · 1e9 ·
null · 배열 · 운전자 · 걷는 사람 · 연타)는 조용히 버린다. 서버 상태는 바꾸지 않는다 (`IslandSyncMetricsTest` 위조 케이스).
hello 의 `ride`(끊기 전 동승 중) · `handoff` 힌트도 화면 값이라 지표에만 쓰고, 다른 프로세스에서 넘어온 공개 번호마다 한 번만 센다.

## 2. 예약 작업 (3단계)

`MainJobGate` — main 이 아니면 안 돌리고, main 이 둘(blue/green 겹침)이어도 PostgreSQL advisory lock(`pg_try_advisory_lock`,
키 `job:<이름>`)을 잡은 쪽만 돌린다. 못 잡으면 기다리지 않고 이번 차례를 건너뛴다. 프로세스가 죽으면 연결과 함께 잠금이 풀린다.

| 잠금 + main 전용 | main 전용 (노드 메모리 정리, 잠금 없음) | 모든 노드 (노드마다 필요) |
|---|---|---|
| loan · lottery · property-income-mail · game-season · racing-season · daily-metrics · qa-todo-report · qa-gitlab-sync · feedback-screenshot-cleanup · session-purge · vehicle-image-recovery · generation-recovery · generation-retention · npc-memories-forget · ops-monitor | NPC 약속 · 동행 · 대화 창 정리, NPC 말풍선 정리, 섬 채팅 기록 정리 | `RoomDrain.check`, `MaintenanceGate.refresh`, `SanctionCache.reloadAll`, `NoticeService.tick`, `SessionRecorder.flush/minute`, 게임 tick |

운영 확인: `SELECT objid, pid FROM pg_locks WHERE locktype = 'advisory';` 작업이 도는 동안만 보인다.

## 2-1. tick hot path 격리 (4단계)

- 끝난 판 결과 저장 · 보상(DB)은 tick 스레드가 아니라 `RoomRuntime` 의 `room-results` 실행기(2 스레드)에서 돈다.
  `RoomGame.resultPending` 이 true 인 판만 걸고, 걸려 있는 동안 같은 판을 다시 걸지 않는다. 실패하면 다음 tick 에 다시 (멱등 키 그대로).
  종료 때 남은 결과 저장을 30초까지 기다린다 (배포 · 재시작 중 확정 결과 유실 방지). 배틀로얄은 원래 `battle-persistence` 실행기.
- `TickDbGuard`: `game-tick-*` 스레드에서 DB 연결을 빌리면 `APP_REALTIME_TICK_DB_GUARD` 에 따라
  `warn`(운영 기본: 로그 1분 1회 + 지표 `realtime.tick.db_access`) · `fail`(테스트 기본: 예외) · `off`.
  운영 확인: `/actuator/metrics/realtime.tick.db_access` 가 0 이어야 한다.
- 10-31 경고(`event=tick_db_access thread=game-tick-*`) 원인: 블랙잭 · 룰렛 판 진행(1초마다 DB 조회 · 갱신)이 게임 tick 풀에 올라가 있었다.
  일반 작업 풀(`taskScheduler`)로 옮겼고, 협동 공사 정산 · 포커 칩 원장처럼 tick 이 끝낸 판의 DB 쓰기는 `OffTickWriter`
  (`game-db-writes` 한 줄 스레드, 넣은 순서대로)로 넘긴다. 회귀 테스트 `GameTickDbFieldsTest` · `OffTickWriterTest`.

## 3. 운영 이벤트 전달 (6단계)

강퇴 · 게임 금지 · 채팅 금지 · 점검 · 공지는 **DB 가 정본**이고 노드마다 주기적으로 다시 읽는다 — 알림을 놓쳐도 최종 상태가 맞는다.

- 점검 상태 `MaintenanceGate` 1초, 공지 · 점검 예고 `NoticeService` 5초.
- 제재 `SanctionCache`: 발급 · 해제한 노드(main)는 커밋 즉시, 다른 노드는 전체 다시 읽기 주기 `APP_SANCTIONS_RELOAD_MS`
  (main 60초 · arena/racing 5초 — 게임방 입장 · 채팅이 5초 안에 막힘).
- 섬 방송(공지 배너)은 섬이 main 에만 있으므로 main 이 보낸다.

## 4. 라우팅 (5단계)

- nginx 견본: [`deploy/nginx/seoulisland-roles.conf.sample`](../../deploy/nginx/seoulisland-roles.conf.sample)
- 포트 (127.0.0.1 만): main 8081/8082 · arena 8083/8084 · racing 8085/8086 (blue/green)
- 색 고정 소켓 `/ws/<색>/<게임>/` 은 게임 이름으로 역할을, 색으로 포트를 고른다. WebSocket upgrade · 3600초 timeout 은 공통 snippet.
- 운영 화면: 관리자 → 운영 상태 → "서버 노드 · 방 소유" (`GET /api/v1/admin/ops/nodes`). main 이 `APP_ROLES_PEERS`
  (예: `http://127.0.0.1:8083,http://127.0.0.1:8084,http://127.0.0.1:8085,http://127.0.0.1:8086`) 의 drain 상태를 1초 안에 모아
  노드마다 역할 · 색 · drain · 게임별 방 수 · 소유한 방 번호를 보여 준다. 꺼진 색은 "응답 없음".
- 노드별 확인: `curl -s 127.0.0.1:<포트>/actuator/health/readiness` · `/actuator/health/role` (상세는 관리자) ·
  기동 로그 `event=app_roles roles=<역할>` · 모든 지표에 `role` 태그 (`management.metrics.tags.role`).

## 5. 자원 상한 (5단계)

EC2 4 vCPU · 16GB. PostgreSQL · nginx · LiveKit · 배포 작업(이미지 빌드) 여유를 남긴다.

| 컨테이너 | `--cpus` | `--memory` | heap (`-Xms=-Xmx`) | DB 풀 max / min-idle | tick 스레드 |
|---|---:|---:|---:|---:|---:|
| main | 2.0 | 4g | 2560m | 20 / 10 | 6 |
| arena | 1.25 | 2g | 1280m | 8 / 4 | 6 |
| racing | 0.75 | 1.5g | 1024m | 6 / 3 | 4 |
| 합계 (평상시) | 4.0 (상한 · 보장 아님) | 7.5g | | 34 | |
| 배포 중 최대 (main 두 벌) | 6.0 상한 | 11.5g | | 54 | |

- 메모리: 배포 중 최대 11.5g + PostgreSQL(shared_buffers 등 ~2g) + nginx · LiveKit · OS ≈ 15g 미만. 역할은 하나씩만 배포한다.
- DB 연결: 평상시 34, 배포 중 최대 54 + 관리 · 마이그레이션 · psql 여유 10 → **64 / max_connections 100** (안전 범위 80 이하).
- `--cpus` 는 상한이라 합이 4를 넘어도 되지만, 한 컨테이너가 100% 를 써도 다른 컨테이너 몫을 침범하지 않게 하는 것이 목적이다.
- 숫자는 시작값이다. EC2 측정(8장) 결과로 다시 정한다.

## 6. 잘못된 노드 요청

`RoleRouteFilter` (`/api/*`, `/ws/*`): 이 노드가 맡지 않은 역할의 경로면 처리하지 않고
`421 Misdirected Request` + 헤더 `X-App-Role-Owner: <역할>` + `{"code":"WRONG_NODE"}`. 통합 모드에서는 꺼져 있다.
`/api/internal/**`(drain) · `/actuator/**` 는 노드마다 각자라 거르지 않는다. nginx 설정 실수로 방이 엉뚱한 노드에 생기는 것을 막는다.

## 7. 배포 · 롤백 (7단계)

견본: [`deploy/roles/seoulisland-activate-role.sh.sample`](../../deploy/roles/seoulisland-activate-role.sh.sample)

1. 순서: `racing → arena → main`, 한 번에 한 역할.
2. 각 역할: 새 색 기동(`APP_ROLES=<역할>`) → readiness + 기동 로그로 역할 확인 → 그 역할 upstream 만 새 색 → 옛 색 drain(새 방 거절,
   돌던 방은 `/ws/<옛 색>/...` 로 끝까지) → 방 0 또는 11분 → 옛 색 종료.
3. main 재배포 중 arena · racing 컨테이너는 건드리지 않는다 → 돌던 판 유지.
   배틀로얄도 drain 에 참여한다: 새 방 · 매칭 · 연습 · 새 참가는 503 `ROOMS_DRAINING`, 입장 응답 `ws` 가 `/ws/<색>/battle/{방}` (색 고정 재접속).
4. 실패: readiness 실패면 전환 전에 멈춘다(옛 색 그대로). 전환 뒤 문제면 같은 스크립트를 직전 태그로 다시 실행.

### 통합 모드로 되돌리기 (한 번에)

1. nginx upstream `seoulisland_arena` · `seoulisland_racing` 을 main 의 켜진 색 포트로 → `nginx -t && systemctl reload nginx`
2. main 컨테이너가 `APP_ROLES` 없이 떠 있으면 끝 (통합 모드 = 모든 게임방 Bean 이 main 에 있음). main 을 `APP_ROLES=main` 으로
   띄웠었다면 기존 `seoulisland-activate.sh` (APP_ROLES 없음)로 main 을 한 번 재배포한다.
3. arena · racing 컨테이너 drain 후 종료.

## 8. 남은 일 (EC2 · 운영 승인 필요)

운영 EC2 지금 모습: main 은 **통합 모드**(`APP_ROLES` 없음, 기존 `seoulisland-activate.sh`), arena · racing 은 `seoulisland-activate-role.sh`.

- [x] 분리 vs 통합 같은 조건 비교 (섬 40 + 방 6, 30분) — 둘 다 기준 안, 처리량 차이 없음
- [x] EC2 nginx · 업스트림 · 역할별 컨테이너 실제 적용 (racing → arena 순, 2026-10-31)
- [x] arena · racing 장애 주입 (racing CPU 100% · kill, arena 10초 멈춤 ×3) — 다른 노드 tick p99 변화 ≤ 1ms
- [x] 노드별 배포 · drain · 통합 모드 롤백 · 복구 리허설
- [x] `seoulisland-deploy.sh` 역할 노드 배포 연결 — 바뀐 파일로 섬 · 미니게임 · 레이싱 중 필요한 서버만 (결과 문서 표)
- [x] main `.env.runtime` 에 `APP_ROLES_PEERS` (docker 네트워크 컨테이너 이름)
- [x] 운영 대시보드에 노드별 역할 · 방 소유 상태 패널
- [ ] 섬 소유권 잠금 운영 켜기 (`ISLAND_OWNER_LOCK=true`, 14번 T5): main 배포 리허설 · `island.owner` 노드 합 1 확인 · `docker kill` 강제 종료 리허설 (사람 · 승인)
