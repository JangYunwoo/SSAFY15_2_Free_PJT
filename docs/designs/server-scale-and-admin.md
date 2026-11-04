# 서울섬 서버 다듬기 · 관리자 — 접속 안정 · 동기화 줄이기 · 미니게임 정리 · 부하 테스트 · 관리자

> 2026-10-24 설계. 코드 조사(실시간 · 미니게임 · 관리자 세 갈래) 위에 썼다.
> 관련: [관리자 콘솔](admin-console.md) · [서버 부하테스트 TODO](../perf/서버부하테스트-todo.md) · [부하 테스트](../perf/LOAD_TEST.md) · [NPC 자리 측정](../ops/npc-capacity-desk.md) · [환경 · 배포](../infra/03-environments-and-release.md)

## 0. 한 줄 요약

가만히 있는 사람이 "집에 갔어요 → 놀러 왔어요"로 튀는 것부터 막고(접속 안정), 관리자가 버그 신고 · 플레이어 신고 · 보상 · 채팅 금지를 한 화면에서 빠르게 하게 만든다.
그다음 섬 동기화를 **거리로 거르고 작은 숫자로 줄이고**(네트워크 양자화), 미니게임 방 코드를 하나로 모아 **배포해도 판이 안 끊기고 점수를 서버가 검증**하게 한다.
AI 모델 양자화는 노트북 GPU(6GB)에서도 빠르게 대답하는 판을 찾는다. **동시 접속 100명** 부하 테스트로 전후를 숫자로 비교하고, 그 숫자를 보고 서버를 나눌지 정한다.

> **2026-10-25 S12 로 S0 ~ S12 끝 (로컬).** 100명 기준 E-4 아홉 항목 모두 통과 — 섬 송신 8.97 → 0.21MB/s, 느린 접속 5명이 섬을 95초 멈추던 것 → 0ms, 유령 퇴장 · 입장 200 → 0.
> 섬 정원 기본값 50 → **100**, 서버 나누기(D-5)는 필요 없음. 운영(EC2) 측정과 운영 설정은 아래 S12 의 "EC2 측정 계획" · "남은 일 (사람)".

## 1. 2026-10-24 결정

| # | 결정 | 메모 |
|---|---|---|
| D1 | **양자화는 둘 다**: 네트워크(섬 동기화 데이터) + AI 모델(NPC LLM) | B장 · C장 |
| D2 | **미니게임은 코드부터 정리**: 공통 방 코드 · 배포에도 안 끊기는 판 · 점수 검증. 프로세스 분리는 부하 테스트 숫자가 필요하다고 할 때만 | D장 |
| D3 | **부하 테스트 목표 동시 접속 100명** (지금 섬 최대 인원 설정 50) | E장 |
| D4 | **관리자는 QA · 버그 신고 · DB 빠른 접근(보상 · 채팅 금지 등) · 그 밖의 관리자 기능 대부분** | F장. 이미 있는 [관리자 콘솔](admin-console.md) 설계를 이어 쓴다 |

## 2. 원칙

1. **사람이 느끼는 문제부터.** 유령 퇴장 알림 → 관리자 → 네트워크 → 미니게임 → 모델 순. 각 단계는 혼자서도 배포 가치가 있게.
2. **재기 전에 고치지 않는다.** 0단계에서 지금 숫자(기준)를 남기고, 바꿀 때마다 같은 시나리오로 다시 잰다.
3. **비싼 구조는 숫자가 부를 때만.** Redis · Kafka · 게임 서버 분리는 E장 합격 기준을 못 넘을 때 검토한다 ([TODO](../perf/서버부하테스트-todo.md) 원칙과 같음). **EC2 추가 비용 0**.
4. **관리자 쓰기는 늘 기록과 함께.** 모든 쓰기는 원장(ledger) · `admin_actions` 감사 로그 · 멱등 키를 한 트랜잭션에. DB 를 직접 고치는 화면은 만들지 않는다 (읽기만, F-4).
5. **옛 클라이언트도 산다.** 프로토콜을 바꿀 때는 `hello` 에 버전을 실어 서버가 두 형식을 같이 받는다 (배포 사이 몇 분 섞임).

## 3. 지금 상태 (조사, 2026-10-24)

### 3-1. 실시간 (섬)

| 항목 | 지금 | 근거 |
|---|---|---|
| 연결 | 순수 Spring WebSocket `/ws/island` 하나 (STOMP 없음). 텍스트 8KB 제한 | `IslandConfig.java:26` · `IslandSocketHandler.java:27` |
| 세션 | `Island` 싱글턴 하나, `LinkedHashMap` + 모든 메서드 `synchronized` | `Island.java:60` |
| 보내기 한도 | `ConcurrentWebSocketSessionDecorator(2초, 256KB)` — 넘으면 ~~세션을 닫음~~ **세션은 그대로 두고 그 뒤로 보내기만 멈춤** (S0 확인). 한도는 다른 스레드가 동시에 보낼 때만 검사돼, tick 스레드가 직접 막히면 Tomcat 블로킹 보내기 제한(20초)까지 기다림 | `Island.java:114` · [S0 측정](../perf/results/S0-baseline-2026-10-24.md) D |
| 살아 있음 확인 | WS ping/pong 없음. 클라 `setInterval(100ms)` 이 움직일 때만 `move`, 아니면 2초마다 keepalive. 서버는 **30초 무소식이면 닫음**(5초마다 sweep), 기다려 주는 시간 없음 | `net.js:31,55,97-108` · `Island.java:58` |
| 다시 붙기 | 1·2·4…15초 backoff, 다시 `hello` → **새 번호 `"r"+seq`** | `net.js:76-93` · `Island.java:115` |
| 입장 · 퇴장 알림 | 서버 `join`/`leave` 즉시 방송 → 화면 즉시 토스트 "놀러 왔어요 / 집에 갔어요" (디바운스 없음) | `engine.js:398-399` · `Island.java:123-134` |
| 탭 숨김 | 네트워크 코드에 `visibilitychange` 없음 | — |
| 위치 동기화 | JSON `{t:'move',x,y,z,yaw,a,pl,car}` 소수 2자리, 최대 10Hz. 서버 `tick()` 100ms 마다 바뀐 사람만 모아 **섬 전체에** `{"t":"state","ps":[…]}` (받는 사람마다 따로 직렬화) | `net.js:103` · `Island.java` tick |
| 거리 거르기 · 압축 | 없음 (장소 `pl` 은 화면에서만 거름). 바이너리 · 압축 없음 | — |
| 송신량 | 50명이 다 움직이면 ≈ 50 × 130B × 49 × 10Hz ≈ **3MB/s** | — |
| (S1 뒤) | ping/pong · 유예 20초 · 고정 공개 번호 · 접속마다 보낼 줄(tick 은 소켓을 기다리지 않음) — 아래 "S1 결과" | `IslandOutbox` · `IslandIds` |
| 스레드 | 섬 · 카트 · 축구 · 서바이벌 · 협동 · 포커 · 룰렛 tick 이 전부 `@Scheduled`, 풀 크기 4 (`SCHEDULING_POOL_SIZE`, S0 확인 — "기본 1" 은 옛 정보) · tick 안에서 동기 전송 | `application.yml` · [TODO](../perf/서버부하테스트-todo.md) |
| 정원 | `app.island.max-players` 50 (S12 뒤 **100**), 넘으면 `full` | `Island.java:83` |
| 배포 | blue/green 컨테이너(8081/8082) 전환 때 소켓이 모두 끊김 → **모두 퇴장 · 입장** | 운영 `seoulisland-activate.sh` |
| 운영 서버 | EC2 4 vCPU · 15GB, Postgres · 객체 저장소 같은 PC | 2026-10-24 확인 |

**유령 퇴장 · 입장 원인 (가능성 순)**
1. **탭이 뒤로 가면 브라우저가 타이머를 늦춤** (Chrome 은 숨긴 지 5분 뒤 1분에 한 번, 휴대폰은 멈춤) → keepalive 가 안 감 → 서버 30초 sweep 이 닫음 → 다른 사람에게 "집에 갔어요" → 탭이 깨면 새 번호로 다시 들어와 "놀러 왔어요".
2. **보내기 2초 한도**: 잠깐 멈춘 클라이언트(백그라운드 · 약한 모바일 망)에 보내기가 2초 넘게 막히면 세션을 닫음.
3. **프록시 유휴 시간**: 앱 nginx 설정이 저장소에 없음. `/ws/` 에 `proxy_read_timeout` 이 없으면 기본 60초 → 1과 같은 고리. (S1 에서 운영 설정 확인)
4. 배포 전환 · 다른 탭 접속(`duplicate`).

### 3-2. 미니게임

| 종류 | 방식 | 상태 | 결과 · 보상 |
|---|---|---|---|
| 섬 미니게임 22개 | 혼자 · 화면만 | 없음 | **화면이 점수와 코인을 보냄** (`RecordService.submit`, 한 판 2,000 상한만, 하루 상한 없음) |
| 축구 · 오리배 · 서바이벌 | WS 20Hz, 서버 판정 | JVM 메모리 | 서버 판정 (오리배 · 서바이벌은 서버 보상) |
| 레이싱 방 | WS 20Hz | 메모리 (시즌 · 순위는 DB) | 서버 |
| 카트 방 | WS 10Hz | 메모리 | — |
| 카트 혼자(면허) | REST 티켓 | DB | **서버 시계로 완주 시간 검증** (가장 좋은 예, `KartRaceService.java:134-140`) |
| F1 그랑프리 | WebRTC P2P, 방장 브라우저가 호스트 | DB 는 기록만 | **방장이 보낸 랩타임을 그대로** 저장 |
| 포커 · 룰렛 | REST 폴링 1초 | 메모리, **칩도 메모리** (재시작 시 사라짐) | 서버 |

- 다섯 개 멀티 게임이 `rooms + membership + connections` · `attach/detach/receive` · 4009 "다른 창에서 접속했어요" 를 **각자 복사**해 씀. 화면 쪽 소켓 코드도 4벌.
- 방이 JVM 메모리에 있어 **배포하면 진행 중인 판이 끝남** (`docs/infra/03-environments-and-release.md:147`).
- 미니게임 중에도 섬 소켓은 그대로 붙어 있다 (장소 `pl` 만 바뀜).

### 3-3. 관리자

| 상태 | 무엇 |
|---|---|
| 됨 | GitLab 관리자 로그인 · AdminGuard · 유저 검색/상세 · 본인 확인 열람(감사) · 코인 조정(멱등) · 감사 로그 · 공지 · 점검 · 제재(WARNING · CHAT_MUTE · GAME_BAN) · 운영 상태(worker · 큐) · 생성 퍼널 · NPC 탭(통계 · 릴레이 · 대사 신고) · 세션 기록(`play_sessions`) |
| 반쯤 | 플레이어 신고(`player_reports` 표만 있고 API · 화면 없음) · API 는 있는데 화면 없는 것(디자인 심사 · 콘텐츠 신고 · 레이스 시즌) |
| 없음 | 버그 · QA 신고(티켓) · 대시보드(CCU · DAU) · 보상 캠페인 · 자산 회수 · 그린 차/그림 숨기기 · 관리자 화면 테스트 |
| S2 에서 됨 | 유저 한 화면(지금 · 지갑 50줄 · 세션 20 · 기록 · 오늘 게임 보상 · 신고 수 · 자산) · 우편 보내기(벨 첨부) · 섬에서 내보내기 · 닉네임 초기화 · 주민 별명 초기화 · 감사 로그 필터 · 점검 빨간 배너 |

## A. 접속 안정 — 유령 퇴장 · 입장 없애기

### A-1. 서버가 브라우저에 직접 ping

- 서버 sweep(5초)이 **WS ping 프레임**을 15초마다 보낸다. pong 은 브라우저 네트워크 층이 자동으로 답하므로 **탭이 뒤에 있어도 타이머와 상관없이 온다.**
- `IslandSocketHandler.handlePongMessage` 에서 `lastSeen` 갱신. 무소식 판정은 "메시지도 pong 도 없음 45초"로 (30 → 45).
- 클라 keepalive(2초)는 그대로 두되, 서버는 이제 그것에 기대지 않는다.

### A-2. 퇴장 유예 · 같은 번호로 이어 붙기 (resume)

- 소켓이 닫혀도 **바로 `leave` 를 방송하지 않는다.** 주민(Resident)을 `away` 상태로 **20초** 남긴다 (`app.island.leave-grace`). 그 사이 다른 사람 화면엔 그 자리에 그대로 서 있다 (움직임만 멈춤).
- 20초 안에 같은 사람이 다시 `hello` 하면 **같은 공개 번호**로 이어 붙고 `join` 을 방송하지 않는다. 20초가 지나면 그때 `leave`.
- **공개 번호를 프로세스와 무관하게**: `"r"+seq` 대신
  - 회원: `"m" + base36(HMAC(서버 비밀, playerId))[:10]` (매번 같음)
  - 손님: 첫 `welcome` 때 서버가 준 `resumeToken` (HMAC 서명: 공개 번호 · guestKey · 만료 1시간) 을 `sessionStorage` 에 두고 다시 붙을 때 `hello` 에 실음
- 서명 비밀은 환경 변수(`ISLAND_RESUME_SECRET`) — blue/green 두 프로세스가 같은 값을 쓰므로 **배포 전환 뒤에도 같은 번호**로 이어 붙는다 (A-5).
- 같은 회원의 다른 탭(`duplicate`) 규칙은 그대로: 새 탭이 이기고 옛 탭은 4009.

### A-3. 탭 숨김 · 자리 비움

- 클라 `visibilitychange`: 숨김 → 마지막 자세를 한 번 보내고 보내기 멈춤 · **3분** 넘게 숨어 있으면 `{t:'away',on:true}` (`AWAY_AFTER_MS`, 자동이동을 기다리며 잠깐 다른 창을 봐도 바로 졸지 않게) / 보임 → (자리 비움을 보냈으면) `{t:'away',on:false}` · 즉시 자세 한 번.
- 지도 자동이동(걷기 · 차 · 배) 중엔 탭이 숨어도 워커 박자(30Hz)로 섬을 그리지 않고 움직이며 자세를 계속 보냄 · 그동안은 자리 비움을 재지 않고 끝난 뒤부터 3분 (`engine.js` hiddenStep · `net.setBackground`). 창 포커스만 잃었을 땐 직접 조작만 막고 자동이동은 계속 (`navigationControls`).
- 다른 사람 화면: 머리 위 💤 (자리 비움). 퇴장 알림 없음.
- 자리 비움이 **10분** 넘으면 (숨긴 지 13분) 서버가 자리 비움 주민을 정리하고 그때 조용히 퇴장 (토스트 없이 목록에서만 사라짐). 정원 계산엔 자리 비움도 포함.

