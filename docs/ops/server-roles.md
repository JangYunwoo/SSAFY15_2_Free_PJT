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