### A-4. 알림 규칙

| 상황 | 지금 | 바뀐 뒤 |
|---|---|---|
| 처음 들어옴 | 즉시 "놀러 왔어요" | 같음. 단 3초 안에 여럿이면 묶음 "도윤님 외 2명이 놀러 왔어요" |
| 잠깐 끊겼다 이어 붙음 (20초 안) | 퇴장 + 입장 | **알림 없음** |
| 탭 숨김 | (30초 뒤 퇴장) | 💤 만, 알림 없음 |
| 진짜 나감 (bye · 20초 넘음) | 즉시 "집에 갔어요" | 유예 끝에 "집에 갔어요" (`bye` 로 직접 나가면 즉시) |
| 배포 전환 | 모두 퇴장 · 입장 | 알림 없음 (A-5) |
| 내 연결이 끊김 | "서버와 연결이 끊겼어요…" 즉시 | 3초 넘게 못 붙을 때만 표시 |

### A-5. 배포 전환 때

- 옛 프로세스가 종료 신호를 받으면 섬에 `{t:'reconnect', in: 0~3000ms 무작위}` 를 보내고 몇 초 기다린다 (전원 동시 재접속 폭주 방지).
- 클라는 그 시간 뒤 조용히 다시 붙는다 (새 프로세스, 같은 번호 — A-2). 토스트 없음.
- 새 프로세스엔 이전 위치가 없으므로 `hello` 에 마지막 자세를 같이 싣는다 (서버는 지도 안 · 걸을 수 있는 곳인지만 확인).

### A-6. 느린 클라이언트

- 2초 한도로 **닫는 대신**, 세션마다 보낼 줄에서 `state` 는 **가장 최신 하나만 남기고 덮어씀**(위치는 최신만 의미 있음). 채팅 · 알림 같은 사건 메시지는 줄 길이 200개까지, 넘으면 그때 닫음.
- 실제 전송은 tick 스레드가 아니라 세션별 보내기 작업자에서 (B-5 와 같이).

### A-7. 프록시

- 운영 nginx `/ws/` 블록에 `proxy_read_timeout 3600s` · `proxy_send_timeout 3600s` 확인/추가 (설정 파일이 저장소에 없음 → `deploy/nginx/` 로 가져와 버전 관리하는 것도 이 단계에서).
- **S1 결과: 운영은 건드리지 않았다. 사람이 EC2 에서 할 일** (견본: [`deploy/nginx/seoulisland-ws.conf.sample`](../../deploy/nginx/seoulisland-ws.conf.sample)).
  서버가 이제 15초마다 ping 을 보내므로 기본 60초로도 끊기지는 않지만, 서버가 바쁠 때 nginx 가 먼저 끊지 않게 늘린다.

```nginx
# 기존 location /ws/ { ... } 안. proxy_pass(지금 켜진 색 8081/8082)는 그대로 두고 빠진 줄만 더한다
proxy_http_version 1.1;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";
proxy_read_timeout 3600s;
proxy_send_timeout 3600s;
```

```bash
# 확인 → 고친 뒤 적용 (reload 는 열린 접속을 끊지 않음)
sudo nginx -T 2>/dev/null | grep -n -A14 'location /ws/' | grep -E 'proxy_(read|send)_timeout|Upgrade'
sudo nginx -t && sudo systemctl reload nginx
# 같이: 두 색(blue/green) 컨테이너 환경에 같은 ISLAND_RESUME_SECRET 을 넣는다 (없으면 배포 뒤 번호가 바뀌어 입장 알림이 다시 생김)
```

### A-8. 끝 기준

- 봇 테스트(E장 시나리오 F): 봇 20명 중 10명이 **60초 동안 아무것도 안 보냄**(백그라운드 흉내) → 서버가 닫는 수 0 · 퇴장 방송 0.
- 소켓을 강제로 끊고 5초 뒤 다시 붙음 → 다른 사람에게 입장 · 퇴장 0, 같은 공개 번호.
- 배포 전환(로컬에서 프로세스 둘) → 입장 · 퇴장 알림 0, 끊김 표시 0.
- 지표: `island.close{reason}` · `island.resume` · `island.away` 카운터.

## B. 네트워크 줄이기 (섬 동기화 양자화)

목표: 100명 · 전원 이동에서 **서버 송신 1MB/s 미만** (지금 방식이면 100 × 130B × 99 × 10 ≈ 12.9MB/s).

### B-1. 거리로 거르기 (관심 영역)

- 서버가 주민을 **격자 칸**(64m)에 넣고, 받는 사람 주변 칸만 본다.
  - 가까움(≤ 80m): 10Hz
  - 중간(80~200m): 2Hz (5 tick 에 한 번)
  - 멂(> 200m): 위치 안 보냄. 대신 접속자 목록(이름 · 공개 번호)은 그대로 — 미니맵 · 친구 목록용으로 5초마다 가벼운 `roster` 한 번
- 같은 실내 `pl`(집 · 가게 · `race:` · `space:`)이면 그 안 사람끼리만.
- 거리 값은 설정(`app.island.aoi-near` · `aoi-far`)으로 두고 E장에서 조정.

### B-2. 작은 숫자로 (양자화) · 바이너리 프레임

- `hello` 에 `v:2` 를 실은 클라이언트에게만 `state` 를 **바이너리 WS 프레임**으로 보낸다 (옛 클라이언트는 JSON 그대로).
- 주민 하나 (움직일 때):

| 칸 | 크기 | 양자화 |
|---|---|---|
| 짧은 번호 | 2B | 공개 번호 → 섬 안 짧은 번호 (`roster` 로 매핑) |
| x · z | 2B · 2B | int16 · **0.02m 단위 → ±655m** (S0 측정 아래) |
| y | 1B | 0.25m 단위 · 기준 −8m → −8 ~ 55.75m. 넘으면 255 = "범위 밖" 표시 후 그 주민만 int16(0.01m) 로 |
| yaw | 1B | 256단계 (1.4°) |
| 동작 `a` | 1B | 표 번호 |
| 표시 비트 | 1B | 차 탐 · 자리 비움 · 장소 바뀜 |
| 차 (탔을 때만) | +5B | x · z int16, heading 1B |

  → 주민 하나 **9~14B** (지금 JSON ≈ 130B).

**섬 좌표 범위 (S0, 2026-10-24 코드 조사 · 1 단위 = 1m)**

| 곳 | x | z | y | 근거 |
|---|---|---|---|---|
| 지도 격자 전체 (바다 포함) | −198 ~ 306 | −165 ~ 189 | — | `mapConst.js` (`WORLD_SCALE` 1.5, `NX` 504 · `NZ` 354, `HX` 198 · `HZ` 165) |
| 서울 본섬 · 언덕 | 약 −160 ~ 160 | 약 −165 ~ 170 | 0 ~ 5 (`PEAK_MAX` 5, 남산 3.4) | `seoulData.js` · `terrainHeight.js` |
| 강원 섬 · 카지노 | 255 ± 40 | −93 ± 36 | 0 ~ 수 m | `seoulMap.js` · `gangwonCasino.js` |
| 농장 섬 | 255 ± 30 | 60 ± 27 | 0 ~ ? | `farmIsland.js` |
| 실내 (`shop:` · `space:` · 카지노 · 농장 탑) | 실내 장면 자체 좌표 (원점 근처, ±22) | ±16 | 농장 탑 층당 5.2m | `engine.js` · `casinoInterior.js` · `farmTowerInterior.js` |

- 합계: **x −198 ~ 306, z −165 ~ 189, y 약 −1 ~ 10 (실내 층은 더 높을 수 있음)**. 여유를 두고 x · z ±400 을 덮으면 된다 → int16 · 0.02m(±655m). 0.01m(±327m)은 x 306 에 너무 빠듯.
- 실내는 먼 좌표로 순간 이동하지 않고 **자기 장면의 원점 근처 좌표**를 그대로 보낸다 → 섬 좌표와 겹치므로 받는 쪽은 `pl` 로 구분해야 한다 (지금도 그렇게 함).
- 확인 못 한 것: 농장 탑 · 집 엘리베이터 최고 층, 점프 높이(3m 미만 가정), 다리 · 관광 경로 높이. 그래서 y 는 1B + 범위 밖 표시로 둔다.
- 장소 `pl` · 생김새 · 이름처럼 드물게 바뀌는 것은 지금처럼 JSON 사건 메시지로.
- 클라이언트 보내기(`move`)도 v2 면 바이너리 12B.
- 화면은 지금처럼 보간(interpolation)하므로 양자화 오차는 안 보인다 (1.4° · 0.1m).

### B-3. 바뀐 것만

- 지금도 가만히 있는 사람은 안 보냄. 더해서 **같은 값이면 칸을 생략**(표시 비트로 x·z 만 / yaw 만).

### B-4. 압축

- permessage-deflate 는 바이너리 v2 와 겹쳐 이득이 작고 CPU 를 쓴다 → **켜지 않는다.** 대신 E장에서 JSON(v1) 상태로 한 번만 재 본다 (참고값).

### B-5. tick 스레드

- `spring.task.scheduling.pool.size` 를 게임 수 + 2 로 (섬 · 카트 · 축구 · 서바이벌 · 오리배 · 레이싱 · 협동 · 포커/룰렛).
- 섬 tick 은 **계산만** 하고 보내기는 세션별 보내기 작업자(가상 스레드 실행기)로 넘김 (A-6).
- `Island` 의 큰 `synchronized` 는 이번엔 유지하되, tick 안에서 소켓 I/O 를 빼는 것만으로 잠금 시간이 짧아진다. 잠금 쪼개기는 E장 숫자가 부를 때만.

### B-6. 끝 기준

- E장 시나리오 A(100명 · 전원 이동)에서 서버 송신 1MB/s 미만 · 섬 tick 지연 p99 150ms 미만.
- 옛 클라이언트(v1)와 새 클라이언트(v2)가 한 섬에서 서로 보임 (테스트).
- 두 브라우저에서 움직임이 지금과 같이 부드러움 (★ 화면 확인).

## C. AI 모델 양자화 (NPC LLM)

### C-1. 지금

- 모델 `kanana-1.5-8b-instruct` **Q4_K_M** (4.9GB). 데스크탑 RTX 4060 8GB: 글 대답 10명 동시 느린 10% 2.8초 ([측정](../ops/npc-capacity-desk.md)).
- 노트북 RTX 4050 6GB: 다 안 들어가 25% CPU → 평균 4.7초 (보조로만 씀, 2026-10-24).
- 병목은 목소리(CPU MeloTTS)였고, 쉬는 모드 노트 대답은 미리 만든 목소리로 이미 해결 (5,025개).

### C-2. 후보

| 후보 | 크기(대략) | 기대 |
|---|---|---|
| Q4_K_M (지금) | 4.9GB | 기준 |
| Q4_K_S | 4.7GB | 약간 작음, 품질 거의 같음 |
| Q3_K_M | 4.0GB | 6GB GPU 에 다 올라감 → 노트북 속도 크게 개선 기대 · 한국어 말투 품질 확인 필요 |
| IQ3_M | 3.8GB | 위와 비슷, 속도는 GPU 따라 다름 |
| KV 캐시 q8_0 (+ flash attention) | VRAM 수백 MB 절약 | Ollama `OLLAMA_KV_CACHE_TYPE=q8_0` · `OLLAMA_FLASH_ATTENTION=1`. 동시 대화 자리 수를 늘림 |
| `num_ctx` 4096 → 3072 | KV 절약 | 프롬프트 길이 실측 후 (성격 글 + 예시 4개 + 기억) |

### C-3. 평가 방법 (같은 잣대)

- 품질: `NpcEvalTest` 세계관(meta 100) · 김싸피 진단(kim) · 확인(kim-holdout) · 새 14명 한 바퀴. 기준 — 세계관 깨짐 0 · 화남 ≤ 5/100 · 말투(사람 눈 20개 표본, 지금 판과 블라인드 비교)
- 속도: `tools/npc-load-test.py` 1 · 3 · 5 · 8 명, 데스크탑과 노트북 각각 — 느린 10% ≤ 3초
- 결과는 `docs/ops/npc-quant-<날짜>.md` 표로.

### C-4. 릴레이마다 다른 판 쓰기

- 지금은 서버가 정한 모델 이름을 릴레이가 그대로 Ollama 에 부른다 (`relay.py:149`).
- 바꿈: 서버는 **모델 계열**(`kanana-1.5-8b`)만 보내고, 릴레이가 자기 `.env` 의 `NPC_RELAY_MODEL`(예: 노트북은 Q3_K_M, 데스크탑은 Q4_K_M)을 쓴다. 비어 있으면 지금처럼 서버 이름.
- 릴레이가 연결할 때 실제 판 이름을 알려 관리자 NPC 탭에 보이게.
- kanana 템플릿 문제(Ollama 0.40, 9단계 `kanana.Modelfile`)는 새 판에도 같은 Modelfile 로 적용.

### C-5. 끝 기준

- 노트북에서 고른 판이 GPU 100% 에 올라가고 느린 10% ≤ 3초 · 품질 기준 통과 → 노트북을 보조에서 정식(`NPC_RELAY_BACKUP=false`)으로.
- 데스크탑은 품질이 떨어지면 지금 판 유지 (판 선택은 PC 마다).

## D. 미니게임 정리 (코드부터)

### D-1. 공통 방 뼈대 `RoomHub` (S7 에서 됨)

- 서버 `game/room/` 에 공통 뼈대:
  - `RoomHub<R extends Room>`: 방 만들기 · 들어가기 · 나가기 · 다른 창 접속(4009) · **다시 붙기 20초** · 정원 · 방 수 상한
  - 연결 관리: 세션 ↔ (방, 플레이어), 보내기 줄(A-6 와 같은 최신-하나 덮어쓰기)
  - tick: 게임마다 자기 주기로 (B-5 실행기), 방마다 예외 격리 (한 방 오류가 다른 방을 안 멈춤)
  - 지표: `room.count{game}` · `room.tick.lag{game}` · `room.players{game}`
- 게임은 규칙만 구현: `onInput` · `tick(dt)` · `snapshot()` · `result()`.
- 화면 `frontend/src/net/RoomSocket.js` 하나: 주소 만들기 · 다시 붙기(backoff · 재입장 토큰) · 4009 처리 · 버전.
- 옮기는 순서: **축구 → 오리배 → 서바이벌 → 카트 → 레이싱** (한 MR 에 하나씩, 각자 기존 테스트 통과 + 두 브라우저 한 판).

### D-2. 배포해도 판이 안 끊기게 (drain)

- 방 입장 응답(로비 API)이 **인스턴스가 박힌 소켓 주소**를 준다: `/ws/blue/soccer/{room}` 처럼.
- nginx: `/ws/blue/` → 8081, `/ws/green/` → 8082 (고정). 새 방은 늘 "지금 켜진 색"에서 만든다.
- 배포 순서(활성화 스크립트):
  1. 새 색 기동 · 준비 확인 → nginx 기본(로비 · 섬)을 새 색으로
  2. 옛 색은 **drain**: 새 방 거절, 진행 중인 방은 끝까지 (최대 10분, `app.rooms.drain-max`)
  3. 옛 색의 방이 0 이거나 시간이 다 되면 옛 컨테이너 종료. 시간이 다 된 방은 "점검으로 판이 끝났어요" + 참가 보상(판 수만큼 기본 코인, 멱등)
- 섬 소켓은 A-5 처럼 조용히 새 색으로 (섬은 drain 하지 않음).

**S8 에서 앱 쪽은 됨.** 운영에 넣는 것은 사람이 (아래 순서 그대로, 각 단계 뒤에도 지금처럼 동작한다):

1. **nginx 색 고정 location** — `deploy/nginx/seoulisland-color-ws.conf.sample` 의 `location /ws/blue/`(→ 8081) · `location /ws/green/`(→ 8082) 두 블록을
   `/etc/nginx/sites-enabled/default` 와 `/etc/nginx/sites-enabled/jngbnmn.com` 의 `server { }` 안, 기존 `location /ws/` 옆에 붙여 넣는다.
   ```bash
   sudo cp /etc/nginx/sites-enabled/default /etc/nginx/sites-enabled/default.bak-s8
   sudo cp /etc/nginx/sites-enabled/jngbnmn.com /etc/nginx/sites-enabled/jngbnmn.com.bak-s8
   sudoedit /etc/nginx/sites-enabled/default            # 두 location 붙여 넣기
   sudoedit /etc/nginx/sites-enabled/jngbnmn.com        # 같은 두 location
   sudo nginx -t && sudo systemctl reload nginx          # reload 는 열린 접속을 안 끊음
   sudo nginx -T 2>/dev/null | grep -c 'location /ws/blue/'   # 2 (파일 둘)
   ```
2. **컨테이너마다 색** — 활성화 스크립트의 `docker run` 에 `-e APP_INSTANCE_COLOR=blue`(8081 컨테이너) / `-e APP_INSTANCE_COLOR=green`(8082). 공통 env 파일에 넣으면 안 됨(색이 같아짐).
   다음 배포부터 방 입장 응답이 `ws: "/ws/<색>/soccer/{방}"` 를 준다. 1번 없이 2번만 해도 `/ws/` location 이 기본 색으로 보내 지금처럼 동작.
3. **활성화 스크립트에 drain** — `deploy/activate-drain.sh.sample` 의 ★ 단계를 `/usr/local/bin/seoulisland-activate.sh` 에 옮긴다:
   새 색 기동 → readiness → upstream 전환 · reload → `curl -X POST -H "X-Worker-Id: …" -H "X-Worker-Secret: …" http://127.0.0.1:<옛 포트>/api/internal/v1/drain`
   → `GET …/api/internal/v1/drain/status` 를 10초마다, `rooms` 가 0 이거나 11분 → `docker stop -t 60 <옛 색>`.
   worker 자격은 `WORKER_CREDENTIALS` 의 한 쌍 (스크립트 env 로만, 로그에 찍지 않기). 옛 이미지(S8 전)는 drain API 가 없어 404 → 견본은 바로 종료로 넘어감.
4. (선택) 수동 `docker stop` 때도 방을 기다리려면 `APP_ROOMS_SHUTDOWN_WAIT=10m` + `docker stop -t 660`. 기본 0 = 종료 신호 때 남은 방을 바로 점검 종료 + 보상.

- 설정: `app.instance-color`(`APP_INSTANCE_COLOR`, blue|green 만 · 그 밖은 무시) · `app.rooms.drain-max`(`APP_ROOMS_DRAIN_MAX`, 10m) · `app.rooms.shutdown-wait`(0s) · `app.rooms.drain-reward`(20 코인).
- 확인: 배포 중 축구 한 판을 열어 두고 활성화 → 판이 끝까지 감 (`docker logs seoulisland-backend-<옛 색> | grep drain`), 상태 API `rooms` 가 0 이 된 뒤 옛 색 종료.

### D-3. 포커 · 룰렛 칩

- 칩을 메모리에만 두지 않는다: 테이블에 앉을 때 바이인을 DB 에 **잡아 두고**(escrow 원장 줄), 일어날 때 정산. 프로세스가 죽으면 다음 기동 때 escrow 가 남은 사람에게 **바이인 + 마지막 확정 칩 차이**를 돌려줌 (멱등 키 `casino:{table}:{seat}:{session}`).
- drain(D-2) 동안 새 판을 시작하지 않고 진행 중인 판만 끝냄.
- **S8 에서 됨** (아래 S8 결과). 포커의 칩은 지금 무료 1,000 이라 바이인 벨은 `app.casino.poker.buy-in`(`POKER_BUY_IN`, 기본 **0** = 원장 줄만 남고 벨은 안 움직임).
  벨을 걸지는 기획 결정 — 켜면 칩 1,000 = 바이인 벨, 일어날 때 남은 칩만큼 돌려받는다. 룰렛은 이미 베팅 · 정산이 DB(`casino_roulette_round_players` · 멱등 키)라 따로 escrow 가 필요 없다.

### D-4. 점수 · 보상 검증

| 대상 | 바뀜 |
|---|---|
| 섬 미니게임 22개 (`/records`) | **판 티켓**: `POST /games/{id}/start` → 서버 시각 · 씨앗이 든 티켓. 제출은 티켓과 함께. 서버가 (1) 최소 시간(게임별) (2) 초당 최대 점수(게임별, `GameCatalog` 에 추가) (3) 점수 → 코인 공식을 **서버가 계산**(화면이 보낸 코인은 무시) (4) `DailyGameRewardCap` 하루 상한 (5) 같은 티켓 두 번 금지 |
| F1 그랑프리 | 참가자 각자 자기 랩타임도 서버에 보냄. 서버가 방장 보고와 본인 보고를 비교(오차 0.5초 넘으면 그 기록은 저장 안 함) · 트랙별 최소 랩타임 아래는 거절 · 기록은 "검증됨" 표시만 순위에 |
| 이상치 | 관리자 프리셋 조회(F-4)에 "게임별 점수 상위 0.1% · 하루 코인 상위" |

- 옛 클라이언트(티켓 없이 제출)는 1주 동안 **코인 0 · 점수만 기록**으로 받다가 끊음.

### D-5. 나눌지 정하기 (나중)

- E장 시나리오 C(섬 + 게임방)에서 게임방이 늘면 섬 tick 지연이 기준을 넘을 때만:
  같은 jar 를 `game-node` 프로필로 하나 더 띄우고(EC2 한 대 안), nginx 가 `/ws/*/soccer|duckboat|…` 를 그쪽으로. D-1 · D-2 가 되어 있으면 코드 변경은 작다.

### D-6. 끝 기준

- 다섯 게임이 공통 뼈대 위에서 기존 테스트 통과 · 한 판씩 (★ 화면)
- 로컬 배포 흉내: 축구 판 진행 중 새 색 기동 → 판이 끝까지 감 → 옛 색 종료
- 포커 진행 중 프로세스 강제 종료 → 다시 켜면 칩이 돌아옴 (테스트)
- 티켓 없는 · 너무 빠른 · 너무 높은 점수 제출 거절 (테스트)

## E. 부하 테스트 (목표 100명)

[서버 부하테스트 TODO](../perf/서버부하테스트-todo.md) 를 이 계획으로 흡수한다.

### E-1. 계측 (S0)

- `tick.lag{game}` (실제 tick 간격 − 목표) · `tick.time{game}` (처리 시간) — Micrometer Timer
- WS: 연결 수 · 서버가 닫은 수{reason} · 보내기 실패 · 보내기 줄 길이 · 초당 송신 바이트{game}
- JVM: GC pause · heap (테스트 중 JFR 녹화) · DB: `hikaricp.connections.pending`
- 관리자 대시보드(F-6)에 같은 숫자를 보여 준다.

### E-2. 시나리오 (`tools/perf/loadtest.mjs` 확장)

| # | 이름 | 내용 |
|---|---|---|
| A | 섬 단독 | N명 접속 · 10Hz 이동 (50% · 100% 움직임) · v1 / v2 |
| B | 게임방 단독 | 축구 · 서바이벌 · 카트 방 K개 (실제 메시지 주기) |
| C | 혼합 (핵심) | 섬 N명 + 게임방 K개 + 일반 API → 게임 때문에 섬이 느려지는가 |
| D | 느린 클라이언트 | 수신을 안 읽는 봇 몇 명 → 다른 사람 tick 이 밀리는가 |
| E | 접속 폭주 | 30초 안에 N명 로그인 · 입장 (+ 배포 전환 뒤 재접속 폭주) |
| F | 백그라운드 흉내 | 봇 절반이 60초 무응답 · 소켓 강제 끊기 → 유령 퇴장 0 (A-8) |
| G | NPC 대화 | `tools/npc-load-test.py` 를 섬 부하와 같이 (대화 모드 · 쉬는 모드 비율) |

### E-3. 단계 · 장소

- 로컬: 25 → 50 → 100 → 150명, 단계마다 3분. 섬 50 · 100명 위에 게임방 0 / 5 / 10개.
- 운영(EC2): 로컬 한계의 50% · 100%, 두 판만, 한 판 10분 이하. 부하는 팀원 PC 2~3대에서 (EC2 추가 없음). 송신량 미리 계산 (v2 면 100명 10분 ≈ 0.6GB).
- 자동 중단: 오류율 5% 초과 · tick 지연 p99 1초 초과.
- **같은 시나리오를 바꾸기 전(S0)과 후(S1 · S5 · S6 · S7 뒤)에 돌려** 결과를 `docs/perf/results/` 에 남긴다.

### E-4. 합격 기준 (100명)

| 항목 | 기준 |
|---|---|
| 섬 tick 지연 p99 | 150ms 미만 |
| 축구 · 서바이벌 tick 지연 p99 | 75ms 미만 |
| 서버가 닫은 WebSocket | 0 (느린 클라이언트 시나리오 D 의 봇만 예외) |
| 유령 퇴장 · 입장 (F) | 0 |
| API p95 | 1초 미만 |
| CPU | 계속 70% 미만 |
| 서버 송신 (A, 100명 전원 이동) | 1MB/s 미만 |
| heap (GC 뒤) | 계속 늘지 않음 |
| 혼합 C | 게임방이 늘어도 섬 tick 지연 그대로 |

- 통과하면 `app.island.max-players` 50 → **100**. → **S12 에서 로컬 아홉 항목 모두 통과, 100 으로 올림** (아래 S12 결과 · [S12 최종](../perf/results/S12-final-2026-10-25.md)). EC2 확인은 사람.
- 못 넘으면 원인별로: 섬 tick → 잠금 쪼개기 · 섬 나누기(채널) / 게임방 → D-5 분리 / DB → 커넥션 · 쿼리.

## F. 관리자 — QA · 버그 신고 · 빠른 조회와 조치

[관리자 콘솔 설계](admin-console.md) 의 결정(같은 저장소 `frontend/admin/` · GitLab 로그인 · 감사 로그 · 한도)을 그대로 따르고, 빠진 것을 채운다. 각 기능의 상세 규칙(한도 · 멱등 · 표 구조)은 그 문서 해당 절을 기준으로 하고, 여기엔 **추가 · 변경**만 적는다.

### F-1. 버그 · QA 신고 (admin-console §2 그대로 구현)

- 게임: 휴대폰 [🐞 버그 · 의견 보내기] — 종류(버그 · 아이디어 · 질문 · 이의 신청) · 제목 · 내용 · 스크린샷(캔버스 캡처) · 자동 첨부(빌드 · 브라우저 · 장소 · 좌표 · FPS · 최근 콘솔 오류 20줄, 민감값 가림).
- 관리자: **QA 보드** — 상태 칸(NEW · TRIAGED · IN_PROGRESS · RESOLVED · WONTFIX · DUPLICATE) 끌어 옮기기 · 우선순위 · 담당 · 중복 묶기 · 내부 메모 / 공개 답장(우편 `TICKET_REPLY`) · [GitLab 이슈 내용 복사].
- 추가: **QA 체크리스트 탭** — 배포 버전마다 사람이 눌러 보는 확인 목록(데이터 `docs/qa/checklist.json` → 화면). 항목마다 통과 · 실패 · 메모, 실패는 버튼 하나로 티켓이 됨.

### F-2. 플레이어 신고 · 원클릭 제재 (admin-console §4)

- 게임: 다른 사람 카드 · 채팅 줄 · 말풍선 길게 누르기 → [신고] (욕설 · 도배 · 사기 · 부적절한 그림/이름 · 기타).
- **증거 자동 첨부**: 서버가 섬 채팅을 사람마다 최근 50줄 메모리 링버퍼로 들고 있다가 신고 순간 그 대상의 최근 줄 + 신고자 주변 대화를 `player_reports.evidence` 에 복사 (채팅 상시 저장은 안 함, F-3 참고).
- 관리자 **신고함**: 대상별 묶음(같은 사람 신고 수) · 증거 보기 · [경고] [채팅 금지 1시간/1일/7일] [정지 …] 버튼 = 기존 제재 API 를 사유 · `reportId` 미리 채워 호출 · 처리하면 신고자에게 "처리됐어요" 우편.
- NPC 대사 신고(11단계)도 같은 신고함의 다른 탭으로.

### F-3. 유저 한 화면 (빠른 조회)

검색(닉네임 · 공개 번호 · 플레이어 id · GitLab id) → 한 화면에:

| 칸 | 내용 | 출처 |
|---|---|---|
| 지금 | 접속 중 여부 · 장소 · 접속 시간 · (자리 비움) | `Island` 실시간 (관리자 API 로 조회) |
| 기본 | 닉네임 · 가입일 · 상태 · 본인 확인(열람은 감사) | 기존 |
| 지갑 | 잔액 · 최근 원장 50줄 (종류 · 금액 · 사유) | coin ledger |
| 활동 | 최근 세션 20개(시간 · 장소 · 끝난 이유) · 미니게임 기록 상위 · 오늘 받은 게임 보상 | `play_sessions` · records |
| 제재 · 신고 | 받은/한 신고 · 제재 이력 | 기존 + F-2 |
| 자산 | 차 · 집 · 아이템 수 (상세 링크) | 기존 표 |
| 채팅 | **신고 증거로 남은 줄만** + (선택) 최근 7일 채팅 로그 | 아래 결정 필요 |

**바로 조치 버튼 (모두 사유 필수 · 감사 로그)**
- 보상 지급 · 회수 (기존 코인 조정, 미리보기 "잔액 1,200 → 6,200")
- 우편 보내기 (`POST /admin/players/{id}/mail`, 첨부 코인은 코인 조정과 같은 한도 · 원장)
- 채팅 금지 · 정지 · 경고 (기존 제재)
- **지금 섬에서 내보내기** (`Island.kick(reason)`, 다시 들어오는 건 막지 않음 — 막으려면 정지)
- 닉네임 초기화 (부적절한 이름) · 그린 차/그림 숨기기 (콘텐츠 신고와 같은 숨김)
- 주민 꾸미기 별명 초기화 (14-3 의 `npc_looks`)

### F-4. DB 빠른 접근 — 읽기만

- **프리셋 조회** (관리자 API, 매개변수만 입력): 최근 가입 · 코인 상위 · 하루 코인 급증 · 게임별 점수 이상치(D-4) · 같은 IP/기기 다계정(있으면) · 오래 미처리 신고 · 실패한 생성 작업 · NPC 신고 많은 노트 … 처음 15개. 결과는 표 + CSV 내려받기.
- **읽기 전용 SQL 창** (최고 관리자만, `app.admin.sql-console-admins` 에 GitLab id 목록):
  - 전용 DB 역할 `admin_readonly`: 개인정보를 가린 **뷰에만** SELECT (이메일 · 실명 · 본인확인 · 토큰 칼럼 제외)
  - `statement_timeout 5s` · 결과 500줄 · `SET TRANSACTION READ ONLY`
  - 모든 쿼리를 감사 로그에 원문 그대로 남김
  - 쓰기는 이 창으로 절대 안 됨 — 바꾸는 일은 F-3 버튼(원장 · 감사)으로만
- 이유: "DB 를 빨리 보고 싶다"와 "실수로 원장을 망치지 않는다"를 같이 지키는 가장 작은 방법.

### F-5. 보상 캠페인 (admin-console §3 그대로)

- 점검 보상 · 이벤트 보상: 대상(전체 회원 · 최근 N일 접속) · 금액 · 명단 고정 · 미리보기 "N명 · 총 X벨" · 이어하기 · 하루 발행 예산.

### F-6. 대시보드

- 지금 접속(CCU) 실시간 · 오늘/7일 DAU · 평균 체류 · 장소/미니게임 인기 순위 (`play_sessions`, 하루 집계 `daily_metrics` 배치)
- 서버: tick 지연 · WS 끊김{이유} · 송신량 (E-1 지표) · 생성 큐 · NPC 모드 비율 (11단계 stats)

### F-7. 빠진 화면 · 정리

- 탭 추가: 디자인 심사 · 콘텐츠 신고 · 레이스 시즌 (API 있음)
- 점검 중 빨간 배너 (모든 관리자 화면) · 감사 로그 필터(관리자 · 대상 · 기간 · 종류)
- 관리자 화면 기본 테스트 (로그인 가드 · 버튼이 부르는 API) · admin-console T1~T7 체크 갱신

### F-8. 끝 기준

- 게임에서 버그 신고 → 관리자 QA 보드에 스크린샷 · 콘솔 오류와 함께 → 답장이 우편으로 (테스트 + ★)
- 채팅 신고 → 신고함에 증거 → [채팅 금지 1일] 한 번으로 제재 · 신고자 알림
- 유저 한 화면에서 보상 · 우편 · 내보내기 · 채팅 금지가 각각 감사 로그 한 줄
- 읽기 전용 SQL 창에서 INSERT/UPDATE 는 거절, 가린 칼럼은 안 보임 (테스트)

## 4. 단계 (각 단계: 브랜치 → 스모크 → MR · 머지, 혼자서도 배포 가치)

| 단계 | 내용 | 장 | 의존 |
|---|---|---|---|
| **S0** ✅ | 계측(E-1) + 기준 부하 측정(지금 코드, 시나리오 A · C · D · F 25/50/100) + 섬 좌표 범위 재기(B-2) — **완료** (아래 S0 결과) | E | — |
| **S1** ✅ | 접속 안정: ping/pong · 유예 20초 · 고정 공개 번호 · resume 토큰 · 자리 비움 · 알림 규칙 · 느린 클라이언트 덮어쓰기 · 배포 때 조용한 재접속 · nginx 설정 확인 + B-5 의 "tick 밖에서 보내기" — **완료** (아래 S1 결과) | A · B-5 일부 | S0 |
| **S2** ✅ | 관리자 ①: 유저 한 화면 + 바로 조치(우편 · 내보내기 · 닉네임 초기화 등) + 감사 필터 + 점검 배너 — **완료** (아래 S2 결과) | F-3 · F-7 | — |
| **S3** ✅ | 관리자 ②: 버그 · QA 신고 + QA 보드 + 체크리스트 — **완료** (아래 S3 결과) | F-1 | S2 |
| **S4** ✅ | 관리자 ③: 플레이어 신고 + 채팅 증거 + 신고함 원클릭 제재 — **완료** (아래 S4 결과) | F-2 | S2 |
| **S5** ✅ | 네트워크 ①: tick 스레드 · 세션별 보내기 + 거리로 거르기 — **완료** (아래 S5 결과) | B-1 · B-5 | S1 |
| **S6** ✅ | 네트워크 ②: 바이너리 v2 양자화 + 바뀐 칸만 — **완료** (아래 S6 결과) | B-2 · B-3 | S5 |
| **S7** ✅ | 미니게임 ①: 공통 방 뼈대 + RoomSocket, 축구부터 다섯 게임 — **완료** (아래 S7 결과) | D-1 | S5 |
| **S8** ✅ | 미니게임 ②: 배포 drain(인스턴스 경로) + 포커 · 룰렛 escrow — **완료** (아래 S8 결과, 운영 적용은 사람 · D-2) | D-2 · D-3 | S7 |
| **S9** ✅ | 미니게임 ③: 판 티켓 · 서버 코인 계산 · 하루 상한 · F1 교차 검증 — **완료** (아래 S9 결과) | D-4 | S7 |
| **S10** ✅ | AI 모델 양자화 평가 + 릴레이별 판 선택 — **완료** (아래 S10 결과) | C | — |
| **S11** ✅ | 관리자 ④: 대시보드 + 보상 캠페인 + DB 프리셋 · 읽기 전용 SQL + 빠진 탭 — **완료** (아래 S11 결과, SQL 창 켜기는 사람) | F-4 · F-5 · F-6 · F-7 | S2 |
| **S12** ✅ | 100명 본 측정(로컬 → EC2) · 정원 100 · 결과 보고 · 분리 필요 판단(D-5) — **로컬 완료 · 정원 100** (아래 S12 결과, EC2 측정은 사람이 시간을 정해서) | E | S1 · S6 · S7 |

```text
S0 ─▶ S1 ─▶ S5 ─▶ S6 ─────────────┐
            └──▶ S7 ─▶ S8          ├─▶ S12
                  └──▶ S9          │
S2 ─▶ S3 · S4 · S11                │
S10 (언제든) ──────────────────────┘
```

**S0 결과 (2026-10-24, 로컬 숫자, MR !439)** — 자세히: [S0 기준 측정](../perf/results/S0-baseline-2026-10-24.md)
- 지표: `tick.lag` · `tick.time{game}` (9개 tick) · `ws.connections` · `ws.closed{code}` · `ws.server.closed{reason}` · `ws.send.limit` · `ws.send.failed` · `ws.sent.bytes{island}` (`ops/RealtimeMeters`). 도구: `loadtest.mjs --scenario A|C|D|F` · `tools/perf/run-realtime.sh`.
- A 100명 전원 이동: 섬 tick 지연 p99 **7ms** (여유) · 섬 송신 **8.8MB/s** (목표 1MB/s 의 9배, 25→50→100명 0.5→2.1→8.8 = 인원²).
- F 20명 중 10명 60초 무응답: 서버가 **20번 닫음**(timeout), 남은 사람들이 퇴장 · 입장 알림 각 200번 봄 → S1.
- D 느린 봇 5명: 섬 tick 이 막혀 **약 95초 섬 전체 멈춤**, 정상 50명까지 timeout 으로 끊김 → A-6 · B-5(tick 밖에서 보내기)를 S1 · S5 에서 먼저.
- C 섬 50 + 방 6개: 섬 tick 영향 없음. 게임방 tick 지연 16~18ms 는 Windows 타이머 해상도 탓 (운영 리눅스에서 다시).

**S1 결과 (2026-10-24, 로컬 숫자, MR !442)** — 자세히: [S1 전후](../perf/results/S1-2026-10-24.md)
- 서버: `Island` 가 소켓이 닫혀도 20초 유예(`app.island.leave-grace`) · 1초 sweep 에서 15초마다 WS ping · pong 으로 `lastSeen` · 무소식 45초면 소켓만 닫음.
  공개 번호 `IslandIds` (회원 `m`+HMAC · 손님 `g`+무작위 + 서명 `rt` 1시간), `hello.resume` 이면 그 자리에 이어 붙음 · 다른 프로세스면 `join{q:true}`.
  `{t:away}` → 💤 (`aw`), 10분 뒤 조용히 정리. `{t:bye}` 는 바로 퇴장. 종료 신호 때 `{t:reconnect, in:0~3000}`. hello 자세는 지도 범위(x −200~310 · z −170~195) 안일 때만 믿음 (서버에 걷기 지도가 없어 "걸을 수 있는 곳" 은 아직 못 봄).
- 보내기: 접속마다 `IslandOutbox` — state 는 최신 하나로 덮어쓰기, 사건 200개 넘으면 그 접속만 닫음(4008), 전송은 보내기 스레드(일반 스레드 풀 — Java 21 가상 스레드는 블로킹 쓰기 중 캐리어를 붙잡아 4코어에서 위험), 소켓 쓰기 제한 10초. `ConcurrentWebSocketSessionDecorator` 는 뺐다. 스케줄러 풀 4 → 10.
- 화면: `net.js` resume · rt(sessionStorage) · visibilitychange · reconnect · 끊김 알림 3초 뒤 · 끊긴 직후 0.3초 만에 한 번 다시 붙기. `peopleToasts.js` 입장/퇴장 3초 묶음 "○○님 외 N명". 옛 서버 · 옛 클라이언트와 섞여도 동작 (새 필드는 무시됨).
- 숫자: F 서버가 닫음 20 → **0** · 유령 퇴장/입장 200 · 200 → **0 · 0**. D 섬 tick 지연 p99 103초 → **1.9ms** · 정상 봇 끊김 52 → **0** (느린 5명만 10초 뒤 각자 닫힘).
  A-100 tick 처리 p99 26 → **6.3ms**, 송신은 그대로 약 9MB/s (S5 · S6 몫).
- 사람이 할 일: A-7 nginx 두 줄 · `ISLAND_RESUME_SECRET` 을 운영 두 색에 같은 값으로.

- 운영 서버 설정(nginx · 활성화 스크립트 · 환경 변수 · DB 역할)을 바꾸는 단계(S1 · S8 · S11)는 **바꿀 명령을 준비해 두고 사람이 실행**한다 (`!` 명령, 이번 목소리 배포와 같은 방식).
- S12 의 운영 측정은 사람이 시간을 정해 함께 본다 (송신량 · 사용자 영향).

**S2 결과 (2026-10-24, MR !443)**

- 유저 한 화면 `GET /admin/players/{id}`: 지금(섬 메모리 `Island.liveOf` — 장소 · 접속한 지 · 자리 비움, 읽기만) · 섬 공개 번호 · 원장 50줄 · 세션 20개(가장 오래 있던 곳 · 끝난 이유) · 기록(카트 코스별 · 오리배 · F1 랩 상위) · 오늘 게임 보상 · 받은/한 신고 수 · 자산 수(AI 차 · 그린 차 · 산 차 · 집 · 아이템 · 주민 별명). 검색에 섬 공개 번호(`m…`, 지금 섬에 있는 사람만) 추가, GitLab id 는 기존 로그인 id 검색으로 찾힌다.
- 바로 조치 (모두 사유 필수 · `admin_actions` 한 줄): 벨 지급 · 회수(입력하면 바로 "잔액 A → B") · **우편** `POST /players/{id}/mail` (Idempotency-Key, 벨 첨부는 코인 조정과 같은 한도 · 원장 `ADMIN_ADJUSTMENT`, 회수는 안 됨) · **섬에서 내보내기** `POST /players/{id}/kick` (`bye{reason:admin_kick}` + 안내, 다시 들어오기는 안 막음, 섬에 없으면 409 `NOT_ONLINE`) · **닉네임 초기화** `POST /players/{id}/nickname-reset` ("주민"+id 앞자리, 메일 알림, 로그인 세션에 옛 이름이 있어 세션을 지우고 섬에서 내보냄 → 다시 로그인) · **주민 별명 초기화** `POST /players/{id}/npc-nicknames-reset` (`npc_looks.nickname` 만 지움) · 제재 화면에 채팅 금지 1시간/1일/7일 · 경고 빠른 버튼.
- **그린 차 · 그림 숨기기는 건너뜀**: `drawn_vehicles` 에는 주인 삭제(`deleted_at`)만 있고 관리자 숨김이 없다. 마켓 디자인(`design_versions`)은 기존 심사 API 로 숨길 수 있으니 S11 의 콘텐츠 신고 탭에서 같이 붙인다.
- 감사 로그 필터 `GET /admin/audit?admin&target&action&from&to` (관리자 · 대상은 닉네임 일부 또는 id, 기간은 한국 날짜) + `GET /admin/audit/actions`. 화면은 한글 행동 이름.
- 점검 중이면 모든 관리자 화면 위에 빨간 띠 (`/api/v1/status` 30초마다).
- 테스트: `AdminActionApiTest` (우편 한도 · 멱등 · 감사, 내보내기 온라인/오프라인 · 다시 들어오기, 닉네임 초기화 · 세션 삭제, 주민 별명, 감사 필터) + `AdminGuardApiTest` 에 새 API 7줄 (일반 회원 403).

**S3 결과 (2026-10-25, MR !445)**

- 게임: 폰 [🐞 버그 · 의견] 앱 — 종류(버그 · 아이디어 · 질문 · 이의 신청) · 제목 80자 · 내용 2000자 · [📷 지금 화면 붙이기](3D 화면만, 긴 변 1280px JPEG ≤2MB) · 자동 첨부(빌드 `VITE_BUILD_VERSION`(없으면 git 커밋 · 날짜) · 브라우저 · 화면 크기 · 장소 · 좌표 · FPS · 최근 콘솔 오류 20줄)를 보내기 전에 펼쳐 볼 수 있다. [내 문의] 에 상태와 공개 답장. 답장 메일(`TICKET_REPLY`)을 누르면 이 앱이 열린다.
- 콘솔 링버퍼 `src/lib/consoleRing.js`: console.error · window error · unhandledrejection 을 담을 때 URL 쿼리 · token/key/secret/session/password 값 · 이메일을 `***` 로. 서버 `FeedbackContext` 가 아는 칸만 남기고 같은 규칙 + `LogMasker` 로 다시 가리고 한 줄 500자 · 20줄로 자른다.
- API: `POST /feedback/screenshots` (PNG/JPEG · 2MB, presigned PUT, 시간당 10장) · `POST /feedback` (회원만, 시간당 5건 = 최근 1시간 `feedback_tickets` 수, 플레이어 행 잠금으로 동시 요청도 정확) · `GET /me/feedback`. 스크린샷은 발급 10분 안에 붙여야 하고(남의 것 404 · 두 번 409 · 안 올렸으면 409), 안 붙은 것은 `FeedbackScreenshotCleanup` 이 한 시간마다 파일 + 행을 지운다 (`app.feedback.cleanup-interval-ms`).
- 관리자 [버그 · 의견] = QA 보드: 상태 6칸 끌어 옮기기 · 종류/우선순위/담당(내 것 · 없음) 거르기 · 상세(스크린샷 5분 URL · 자동 첨부 · 콘솔 오류) · 우선순위 · 담당(관리자만) · 중복 묶기(원본 필수, 자기 자신 · 중복의 중복 409, 원본에 묶였던 중복도 따라감, DUPLICATE 에서 나가면 연결 풀림) · NEW 로 되돌리기 409 · 내부 메모 / 공개 답장(폰 메일) · RESOLVED 되면 해결 메일 한 번 · [GitLab 이슈 내용 복사](마크다운). 바꾸기 · 공개 답장은 감사 로그(`TICKET_UPDATE` · `TICKET_REPLY`).
- 관리자 [QA 체크리스트]: `docs/qa/checklist.json`(7묶음 23항목)을 배포 버전마다 통과 · 실패 · 건너뜀 · 메모(`qa_checklist_results`). 실패 항목 [티켓 만들기] → TRIAGED 티켓(담당 = 누른 관리자, `context.source=QA_CHECKLIST`), 두 번 눌러도 하나 (`QA_FAIL_TICKET`).
- 표: `feedback_screenshots` · `feedback_tickets` · `ticket_notes` · `qa_checklist_results` (`V20261024145417`). 설계의 `screenshot_key` 대신 `screenshot_id → feedback_screenshots` (고아 정리 때문에 업로드 기록이 따로 필요).
- 테스트: `FeedbackApiTest` (회원만 401 · 시간당 5건 429 · 서버 가리기 500자×20줄 · 스크린샷 · 상태 옮기기 · 공개 답장 메일 · 일반 회원 403 · 체크리스트) · `FeedbackScreenshotCleanupTest` · `FeedbackContextTest` · `AdminGuardApiTest` 에 새 API 8줄 · 프론트 `consoleRing.test.js`.

**S4 결과 (2026-10-25, MR !447)**

- 게임: 다른 주민에게 🚩 신고 — 주민 목록(👥)의 🚩 · 채팅 줄(채팅 창을 열고 오른쪽 클릭 · 길게 누르기) · 회원 말풍선(오른쪽 클릭 · 길게 누르기). 까닭 5개(욕설 `ABUSE` · 도배 `SPAM` · 사기 `SCAM` · 부적절한 그림/이름 `INAPPROPRIATE` · 기타 `OTHER`) + 한 줄 설명(300자). 손님은 "로그인한 회원만" 안내.
- API `POST /api/v1/player-reports {targetPublicId | targetPlayerId, reason, note?}` (회원만): 시간당 10건(최근 1시간 `player_reports` 수 · 플레이어 행 잠금, 429 `REPORT_RATE_LIMITED`) · 자기 자신 409 `SELF_REPORT` · 손님/없는 번호 404 · **같은 사람을 10분 안에 다시 신고하면 앞 신고에 합침**(`repeat_count`+1, 설명 이어 붙임, 증거 새로 복사, 수에 안 셈).
- 증거: `island/IslandChatLog` — 회원마다 최근 50줄 메모리 링버퍼(10분 지나면 1분마다 지움, 사람별 잠금 · `compute` 로 정리와 겹쳐도 안전). `Island.chat` 이 실제로 보낸 줄만 담는다(집 안 · 레이스 방 포함). 신고 순간 대상의 최근 줄 + 신고자가 지금 있는 곳(섬에 없으면 대상이 말한 곳)의 최근 2분 대화(최대 40줄)를 `evidence` 에 복사 — 제3자는 `주민A` · `주민B`, 신고자는 `신고자`. 대상의 닉네임 · 공개 번호 · 장소 · 접속 여부도. 비면 `note: NO_CHAT_IN_BUFFER`. **채팅을 따로 저장하는 곳은 없다.**
- 관리자 [신고함]: 대상별 묶음(신고 수 · 까닭별 수 · 최근 시각) · 상태/까닭 거르기 · 증거 보기(대상 줄 빨간 띠) · 버튼 [경고] [채팅 금지 1시간/1일/7일] [정지 1일/7일/영구] [기각] → `POST /admin/player-reports/{id}/resolve` 가 기존 `SanctionService.issue` 를 사유 · `reportId` 채워 부르고 신고를 RESOLVED(+`resolution_sanction_id`) / DISMISSED. "다른 열린 신고도 같이 처리" (기본 켬, 제재는 한 번). 신고마다 감사 `REPORT_RESOLVE` · `REPORT_DISMISS` + 신고자 폰 메일("확인하고 조치했어요", 무슨 제재인지는 안 알림). [유저 화면 →] 으로 S2 한 화면. 두 번째 탭 = NPC 대사 신고(기존 `/admin/npc/reports`, 읽기만).
- 표: `V20261024151113__player_report_reasons` — 까닭 CHECK 에 새 5개 추가(옛 값은 남김) · `repeat_count` · `updated_at`.
- 테스트: `PlayerReportApiTest` (실제 섬 소켓으로 말한 줄이 증거로 · 제3자 별명 · 빈 버퍼 · 404/400 · 자기 자신 409 · 합치기 · 시간당 429 · 원클릭 채팅 금지 = 제재 reportId + 묶음 2건 + 감사 + 신고자 메일 · 기각 · 일반 회원 403) · `IslandChatLogTest` (50줄 · 10분 정리 · 장소별 주변 · 동시 쓰기) · `AdminGuardApiTest` 4줄 · 프론트 `playerReport.test.js`.

**S5 결과 (2026-10-25, 로컬 숫자, MR !452)** — 자세히: [S5 전후](../perf/results/S5-2026-10-25.md)

- 서버 거리 거르기 `island/IslandAoi`: tick 마다 64m 격자, 받는 사람마다 가까움(≤ `app.island.aoi-near` 80m) 바뀔 때마다 · 중간(≤ `aoi-far` 200m) 5 tick 에 한 번(받는 사람마다 차례를 흩음, 끝에 `"hz":2`) · 멂은 안 보냄.
  같은 실내 장소(`shop:` · `space:` · `race:` · `mini:` · 열차)는 그 안 사람끼리만, 열차 안 사람은 바깥도 봄. 주인이 실내 · 멀리 있어도 **세워 둔 차가 200m 안이면** 들어올 때 자세 한 번(차 자리를 알게).
  내 범위에 처음 들어온 주민은 그 tick 에 바로 전체 자세(가만히 있어도), 막 나간 주민은 못 보낸 마지막 자세 한 번(가게에 들어가 나간 거면 그 장소가 가야 화면이 숨김).
  느린 접속이 state 를 덮어쓰면 다음 tick 에 범위 전원을 다시. 기능 플래그 `app.island.aoi-enabled`(`ISLAND_AOI_ENABLED`, 기본 켬) — 끄면 S1 그대로.
- `roster` `{ps:[{id, x, z, pl, c?}]}`: 5초마다(`aoi-roster`, 들어오고 1초 뒤 첫 판) **나에게 먼 주민만**, 1m 단위. 이름 · 모습은 join · welcome 이 이미 모두에게 주므로 뺐다 (설계의 "이름" 대신). 입장 · 퇴장 · 채팅 · 모습 같은 사건은 거리와 상관없이 그대로 모두에게.
- 화면: 보간을 `game/remoteMotion.js` 로 떼어 냄 — `hz:2` 면 0.6초 늦게 따라가고(점 사이를 멈추지 않음, 순간이동 판정 5배), 지연은 1초에 0.4초씩만 바뀜(튀지 않음).
  roster 에 있는 주민은 "멂": 사람을 숨기고 대강 자리에 세워 둠(미니맵 · 목록은 그대로, **퇴장 알림 없음**), 다시 state 가 오면 보임.
- tick 스레드(B-5 마무리): 게임 tick 9개는 `@Scheduled(scheduler = gameTickScheduler)` 전용 풀 `app.realtime.tick-threads`(10, `game-tick-*`), 일반 작업은 Boot 기본 풀 6(`scheduling-*`, `SCHEDULING_POOL_SIZE`) — `ops/TickSchedulers`.
- 부하 도구: `--spread clusters` (섬 곳곳 모임 8곳 + 흩어짐, 분포는 결과 문서). 100명 기준 한 사람에게 가까움 약 14 · 중간 약 45 · 멂 약 40명.
- 숫자 (같은 jar 에서 거르기만 끈 것과 비교): A-100 섬 송신 **9.67 → 2.39MB/s**(−75%), A-50 2.40 → 0.59MB/s. 섬 tick 처리 p99 5.2 → 6.6ms · 지연 p99 1ms 안팎, CPU 2.5 → 2.1%.
  최악(모두 30m 안)은 S1 과 같음(9.49MB/s · 6.6ms). C · D · F 회귀 없음 (D 정상 봇 state/s 최소 9.81, F 닫음 0 · 유령 퇴장/입장 0).
  **B-6 의 1MB/s 는 아직** — S6(바이너리 양자화)까지 가야 한다.
- 테스트: `IslandAoiTest` (거리 등급 · 칸 경계 · 실내 · 세워 둔 차 · 열차 · 격자 = 전수 비교 300명) · `IslandInterestTest` (가까움 매 tick · 중간 20 tick 에 4번 · 처음 들어오면 바로 · 가게로 나가면 마지막 한 번 · roster 1초 뒤 + 5초마다 · 끄면 예전처럼) · `IslandSocketTest` 에 실제 소켓으로 300m 떨어진 둘(state 안 옴 · roster 옴 · 다가가면 바로 옴) · 프론트 `othersAoi.test.js`.
- 사람이 볼 것: 두 브라우저로 80~200m 거리에서 상대가 부드럽게 움직이는지, 멀리 갔다 돌아올 때 튀거나 "집에 갔어요" 가 뜨지 않는지 (★).

**S6 결과 (2026-10-25, 로컬 숫자, MR !454)** — 자세히: [S6 전후](../perf/results/S6-2026-10-25.md)

- 협상: `hello` 에 `v:2` → 서버 `welcome` 에 `v:2` 가 오면 그 접속은 v2. 서버 플래그 `app.island.proto-v2`(`ISLAND_PROTO_V2`, 기본 켬)를 끄면 `v` 를 무시하고 모두 JSON,
  브라우저 하나만 끄기는 `localStorage['seoulisland.proto']='1'` (빌드 `VITE_ISLAND_PROTO=1`). welcome 에 `v` 가 없으면 프론트는 예전 JSON 그대로 → 옛 서버 · 옛 클라이언트와 섞여도 됨 (원칙 5).
- 짧은 번호 `s`(1~65535, 섬 안, 나간 번호는 차례가 한 바퀴 돌 때까지 다시 안 줌)를 welcome `players[]` · join `p` 에 실음. 다시 붙어도 같은 번호.
- 서버 → v2 state = 바이너리 (`island/IslandWire`, 프론트 `game/netWire.js` 와 같은 견본 바이트를 두 쪽 테스트가 확인): 주민마다 번호 2B · 표시 1B
  (x·z 있음 · y · yaw · 상태 · 차 · 장소 바뀜 · 중간 거리) + 있는 칸만 — x·z int16 0.02m, y 1B 0.25m(−8m 기준, 255 면 int16 0.01m), yaw 1B, 상태 1B(동작 3비트 · 차 · 타는 중 · 자리 비움), 차 5B.
  **받는 사람마다 그 주민에 대해 마지막으로 보낸 값과 같은 칸은 뺀다** (B-3): 걷기만 7B, 처음 10B(차 15B). 범위를 나갔다 오거나 느린 접속이 state 를 덮어쓰면(resync) 다음엔 모든 칸.
  장소 · 동승은 같은 tick 에 JSON `{t:"pl", ps:[{id, pl, on}]}` 사건으로 먼저 (보내기 줄은 사건을 state 보다 먼저 보냄). roster · 입장 · 채팅 같은 다른 메시지는 JSON 그대로.
- v2 클라이언트 → 서버 move = 바이너리 9B(차 14B: 종류 · 상태 · x · y(0.01m) · z · yaw (+ 차 x · z · h)). 장소가 바뀐 한 번은 JSON move (설계의 12B 대신 장소 칸을 뺌).
  서버는 길이(9 · 14) · 종류 · 쓰지 않는 비트 · 동작 번호를 확인하고 틀리면 무시, int16 이라 NaN · 무한대가 없고 ±655m 안. 바이너리 메시지 한도 64B(넘으면 Tomcat 1009 로 닫음), v2 가 아닌 접속의 바이너리는 무시.
- 숫자 (같은 jar, 봇만 v1 ↔ v2): **A-100 섬 송신 2.40 → 0.21MB/s (−91%)**, A-50 583 → 52KB/s. 최악(모두 30m 안) 9.49 → 0.73MB/s. **B-6 의 1MB/s 미만 달성.**
  섞인 섬(반반) 1.33MB/s · 양쪽 모두 state 10/s. tick 처리 p99 5.5~7.3ms (S5 와 같은 구간), CPU 1.5 · 2.2%. D · F 회귀 없음 (D 정상 봇 state/s 최소 9.79, F 닫음 0 · 유령 퇴장/입장 0).
- 테스트: `IslandWireTest` (견본 바이트 · 무작위 2만 번 왕복 x·z ≤ 0.01m · y ≤ 0.125m · yaw ≤ 0.71° · 범위 밖 · 바뀐 칸만 · move 검사) · `IslandProtoV2Test` (v1 ↔ v2 서로 보임 · 7B · pl 사건 · 중간 거리 · 잘못된 바이너리 무시 · resync 모든 칸 · 플래그 끔 = JSON 만 · 짧은 번호) ·
  `IslandSocketTest` 에 실제 소켓으로 v1 · v2 섞인 섬 · 프론트 `netWire.test.js` (같은 견본 · 왕복 · 빠진 칸 · pl · 번호 넘어감 · move). 부하 도구 `--proto v1|v2|mixed`.
- 사람이 볼 것 (★): 두 브라우저로 걷기 · 뛰기 · 차 타기 · 가게 들어가기가 예전처럼 부드러운지, 한쪽만 `localStorage['seoulisland.proto']='1'` 로 v1 을 만들어도 서로 보이는지.
  문제가 있으면 서버 `ISLAND_PROTO_V2=false` 로 바로 끈다 (재시작만, 클라이언트는 그대로 JSON 으로 돌아감).

**S7 결과 (2026-10-25, 로컬 숫자, MR !462)** — 자세히: [S7 전후](../perf/results/S7-2026-10-25.md)

- 서버 `game/room/`: `RoomHub<R>` (방 · 소속 · 소켓 맵, 방 수 상한, 다른 창 4009, 다시 붙기 시간 · 지나면 `RoomGame.expired`, 나가기는 그 방일 때만, 정지 4403, tick 은 방마다 예외 격리 · 10초에 한 번 로그) ·
  `RoomOutbox` (접속마다 보내기 줄 — 상태 칸은 최신 하나로 덮어쓰기, 사건 200개 넘으면 그 접속만 4008, 전송은 `RoomRuntime` 보내기 풀 `room-send`, 소켓 쓰기 제한 10초) ·
  `RoomGame<R>` (게임은 `onInput` · `tick` · `snapshot` · `result` + 참가자 상태 몇 가지) · `RoomSocketHandler` (4401 · 4403 · JSON 만).
  예전 `ConcurrentWebSocketSessionDecorator`(2초 · 버퍼)는 뺐다. tick 은 여전히 게임 서비스의 `@Scheduled(scheduler = gameTickScheduler)` 가 `hub.tick()` 을 부름 (S5 실행기).
- 지표: `room.count{game}` · `room.players{game}` · `room.tick.errors{game}` 추가. **`room.tick.lag` 은 따로 만들지 않고 S0 의 `tick.lag{game}`(허브가 잼)를 그대로** 쓴다. 게임방도 `ws.sent.bytes{game}` · `ws.server.closed{game, reason=duplicate|banned|slow}` 가 쌓인다.
- 옮긴 게임: **다섯 다** — 축구 → 오리배 → 서바이벌 → 카트 → 레이싱. 소켓 메시지 모양 · REST · 문구 · 결과 경로(`DuckboatResults` · 카트 `kart_room_results` · 레이싱 `racing_results` + RP)는 그대로.
  다시 붙기 시간은 게임마다 예전 값(축구 · 서바이벌 30초, 오리배 JSON 20초 뒤 봇, 카트 · 레이싱 20초 뒤 완주 못 함) — 허브 기본은 20초.
  레이싱은 상태 칸 둘(위치 묶음 `s` · 방 보기 `room`, 둘 다 최신 하나만, `s` 는 JSON 한 번만 만들어 모두에게).
- 화면 `frontend/src/net/RoomSocket.js` (TS 에서도): 주소 `roomSocketUrl(game, id)` · backoff(400ms×2ⁿ, 최대 3초, 서바이벌 계열은 500ms) · 다시 붙기 시간 · 4009/4401/4403/1000 은 그만 · 지난 소켓 무시 · 로그인 버전(`sessionVersion`)이 바뀌면 닫음.
  `SurvivalClient`(축구 · 오리배가 상속) · `KartRoomClient` · 레이싱 `RoomClient.ts` 가 이것을 쓴다. 재입장 표는 따로 없이 방 번호 + 로그인 쿠키 (서버가 소속을 들고 있음).
  작은 차이: 카트 클라이언트도 로그인이 바뀌면 지난 소켓 메시지를 버리고 **닫는다** (예전엔 버리기만).
- 숫자 (C 섬 50 + 방 6개, 전 = main jar): 게임방 tick 처리 p99 축구 2.9 → **1.7ms** · 서바이벌 3.0 → **1.8** · 카트 2.2 → **1.4** (보내기를 tick 밖으로). tick 지연 16~18ms 는 그대로 (Windows 타이머). 섬 · 방 판 수 회귀 없음.
- 테스트: `RoomHubTest` 11개 (다른 창 4009 · 20초 안 다시 붙기 / 지나면 나감 / 지난 뒤 붙기 거절 · 방 수 상한 · 나가기 1000 · denied · 한 방 예외에도 다른 방 tick · 빈 방 정리 · 정지 4403 · 느린 접속이 tick 을 안 막고 최신 상태만 · 사건 200 넘으면 4008) +
  다섯 게임 기존 테스트 그대로 통과 (바꾼 테스트 없음) + 프론트 `roomSocket.test.js` 6개. 스모크에서 실패는 main 에서도 실패하는 레이싱 리그 2개(`honestRaceIsStoredAndReplayed` · `abandonedRankedTicketIsForfeitedAndTierIsChecked`) 뿐.
- 사람이 볼 것 (★): 두 브라우저로 한 판씩 — 축구(골 · 시간이 같게), 오리배(같이 하기), 서바이벌(강화 카드), 카트 같이 달리기, 레이싱 리그 친선방. 한 창에서 같은 방을 다른 탭으로 열면 이전 탭에 "다른 창에서 접속했어요", 와이파이를 잠깐 끊었다 켜면 같은 자리로 이어지는지.

**S8 결과 (2026-10-25, MR !464)**

- 서버 `game/room/RoomDrain`: 인스턴스 색 `APP_INSTANCE_COLOR`(blue|green, 없으면 예전 그대로) · drain 상태 · 남은 방 수.
  `RoomHub` 가 drain 에 참여 — `requireSlot` 이 drain 중이면 503 `ROOMS_DRAINING` "서버 점검 준비 중이에요", 방 입장 응답(만들기 · 참가 · 내 방, 다섯 게임)에 `ws` = `/ws/<색>/<게임>/{방}`.
  소켓은 `/ws/<게임>/*` 와 `/ws/*/<게임>/*` 둘 다 받는다 (`RoomSocketHandler.paths`). `app.rooms.drain-max`(10분)가 지나면 남은 방을 1000 "점검으로 판이 끝났어요" 로 닫고
  아직 참가 중인 회원마다 20 코인 (`RoomDrainRewards`, `business_operations` 키 `drain:{game}:{room}:{player}` — 두 번 닫아도 한 번, 봇은 건너뜀).
  내부 API `POST /api/internal/v1/drain` · `GET /api/internal/v1/drain/status` (`{color, draining, rooms, games, since, deadline, ended}`, worker 자격 — `WorkerAuthFilter`).
  종료 신호(`ContextClosedEvent`, 웹 · tick 이 아직 돌 때)에도 drain 을 시작하고 `app.rooms.shutdown-wait`(기본 0) 뒤 남은 방을 닫는다.
- 화면 `RoomSocket.connect(id, room.ws)`: 서버가 준 `/ws/...` 경로를 그대로 (다시 붙을 때도 같은 색). 없거나 모양이 이상하면 예전 주소. 축구 · 오리배 · 서바이벌 · 카트 · 레이싱 모두.
- 카지노 escrow `casino/CasinoEscrow` + 표 `casino_escrows` (`V20261024173955`): 포커 사람끼리 테이블에 앉으면 같은 트랜잭션에서 바이인 벨 차감(CASINO_BET) + OPEN 줄
  (키 `casino:{table}:{seat}:{session}`, seat = 앉은 사람, session = 앉을 때마다 새 번호 · 같은 키면 다시 안 함) → 판이 끝날 때마다 `confirmed_chips` →
  일어나기 · 2분 무응답 · 테이블 닫힘이면 SETTLED(남은 칩만큼 CASINO_PRIZE, 판 도중 나간 사람은 그 판이 끝난 뒤) → 기동(`ApplicationReadyEvent`) 때 **자기 색** OPEN 줄을
  마지막 확정 칩으로 REFUNDED (판 도중 죽으면 그 판은 없던 일 — 모두 같은 기준이라 칩 합이 맞음). OPEN→닫힘은 한 번만이라 늦은 정산 · 두 번 기동에도 한 번. 혼자(AI) 테이블은 원장 없음.
  바이인 기본 0 (D-3 참고). drain 중 포커는 새 테이블 · 참가 · 새 판 거절, 판이 없는 테이블은 바로 닫고 정산, 진행 중인 판은 턴 30초 제한으로 끝난 뒤. 룰렛은 drain 중 새 판(start)만 거절.
- 테스트: `RoomDrainTest` 4 (새 방 거절 · 돌던 방 끝까지 · 시간 끝 → 점검 종료 + 보상 한 번 · 종료 신호 · 색 주소/두 경로) · `RoomDrainApiTest` (blue: 응답 `ws` · `/ws/blue/soccer` 와 `/ws/soccer` 둘 다 welcome ·
  내부 API 401/200 · drain 중 503 · DB 보상 한 번) · `PokerDrainTest` 2 · `CasinoEscrowTest` 4 (앉기 · 일어나기 정산 · 벨 모자람 · 판 도중 죽음 → 기동 때 확정 칩으로 한 번만 · 바이인 0) · 프론트 `roomSocket.test.js` +1.
  스모크(`*Room* *Soccer* *Poker* *Roulette* *Casino* *Drain*` + 오리배 · 서바이벌 · 카트 · 레이싱) 실패는 main 에서도 실패하는 레이싱 리그 2개뿐.
- **사람이 할 일 (운영)**: D-2 의 1~3 (nginx 두 location → 컨테이너마다 `APP_INSTANCE_COLOR` → 활성화 스크립트 drain 단계). 견본: `deploy/nginx/seoulisland-color-ws.conf.sample` · `deploy/activate-drain.sh.sample`.
  포커 바이인 벨은 기획 결정 뒤 `POKER_BUY_IN`.
- 한계: 포커는 REST 폴링이라 기본 upstream 이 새 색으로 바뀌면 옛 색 테이블에 화면이 닿지 않는다 (새 색에서 "게임방이 종료됐어요") — 옛 색이 판을 끝내고 escrow 로 칩을 돌려준다.
  옛 색이 죽은 채 다른 색만 계속 뜨면 그 색 escrow 는 같은 색이 다시 뜰 때(다음 배포) 돌려준다.

**S9 결과 (2026-10-25, MR !465)**

- 먼저 알게 된 것: 지금 화면은 회원 미니게임 점수를 서버에 내지 않았다 (`save.js` 가 "회원 보상은 아직 연결 중" 으로 벨 0 · 최고 점수만 프로필 JSON 에 적음). `/api/players/{id}/records` 는 local · test 전용 데모 API.
  그래서 S9 로 **회원도 섬 미니게임에서 벨을 받게 됐다** — 서버가 계산하고 하루 게임 보상 한도(3000, 카트 · 레이스 · 오리배와 같이) 안에서만. 손님은 그대로 화면 메모리.
- 서버 `minigame/MinigameService` + 표 `minigame_runs` (`V20261024181735`): `POST /api/v1/games/{id}/start` → `{ticketId, seed, startedAt}` (새 판을 열면 남은 티켓 ABANDONED) ·
  `POST /api/v1/games/{id}/results {ticketId, score}` → players 행 잠금 → 티켓 잠금 → 내 것 · 같은 게임 · OPEN → 30분 안 → 최소 시간 → 점수 ≤ 덤 + 초당 점수 × 지난 서버 초 →
  코인 = `GameCatalog.coinsFor` → `DailyGameRewardCap` → GAME_REWARD 원장(`business_operations` 키 `minigame:{ticket}`). 같은 점수 재전송은 처음 결과(벨 다시 안 줌), 다른 점수는 `used`.
  거절은 200 `accepted=false` · `reason`(bad_ticket · used · abandoned · expired · too_fast · score_rate · no_ticket) · 쉬운 말 `message`, 로그 + 지표 `game.submit.rejected{game,reason}`.
  CSRF 경로에 `/api/v1/games/**` 추가.
- **코인 공식 표 위치**: `backend/.../game/GameCatalog.java` (클래스 설명 + `solo(...)` 22줄 + `coinsFor`). 화면 공식이 22개 모두 `coins = score`(base.js finish, `coins()` 를 따로 둔 게임 없음)라 서버도 `min(점수, 2000)`.
  데모 `/records` 도 화면이 보낸 coins 대신 이 공식.
- 게임별 규칙 (최소 초 · 초당 점수 · 덤). 운영 DB 에 서버가 받은 점수 분포가 없어 각 게임 코드의 점수 규칙으로 이론상 최고를 잡고 1.5~2배로 (정상 최고점이 거절되지 않게, 테스트 `GameCatalogRulesTest`):

  | 게임 | 최소 초 | 초당 | 덤 | 근거 |
  |---|---|---|---|---|
  | fish · bug · soccer · conductor | 60 · 32 · 72 · 48 | 20 · 20 · 8 · 20 | 60 · 10 · 60 · 20 | 시간 고정(75 · 40 · 90 · 60초, 하트 없음) → 80% |
  | fruit · runner · feed · guide · kpop · factory · garden | 3 | 30 · 40 · 40 · 30 · 30 · 30 · 30 | 20~40 | 가장 빠른 등장 간격 × 한 번 최고 점수(콤보 최대) |
  | catchball · karaoke · fashion · parade | 3 | 25 · 25 · 25 · 20 | 20~50 | 〃 (노래방 150bpm × 판정 3+1) |
  | chicken · locks · duckboat · flight | 3 | 10 · 25 · 4 · 10 | 150 · 150 · 150 · 160 | 끝 보너스(남은 시간 · 순위 100 · 도착 50)를 덤으로 |
  | claw · homerun · stairs | 3 | 10 · 40 · 10 | 400 · 300 · 240 | 상한이 정해진 게임 (6번 × 60 · 10구 750 · 63층 236) |

- 옛 클라이언트(티켓 없음): `app.games.legacy-submit-until` (`GAMES_LEGACY_SUBMIT_UNTIL`, 기본 **2026-11-01** 한국 시간 그날 끝)까지 LEGACY(점수만 · 벨 0), 그 뒤 `no_ticket` 거절.
- 화면: `base.js start()` → `onStart` → `save.startGame` → `MinigameTickets`(`game/minigameTickets.js`, `api/gameApi.js`)가 티켓을 받아 둠 → 끝나면 `save.submit` 이 티켓 + 점수만 보냄 (22개 게임 파일은 손대지 않음).
  결과 창의 벨은 서버가 준 금액, 잔액도 서버 값. 티켓을 못 받았으면 티켓 없이 (유예 동안 점수만).
- F1 그랑프리 `racing/league/F1LapCheckService` + 표 `f1_races` · `f1_race_laps` + `f1_best_laps.verified`: 방장(회원)이 출발할 때 `POST /racing/f1/races` → `plan.raceId`.
  방장 브라우저는 `RaceManager.onLap` 으로 다른 사람 차 랩을 HOST 로, 각자는 `LapTimer` 랩(유효한 것)을 SELF + 자기 피어 id 로 보고. 같은 판 · 같은 피어의 두 보고가 0.5초 안이면 둘 다 verified, 최고 랩도 verified.
  서킷별 최소 랩 = max(20초, 길이 ÷ 360km/h) (모나코 33초 · 스파 70초) — 아래는 PUT best-laps 도 400. 피어 id 는 처음 SELF 보고한 회원에게 묶임. 순위 `GET /racing/f1/rankings?key=` 는 verified 만.
- 테스트: `GameTicketApiTest` 9 (서버 코인 · 화면 코인 무시 · 한 번만/재전송 · 남의/다른 게임/밀린 티켓 · 만료 · 최소 시간 · 초당 점수 · 하루 한도 · 옛 클라이언트 유예/끝 · 400/401) ·
  `GameCatalogRulesTest` 30 (22개 표 · 공식 표) · `F1LapCheckApiTest` 5 · 프론트 `minigameTickets.test.js` 3. 스모크 `*Record* *Game* *F1* *Kart*` + 마이그레이션 170개 통과.
- 정할 것 · 한계: ① 회원 미니게임 벨이 새로 생김 (하루 3000 한도 공유) — 경제상 줄이려면 `maxCoins` 나 별도 한도. ② ~~F1 방장 자기 랩 · 혼자 달린 랩은 증인이 없어 검증되지 않음~~ → 아래 후속 수정에서 서버 시간으로 검증.
  ③ ~~관리자 이상치 프리셋(S11)은 `minigame_runs` 로~~ → S11 의 프리셋 `minigame-outliers` · `game-rejections` 로 됨.
- **후속 수정 (2026-10-25, `fix/f1-solo-lap-verify`)**: S9 뒤 혼자 달린 랩 · 방장 자기 랩이 순위에서 사라지던 문제. 증인이 없는 랩은 카트 혼자 티켓처럼 서버 시간으로 본다 —
  혼자 판도 화면이 출발할 때 `POST /racing/f1/races` 로 판(티켓, 서버 시각)을 받고(`Game.soloRaceId`, 피어 id `solo`), 방장 · 혼자의 SELF 보고는
  서킷 최소 랩 ∧ 그 판에서 검증된 내 랩 합 + 이 랩 ≤ 판을 만든 뒤 지난 서버 초 + 2초 ∧ 검증된 랩 수 < 120 이면 verified (거절된 랩은 합에 안 넣음 → 같은 시간을 두 번 못 씀, 마이그레이션 없음).
  다른 사람 랩은 그대로 HOST × SELF 0.5초 교차 검증. 테스트 `F1LapCheckApiTest` 7 (방장 랩 서버 시간 검증 + 교차 검증 그대로 · 혼자 검증/시간 초과 거절 · 막 연 판 거절).

**S10 결과 (2026-10-25, MR !468)** — 측정: [`docs/ops/npc-quant-2026-10-25.md`](../ops/npc-quant-2026-10-25.md)

- HF 저장소에 IQ3_M 은 없어 Q4_K_M(기준) · Q4_K_S · Q3_K_L · Q3_K_M 을 노트북(RTX 4050 6GB)에서 잼. 판마다 `kanana.Modelfile` 의 FROM 만 바꿔 같은 이름으로 다시 만듦.
- 품질: 네 판 모두 meta 100 세계관 깨짐 0 · angry 0 · 대답 실패 0, kim · kim-holdout 80 angry 0 · 실패 0. 말투는 블라인드 20개(문서 안)로 사람이 볼 것.
- 속도(글 대답, 단계 60초로 줄여 잼): Q4_K_M 25% CPU · 1명 느린 10% 3.0초 → **Q3_K_M + KV 캐시 q8_0 + flash attention 은 100% GPU · 1 · 3명 1.7초**, 5명 3.1초.
  KV q8_0 은 Q4 판에서는 CPU 몫만 3%p 줄임. 프롬프트 최대 3,254 토큰 + 대답 200 > 3,072 → `num_ctx` 3072 는 안 씀.
- 권장: 노트북 = Q3_K_M + KV q8_0 + FA (C-5 기준 1 · 3명 만족 → 정식으로 올려도 됨, `NPC_RELAY_SLOTS=2`) · 데스크탑 = Q4_K_M 그대로.
- C-4 코드: 서버 작업에 `modelFamily`(`NpcRelay.family`, 예 `kanana-1.5-8b`) 추가 · 릴레이 `NPC_RELAY_MODEL` 이 같은 계열이면 그 판 (다르면 서버 이름 + 경고) ·
  claim 상태에 실제 `model` → `Health.model` → 관리자 `GET /admin/npc/relays` · NPC 탭 '릴레이 PC' 표(모델 · GPU · 자리 · 최근 시간).
  `setup-laptop.ps1` 기본 `-Model` Q3_K_M · 받은 판에 Modelfile 틀 · 6GB 미만이면 Ollama 사용자 환경 변수(FA · q8_0) · `.seoulisland-relay.env` 에 `NPC_RELAY_MODEL`.
  `tools/npc-load-test.py` 에 `--model` · `--num-ctx` · `--no-voice` · 프롬프트 토큰 표시.
- 테스트: `NpcRelayTest.reportedModel` (계열 이름 · 작업의 modelFamily · 알린 판이 관리자 목록에) · `npc-relay/test_relay.py` 6 (덮어쓰기 · 다른 계열 무시 · 예전 서버 · 상태 model).
- **사람이 할 일**: 노트북 `setx OLLAMA_FLASH_ATTENTION 1` · `setx OLLAMA_KV_CACHE_TYPE q8_0` → Ollama 다시 켜기 → `%USERPROFILE%\.seoulisland-relay.env` 에
  `NPC_RELAY_MODEL=hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q3_K_M` · `NPC_RELAY_BACKUP=false` · `NPC_RELAY_SLOTS=2` → 릴레이 다시 켜기. 블라인드 20개 판정.

**S11 결과 (2026-10-25, MR !470)**

- **대시보드** (관리자 첫 화면) `GET /admin/dashboard`: 지금 접속(회원 · 손님 · 장소별, `SessionRecorder` 메모리) · 오늘(원본에서 바로) · 최근 7일 표 + DAU 선 · 동접 24시간 선(`presence_snapshots` 10분 최대) · 장소 · 미니게임 인기 막대(7일) · 열린 신고 · 버그 수 ·
  서버(게임별 `tick.lag` p99 · 서버가 닫은 WS 이유별 · 송신 바이트/초(10초마다 누적값 차이) · 생성 대기열 · NPC 대화/쉬는 모드 비율 · 거절된 점수 제출 `game.submit.rejected`). 그래프는 라이브러리 없이 SVG.
- **하루 숫자** `daily_metrics` (`V20261024195426`): DAU 회원/손님 · 가입 · 최대 동접 · 세션 · 평균/중앙 체류 · 장소별(체류 분 상위 40) · 미니게임별(판 · 사람 · 벨) · D1/D7 리텐션.
  한국 날짜, 자정 넘는 세션은 그날 몫만, 3초 미만 세션 뺌. 매일 00:05 KST 에 최근 8일 다시(리텐션이 늦게 채워짐), 기동 때 비어 있는 지난 날(원본 90일 안) 채움. UPSERT 라 다시 돌려도 같음.
  `GET /admin/metrics/daily?from&to` · `POST /admin/metrics/daily/rebuild {from,to,reason}` (감사 `METRICS_REBUILD`).
- **보상 캠페인** (admin-console §3 그대로): `reward_campaigns` · `campaign_recipients`. 대상 `ALL_MEMBERS` · `ACTIVE_SINCE`(최근 N일 접속)만 · 일반 회원(USER · ACTIVE)만(운영 계정 · 정지 · 비활성 제외) · 1인 ≤ 단건 한도.
  [미리보기] "N명 · 총 X벨 · 오늘 남은 예산" → [실행] 이 명단을 고정 — 미리 본 인원과 다르면 0명 지급 409 `PREVIEW_CHANGED`(새 숫자), 오늘 남은 서버 예산 `app.admin.daily-issue-budget` 을 넘으면 0명 지급 409 · DRAFT 그대로.
  예산은 단건 · 우편 첨부 · 캠페인이 하나(`AdminBudget`: 오늘 관리자 지급 + 실행 중 캠페인이 아직 안 준 몫). 지급은 한 사람씩 따로 트랜잭션 · 멱등 키 `campaign:{id}:{playerId}` (원장 `ADMIN_ADJUSTMENT`, `reason_id` = 캠페인) ·
  지급 순간 정지 · 비활성이면 SKIPPED · 폰 메일. 멈추면(RUNNING) [이어하기] 가 PENDING 만. 감사: 실행 한 줄(`CAMPAIGN_RUN` 인원 · 총액) + 끝(`CAMPAIGN_DONE`) · 만들기 · 취소.
- **DB 조회 프리셋 16개** `GET /admin/queries` · `/admin/queries/{id}?…` (매개변수는 정수만 · 읽기 전용 트랜잭션 · 5초 · 500줄, 화면에서 표 + CSV): 최근 가입 · 코인 상위 · 코인 급증 · 미니게임 점수 상위 0.1% · 미니게임 하루 코인 상위 ·
  점수 제출 거절(까닭별 · 사람별) · 오래 처리 안 된 주민 신고 · 버그 · 열린 디자인 신고 · 실패한 생성 작업 · 신고 많은 NPC 노트 · 주민별 대사 신고 · 지금 유효한 제재 · 관리자 지급 · 회수 · 아주 긴 접속. (같은 IP 다계정은 IP 를 저장하지 않아 없음)
- **읽기 전용 SQL 창** `POST /admin/sql-console {sql}`: DB 역할 `admin_readonly` 로 **따로 접속** — `admin_ro` 스키마의 개인정보 뺀 뷰 20개에만 SELECT (로그인 아이디 · 비밀번호 해시 · 손님 키 · 관리자 IP · 응답 본문 · 피드백 자동 첨부 없음, 원본 표는 권한 없음).
  `SET TRANSACTION READ ONLY` · `statement_timeout 5s` · 한 문장만 · 500줄 · 늘 롤백 · **실행 전에 원문 그대로 감사**(`SQL_CONSOLE`). `app.admin.sql-console-admins` 의 GitLab 아이디만 — **기본 비어 있음 = 꺼짐**.
  마이그레이션이 역할을 만들고(이미 있으면 그대로, 권한이 없으면 건너뜀) 기본 검색 경로 · 읽기 전용 · 5초도 역할에 박음. 비밀번호는 정하지 않는다.
- **빠진 탭**: [콘텐츠 신고] 디자인 신고 → 숨기기(SUSPENDED) · 거절(기존 심사 API + reportId) + **그린 차 숨기기 · 되돌리기** `POST /admin/drawn-vehicles/{id}/hide|unhide` (`drawn_vehicles.hidden_at`, 다른 주민 화면 · 공유 몸통 API 에서 빠짐, 주인은 그대로 갖고 메일 받음, 감사 `DRAWN_VEHICLE_HIDE` · `UNHIDE`, 유저 한 화면에도 붙음 — S2 에서 건너뛴 것) ·
  [디자인 심사] 검수 대기 → 승인 · 거절 · [레이스 시즌] 목록(`GET /admin/race-seasons`) · 만들기 · 켜기 · 끝내기 · [보상 캠페인] · [DB 조회] · [대시보드]. "그림"(그림 초안 `player_creations`)은 본인만 보는 것이라 숨길 곳이 없고, 그린 차의 원본 그림이 함께 숨는다.
- 테스트: `CampaignApiTest` 6 (실행 · 정지자/운영 계정 제외 · 메일 · 감사 총액 · 미리보기 바뀜 0명 · 예산 초과 0명(단건도 같은 예산) · 한도와 대상 · 이어하기 두 번 안 줌 + 그 사이 정지 SKIPPED · 취소 · 403) ·
  `SqlConsoleApiTest` 5 (조회 · 원문 감사 · 가린 칼럼 · 원본 표 권한 없음 · INSERT/UPDATE/DELETE/DDL/CTE 쓰기 거절 · 이어 붙이기 거절 · 5초 · 500줄 · 명단 밖 403) · `AdminQueryApiTest` 4 (프리셋 모두 200 · 회원 403 · 매개변수 · 이상치 · 거절 까닭 · **명단이 비면 SQL 창 꺼짐**) ·
  `DailyMetricsApiTest` 3 (하루 집계 · 다시 돌려도 같음 · 채우기 · 대시보드 API) · `AdminContentApiTest` 2 · `AdminGuardApiTest` 에 새 API 16줄 · 프론트 `adminConsole.test.js` 6 (로그인 가드 401/403 · CSRF · 버튼 → API · CSV · 캠페인 입력).
- **사람이 할 일 (운영)**:
  1. SQL 창을 쓸 사람을 정해 `ADMIN_SQL_CONSOLE_ADMINS=<gitlab-id>,…` (비우면 꺼진 채, 정할 것 5).
  2. 운영 DB 에서 비밀번호를 정한다 (값은 사람이 만들고 어디에도 커밋하지 않음):
     `docker exec -it seoulisland-postgres psql -U <앱 DB 사용자> -d seoulisland -c "ALTER ROLE admin_readonly WITH LOGIN PASSWORD '<새 비밀번호>'"` → 같은 값을 백엔드 환경 변수 `ADMIN_READONLY_DB_PASSWORD` 에 넣고 다시 켠다.
  3. 기동 로그에 "admin_readonly 역할을 만들 권한이 없어 건너뜀" 이 보이면 (앱 DB 사용자에 CREATEROLE 이 없을 때) 슈퍼유저로 한 번:
     `CREATE ROLE admin_readonly LOGIN NOINHERIT CONNECTION LIMIT 3; GRANT CONNECT ON DATABASE seoulisland TO admin_readonly; GRANT USAGE ON SCHEMA admin_ro TO admin_readonly; GRANT SELECT ON ALL TABLES IN SCHEMA admin_ro TO admin_readonly;`
     `ALTER ROLE admin_readonly SET search_path = admin_ro; ALTER ROLE admin_readonly SET default_transaction_read_only = on; ALTER ROLE admin_readonly SET statement_timeout = '5s';`
  4. (선택) 하루 발행 예산을 바꾸려면 `ADMIN_DAILY_ISSUE_BUDGET` (기본 5천만 벨).
- 한계: 캠페인 지급은 요청 안에서 한 사람씩이라 회원 수천 명이면 수십 초 (화면 제한 2분, 끊겨도 [이어하기]). `admin_ro` 에 새 뷰를 더하면 그 마이그레이션에서 `GRANT SELECT` 를 다시 해야 한다.

**S12 결과 (2026-10-25, 로컬 숫자)** — 자세히: [S12 최종](../perf/results/S12-final-2026-10-25.md)

- 측정 (main `6ef06799` jar, 판마다 180초, 봇은 모임 분포 · v2 · 전원 이동): A 25 · 50 · 100 · 150 · v1/v2 반반 100, C 섬 50 · 100 × 방 0 · 5 · 10 (축구 · 서바이벌 · 카트), D 100 + 느린 5, F 20, **E** 30초 안에 100명 로그인 · 입장 + 첫 서버 정상 종료 → 둘째 서버로 다시 붙기 폭주, **G(줄인 판)** 섬 100 + NPC 글 대답 3명 동시(이 PC Ollama 직접, Q3_K_M, 릴레이는 끈 채).
- 부하 도구: API 응답시간(이름별 p95) · 시나리오 E(`--burst` · `--base2` · `--switch-at`) · `tools/perf/run-switch.sh`(같은 jar 두 포트 · 같은 DB · 같은 resume 비밀, 첫 서버만 측정용 `/actuator/shutdown`).
- **E-4 S0 → S12 (100명)**: 섬 tick 지연 p99 7.1ms (D 103초) → **0ms** (D-100 0 · 150명 7.3 · 전환 직후 새 서버 66.6) ✅ · 축구 · 서바이벌 16.3 → 16.8ms ✅(★ Windows 타이머) ·
  서버가 닫은 WS 20 · 52 → **0** ✅ · 유령 퇴장 · 입장 200 · 200 → **0 · 0** (전환 때도 알림 있는 입장 0) ✅ · API p95 (안 잼) → 최대 332ms · 폭주 94ms ✅ ·
  CPU 최대 2.4% → 3.2% (22코어 기준) ✅ · 섬 송신 **8,974 → 214 KB/s** ✅ · heap GC 뒤 73~83 → 76~88MB, 판 사이 늘지 않음 ✅ · 혼합 C 방 0/5/10 에 섬 tick 0~4ms 그대로 ✅.
- 그래서 **`app.island.max-players` 기본값 50 → 100** (`ISLAND_MAX_PLAYERS` 로 되돌림 가능). **D-5 게임 노드 분리는 하지 않음** (방 10개에도 섬 tick 이 그대로).
- 발견: 배포 전환 때 서버가 `reconnect{in:0~3000}` 을 보낸 뒤 1초 안에 소켓이 닫혀(Tomcat 정상 종료) 흩기가 안 먹는다 — 100명이 약 1초 뒤 0.4초 안에 한꺼번에 다시 붙음
  (로컬 100명은 전원 성공 · 중간 1.46초). 다음: `Island.onShutdown` 이 3초 남짓 소켓을 열어 두게.
- 주의: 로컬(Windows · 22코어 · 같은 PC 부하 발생기) 숫자다. 송신 1MB/s 는 v2 기준(옛 v1 화면이 반이면 1.33MB/s). 각 판 1회 · 3분.

### S12 EC2 측정 계획 (사람이 시간을 정해서 · 이번엔 하지 않음)

- **언제 · 얼마나**: 사용자 적은 시간(정할 것 6), 공지 후. 두 판만 — **50명** · **100명** (로컬은 150명까지 여유라 한계를 못 찾음 → 목표 100의 50% · 100%), 한 판 **10분 이하**. 운영 jar 그대로, 측정 계정은 미리 가입.
- **부하 발생기 PC 2~3대** (EC2 추가 없음): 100명이면 PC 3대 × 34명 (PC 하나에 봇이 몰리면 그 PC 네트워크 · CPU 가 병목). 같은 시각에 시작:
  ```bash
  # 각 PC (Node 22+, 저장소 받은 곳). --label 은 PC 마다 다르게, 운영 주소는 https/wss
  node tools/perf/loadtest.mjs --base https://<운영 도메인> --scenario A --users 34 --duration 600 --warmup 30 \
       --moving 1 --spread clusters --proto v2 --label EC2-A-100-pc1 --out EC2-A-100-pc1.json
  ```
  봇 로그인 id 는 실행마다 새로 만든다 (`r<run><i>`) → 운영 DB 에 가입 100줄이 남는다. 끝난 뒤 관리자 화면에서 정리하거나, 측정 전용 계정으로 바꿔 돌린다.
  지표(actuator)는 로그인 세션으로 읽으므로 각 PC 결과에 서버 tick · 송신 · CPU 가 같이 담긴다 (같은 값을 세 번 읽음).
  운영 nginx 가 `/actuator` 를 밖에 열지 않으면 그 칸은 비고, 서버에서 `curl -b <쿠키> http://127.0.0.1:<지금 색 포트>/actuator/metrics/tick.lag.percentile?tag=game:island&tag=phi:0.99` 로 본다.
  게임방 섞기는 한 PC 에서만 `--scenario C --rooms soccer:2,survival:2,kart:1`.
- **예상 송신**: v2 · 모임 분포 100명 ≈ 0.21MB/s → 10분 ≈ **130MB** (최악 grid 0.73MB/s → 10분 ≈ 440MB). 50명은 약 1/4. 받는 쪽 PC 당 약 2.2KB/s × 봇 수.
- **같이 볼 것**: 서버에서 `docker stats` (CPU · 메모리, 4 vCPU 기준) · 관리자 대시보드(S11) tick 지연 · 서버가 닫은 WS · 송신 · nginx 오류 로그 · `/actuator/health/readiness`.
  리눅스라 **게임방 tick 지연이 Windows 의 16ms 대신 실제 값**으로 나온다 → 축구 · 서바이벌 75ms 기준을 여기서 다시 판정.
- **멈춤 조건 (바로 Ctrl+C · 모든 PC)**: 오류율 5% 초과 · 섬 tick 지연 p99 1초 초과 · 서버 CPU 70% 가 1분 넘게 · 실제 사용자 신고 · readiness 503 · 서버 메모리 90%.
- **끝나고**: 결과 JSON 을 `docs/perf/results/ec2/` 로, 이 표(E-4)를 EC2 숫자로 한 번 더 채운다. 100명에서 실패 항목이 있으면 `ISLAND_MAX_PLAYERS=50` 으로 되돌리고 원인별(5장 · E-4 아래 줄) 다음 단계.

### 남은 일 (사람) — S1 ~ S12 모음

운영 서버 설정 · 비밀 값 · 기획 결정은 코드로 하지 않았다. 각 줄은 해당 단계 결과에 자세한 명령이 있다.

1. **`ISLAND_RESUME_SECRET`** (S1) — blue · green 두 컨테이너에 **같은 값**. 없으면 배포 뒤 공개 번호가 바뀌어 입장 알림이 다시 생김.
2. **nginx `/ws/`** (S1 · A-7) — `proxy_read_timeout 3600s` · `proxy_send_timeout 3600s` · Upgrade 헤더 (`deploy/nginx/seoulisland-ws.conf.sample`).
3. **nginx 색 고정 ws 블록 + `APP_INSTANCE_COLOR` + 활성화 스크립트 drain** (S8 · D-2 1~3) — `deploy/nginx/seoulisland-color-ws.conf.sample` · 컨테이너마다 `-e APP_INSTANCE_COLOR=blue|green` · `deploy/activate-drain.sh.sample` 의 ★ 단계.
4. **노트북 NPC** (S10) — `setx OLLAMA_FLASH_ATTENTION 1` · `setx OLLAMA_KV_CACHE_TYPE q8_0` → Ollama 다시 켜기 → `%USERPROFILE%\.seoulisland-relay.env` 에
   `NPC_RELAY_MODEL=hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q3_K_M` · `NPC_RELAY_BACKUP=false` · `NPC_RELAY_SLOTS=2` → 릴레이 다시 켜기.
5. **NPC 말투 블라인드 비교 20개** (S10) — [`npc-quant-2026-10-25.md`](../ops/npc-quant-2026-10-25.md) 의 20개를 사람이 판정 (데스크탑도 Q3 로 내릴지).
6. **SQL 창** (S11) — `ADMIN_SQL_CONSOLE_ADMINS=<gitlab-id>,…` · 운영 DB 에서 `ALTER ROLE admin_readonly WITH LOGIN PASSWORD '…'` → `ADMIN_READONLY_DB_PASSWORD` (권한 없으면 슈퍼유저로 역할 만들기, S11 결과 3번).
7. **약관 · 개인정보 문구** (S4 · 정할 것 2) — 신고하면 최근 채팅이 증거로 저장된다는 안내.
8. **경제 결정** (S9 · D-3) — 회원 미니게임 벨 한 판 최대 2,000 · 하루 게임 보상 3,000 공유가 맞는지 (`GameCatalog` · `DailyGameRewardCap`), 포커 바이인 벨(`POKER_BUY_IN`, 지금 0), 옛 클라이언트 점수 유예 끝(`GAMES_LEGACY_SUBMIT_UNTIL` 2026-11-01).
9. **정원 100 배포 확인** (S12) — 운영 env 에 `ISLAND_MAX_PLAYERS=50` 이 직접 적혀 있으면 지우거나 100 으로. 그다음 위 **EC2 측정 계획** 두 판.
10. **화면 확인 (★)** — S5 두 브라우저 80~200m 거리 움직임 · 멀리 갔다 와도 "집에 갔어요" 없음, S6 v1 · v2 섞어도 서로 보임(`localStorage['seoulisland.proto']='1'`),
    S7 다섯 게임 한 판씩 + 다른 탭 · 와이파이 끊었다 켜기, S8 배포 중 축구 판이 끝까지 감, S3 버그 신고 · S4 플레이어 신고 · S11 대시보드 · 캠페인 한 번씩, S12 섬에 실제로 여러 명 들어가 보기.

## 5. 위험과 대응

| 위험 | 대응 |
|---|---|
| 유예 20초 동안 이미 나간 사람이 서 있음 | 움직임이 멈춘 채 💤 없이 20초 — 짧고, `bye` 로 나가면 즉시 퇴장 |
| 고정 공개 번호로 사람을 추적 | HMAC(서버 비밀) 라 playerId 를 거꾸로 못 구함. 손님 토큰은 1시간 만료 |
| 바이너리 프로토콜 버그로 위치가 틀림 | v1/v2 같이 받기 · 기능 플래그(`app.island.proto-v2`)로 끌 수 있게 · 왕복 테스트 |
| 거리 거르기로 먼 친구가 안 보임 | roster 로 목록 · 미니맵 점은 유지 (5초) |
| drain 이 길어져 배포가 늦어짐 | 최대 10분 · 시간 초과 판은 참가 보상으로 마감 |
| 티켓 검증이 정상 고수 기록을 막음 | 초당 최대 점수는 지금 기록 분포의 상위 0.1% 위로 넉넉히, 거절은 로그로 모아 조정 |
| 읽기 전용 SQL 로 개인정보 노출 | 가린 뷰만 · 최고 관리자만 · 원문 감사 · 결과 500줄 |
| 채팅 로그 저장의 개인정보 부담 | 기본은 신고 증거만 저장 (상시 저장은 정할 것 2) |
| 낮은 양자화 모델의 말투 품질 저하 | PC 마다 판 선택 · 블라인드 비교 · 떨어지면 그 PC 만 보조로 |
| 부하 테스트가 운영 사용자에게 영향 | 운영 측정은 짧게 · 시간 공지 · 자동 중단 |

## 6. 이번에 하지 않는 것

- Redis · Kafka · 쿠버네티스 · EC2 추가 (E장 숫자가 부를 때 별도 설계)
- 섬 나누기(채널 · 샤드) — 100명 목표 안에서는 하지 않음. E-4 를 못 넘을 때 다음 설계
- 관리자 2인 승인 · 다단 권한(RBAC) — admin-console 결정대로 한도로 사고 크기를 묶음
- 자산(차 · 집) 회수 — admin-console P4 로 남김
- 관리자 화면에서 DB 직접 쓰기

## 7. 정할 것

1. **퇴장 유예 시간** 20초 · 자리 비움 정리 10분 (지금 안)
2. **채팅 로그 저장**: 신고 증거만(지금 안, 개인정보 부담 최소) vs 최근 7일 전부 저장(관리자 조회 편함, 개인정보 처리 방침 갱신 필요)
3. **거리 거르기 값** 가까움 80m · 중간 200m (E장 측정 후 조정)
4. **옛 클라이언트 점수 제출** 1주 유예 뒤 끊기 (지금 안)
5. **읽기 전용 SQL 창**을 쓸 최고 관리자 명단 — S11 에서 기능은 됨, 명단(`ADMIN_SQL_CONSOLE_ADMINS`)은 비어 있어 꺼진 채 (사람이 채움)
6. **운영 부하 측정 시간대** (사용자 적은 시간)
