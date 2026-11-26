# 동글서울 구조 분석 (부하 테스트용)

- 분석 기준: `master` `461943da8` (2026-11-26). 경로는 저장소 루트 기준이고, 백엔드 소스는 `backend/src/main/java/com/ssafy/seoulisland/` 를 `…/` 로 줄여 쓴다.
- 여기 적은 것은 모두 실제 코드 · 설정에서 확인한 것이다. 확인하지 못한 것은 **미확인**으로 적었다.

## 1. 한눈에 보기

| 서비스 | 기술 | 하는 일 | 통신 | 포트 | 의존 | 배포 | 테스트 중요도 |
|---|---|---|---|---|---|---|---|
| 백엔드 (`backend/`) | Spring Boot 4.0.8 · Java 21 · Tomcat | 인증 · 경제 · 부동산 · 퀘스트 · NPC · 섬/게임방 실시간 전부 (한 프로세스) | HTTP + 순수 WebSocket | 8080 (로컬), 운영은 8081/8082 blue/green | PostgreSQL 16 · S3 호환 저장소 | EC2 한 대(4 vCPU) | **높음** |
| 역할 노드 (같은 jar) | `APP_ROLES=arena|racing` | 축구 · 서바이벌 · 오리배 / 레이싱 방 | HTTP + WebSocket | 8083~8086 | 같은 DB | 같은 EC2 | 중간 (이번 범위 밖) |
| 프론트 (`frontend/`) | React + Vite + three.js | 3D 화면 | — | 5173 | 백엔드 | nginx 정적 파일 | 낮음 (서버 부하 아님) |
| AI Worker (`ai-worker/`) | Python · GPU | 사진 → 3D 자동차(GLB) 생성 | 백엔드를 폴링 (`/internal/v1`) | — | GPU | GPU PC | 낮음 (이번 범위 밖) |
| NPC 릴레이 (`npc-relay/`) | Python | GPU PC 의 Ollama 를 백엔드에 연결 | 백엔드를 long-poll | — | Ollama | GPU PC | 높음 (AI) |
| NPC 목소리 (`npc-voice/`) | Python · faster-whisper · MeloTTS | 음성 ↔ 글 | HTTP | 8790 | — | docker (선택) | 낮음 |
| 에이전트 (`agents/`) | Node | 사람처럼 로그인해서 섬에 들어오는 AI 주민 | HTTP + WebSocket | — | 백엔드 | — | 중간 |
| PostgreSQL | 16 | 모든 영속 데이터 + **로그인 세션** | JDBC | 5432 | — | docker / EC2 | **높음** |

- **없는 것 (코드로 확인)**: Redis · Kafka · 메시지 브로커 · STOMP/SockJS · JWT · Prometheus/Grafana · 백엔드 Dockerfile.
  `backend/build.gradle` 에 `micrometer-registry-prometheus` 가 없고 Micrometer 는 actuator 로만 들어온다.
- 수평 확장: 없음. 섬(`/ws/island`)은 프로세스 메모리에 있고 인스턴스는 역할마다 하나다 (`…/ops/role/RoleRouteFilter.java`).

```mermaid
flowchart LR
  B[브라우저<br/>React + three.js] -->|HTTPS /api/v1/**| N[nginx]
  B -->|WSS /ws/island · /ws/게임/방| N
  N --> M[백엔드 main<br/>Spring Boot · Tomcat 200 스레드]
  N --> A[백엔드 arena · racing<br/>같은 jar]
  M -->|JDBC · Hikari 20| P[(PostgreSQL 16<br/>데이터 + 세션)]
  A --> P
  M -->|S3 API| S[(Object Storage)]
  R[npc-relay<br/>GPU PC] -->|long-poll claim| M
  R --> O[Ollama<br/>kanana 1.5 8B]
  W[ai-worker<br/>GPU PC] -->|폴링| M
  G[agents<br/>AI 주민] -->|HTTP + WS| N
```

## 2. 성능에 영향을 주는 설정 (`backend/src/main/resources/application.yml`)

| 항목 | 값 | 위치 |
|---|---|---|
| Tomcat 스레드 | `threads.max 200` · `accept-count 100` · `connection-timeout 20s` | 63~73행 |
| Tomcat `max-connections` | 설정 없음 (Spring Boot 기본값) | — |
| 응답 압축 | **`server.compression` 설정 없음** (운영 nginx 의 gzip 은 저장소에 없어 미확인) | — |
| DB 풀 (Hikari) | `maximum-pool-size 20` · `minimum-idle 20` · `connection-timeout 30s` | 16~21행 |
| JPA | `open-in-view false` · `default_batch_fetch_size 50` | 22~32행 |
| 세션 | Spring Session JDBC · 7일 · 쿠키 `SEOULISLAND_SESSION` | 40~44행, `…/identity/auth/SecurityConfig.java:190-207` |
| 스케줄러 | `SCHEDULING_POOL_SIZE 6` · 실시간 tick 스레드 `REALTIME_TICK_THREADS 10` | 57~58, 181행 |
| 요청 제한 | 쓰기 60회/분 · 읽기 600회/분 (사람별, 로그인 전은 IP별) · 메모리 고정 창 | 504~510행, `…/global/ratelimit/RateLimitFilter.java` |
| 섬 | 정원 100 · tick 100ms · 가까운 거리 80m(10Hz) · 중간 200m(2Hz) | 218~246행 |
| NPC | 모델 `kanana-1.5-8b Q4_K_M` · 타임아웃 15s · 대화 20회/분 | 518~522행 |

요청 한 건이 반드시 거치는 것:
1. `RateLimitFilter` (메모리)
2. 세션 조회 — `spring_session` 테이블 (DB)
3. `AccountStatusFilter` — 계정 탈퇴 여부 `SELECT EXISTS …` (DB, `…/identity/auth/AccountStatusFilter.java:24-26`)
4. 컨트롤러 → 서비스 → `JdbcClient`/JPA (DB)

즉 **가장 가벼운 조회도 DB 를 최소 2~3번** 다녀온다.

## 3. 인증

- 세션 쿠키 방식. `POST /api/v1/auth/login {loginId, password}` → `Set-Cookie: SEOULISLAND_SESSION` (`…/identity/auth/AuthController.java:94`).
- 비밀번호는 bcrypt (`SecurityConfig.java:213-216`) → 로그인 한 번이 CPU 를 쓴다.
- 이미 세션이 있는 채로 로그인하면 세션 id 를 바꾼다 (`AuthController.java:101-108`).
  → 부하 스크립트는 **로그인마다 빈 쿠키 통**을 써야 한다 (안 그러면 앞 계정의 세션이 죽는다. 실제로 첫 실행에서 겪었다).
- prod 프로필은 쿠키가 `Secure` → http 로 잴 때는 `Cookie` 헤더를 직접 붙인다.
- CSRF 는 일부 경로만 (`/market · /fishing · /casino · /home-sites/purchase …`, `SecurityConfig.java:72-86`). 이번에 쓴 경로에는 없다.

## 4. 테스트 대상 API (실제 컨트롤러에서 확인)

`@RestController` 는 147개다. 관리자 · 에이전트 전용은 뺐다.

| API | Method | 기능 | 인증 | DB | 우선순위 | 고른 이유 |
|---|---|---|---|---|---|---|
| `/api/v1/auth/login` | POST | 로그인 | X | O | S | 접속 폭주 때 bcrypt 가 CPU 를 먹는다 |
| `/api/v1/me` | GET | 내 계정 · 주민 | O | O | S | 화면이 가장 자주 부른다 |
| `/api/v1/me/wallet` · `/me/inventory` | GET | 지갑 · 가방 | O | O | S | 구매 · 보상 뒤마다 다시 읽는다 |
| `/api/v1/quests` | GET | 퀘스트 목록 (~20KB) | O | O | A | 응답이 크고 자주 연다 |
| `/api/v1/properties` | GET | 부동산 매물 (~13KB) | O | O | A | 매물마다 조건을 계산한다 |
| `/api/v1/customization/items` | GET | 옷 가게 목록 (~92KB) | O | O | A | 큰 응답 · 압축 없음 |
| `/api/v1/vehicle-models` | GET | 자동차 목록 (~147KB) | X | O | A | 큰 응답 · 압축 없음 |
| `/api/v1/npcs/plan` | GET | 주민 하루 계획표 (~276KB) | X | 미확인 | A | 가장 큰 응답 · 접속 때마다 받는다 |
| `/api/v1/cafe-orders` | POST | 카페 주문 (코인 −45) | O | O | S | 가장 단순한 코인 쓰기 → 경제 쓰기 경로의 기준 |
| `/api/v1/me/customization/purchases` | POST | 옷 구매 | O | O | A | 가방 + 코인 |
| `/api/v1/property-parcels/{id}/purchase` | POST | 부동산 구매 | O | O | S (정합성) | 하나뿐인 자원을 두고 경쟁 |
| `/api/v1/npcs/{code}/chat` | POST | NPC 대화 (LLM) | O | O | S (AI) | LLM 이 요청 스레드를 잡고 있다 |
| `/ws/island` | WS | 섬 실시간 | 쿠키 | — | S (실시간) | 동글서울의 핵심 |

경제 쓰기는 모두 같은 틀이다 (`…/mvp/BusinessOperations.java:24-58`, `…/economy/CoinLedger.java:45-46`):

```
Controller → @Transactional Service
  → SELECT … FROM players WHERE account_id=? FOR UPDATE      (산 사람 행 잠금)
  → business_operations 에서 (사람, 종류, 멱등 키) 조회 · 없으면 STARTED 로 넣기
  → UPDATE players SET coin_balance = coin_balance - ? WHERE id=? AND coin_balance >= ?   (조건부 차감)
  → coin_transactions 원장 기록 → COMMITTED
```

부동산 구매는 매물 행도 `FOR UPDATE` 로 잠근다 (`…/property/PropertyService.java:107`).

## 5. 실시간 (WebSocket)

- **순수 WebSocket** (`@EnableWebSocket`). STOMP · SockJS · Socket.IO 아님 (`…/island/IslandConfig.java:11-31`).
- 주소 `/ws/island`. 인증은 로그인 세션 쿠키, 허용 Origin 만 받는다 (`application.yml:178`).
- 클라이언트 전송 주기: **100ms** (`frontend/src/game/net.js:66-68` `SEND_EVERY = 100`), 자세가 안 바뀌면 2초마다 한 번.
- 서버 tick: **100ms 고정** (`…/island/Island.java:2280-2290`).
- 메시지: 입장 · 채팅 등은 JSON, 위치는 **바이너리** (`…/island/IslandWire.java`, move 9~18B, state 는 주민마다 바뀐 칸만).
- 방송 범위: **관심 영역(AOI)** — 80m 안 10Hz · 200m 안 2Hz · 그 밖은 5초마다 명단만 (`…/island/IslandAoi.java`).
  단, 채팅 · 입장 · NPC 대사 같은 사건은 섬 전체에 보낸다 (`Island.java:3031-3038`).
- 보내기 줄(backpressure): 접속마다 `IslandOutbox` — 사건 200개가 밀리면 그 접속만 끊고(4008), 위치는 최신 것만 남긴다 (`…/island/IslandOutbox.java`).
- 동시성: 주민 목록은 `LinkedHashMap` 하나, 바꾸는 일은 모두 Island 객체 하나의 `synchronized` 로 지나간다 (사실상 전역 잠금 하나).
- 같은 계정으로 두 번 들어오면 앞 접속을 내보낸다 → 가상 사용자마다 계정이 달라야 한다.
- 게임방 소켓은 따로 있다 (`/ws/soccer|survival|duckboat|battle|racing|kart-race/{방}`, 50ms tick). 이번 범위 밖 (`tools/perf/realtime.mjs` 가 이미 다룬다).

## 6. AI NPC

```
POST /api/v1/npcs/{code}/chat
  → 사람별 제한(20회/분) → 의도 분류 → 유대 조회(DB)
  → LLM 주민인가? 자리(seat)가 있는가? 차단기가 닫혀 있는가?
       아니면 → 쪽지(미리 쓴 대사)로 바로 답 (mode:"rest")
  → 프롬프트 = 인물 설정 + 예시 + 비슷한 예시(임베딩 호출) + 최근 6턴 + 기억(DB) + 상황
  → llm.complete()   ← Tomcat 요청 스레드에서 동기 호출 · 스트리밍 없음 · 타임아웃 15초
  → 다듬기 · 금칙어 → 기록(DB 2회) → 응답 + 섬 전체에 대사 방송
```

- LLM 은 유료 API 가 아니라 **로컬 Ollama** 다 (`…/npc/OllamaNpcLlm.java`). 운영은 GPU PC 가 가져가는 릴레이 방식(`…/npc/NpcRelay.java`, 대기열 32).
- 동시성 장치: 사람별 제한, 자리 수(직접 모드는 제한 없음 · 릴레이는 PC당 4), 차단기(연속 3번 실패 → 30초 열림), 실패하면 쪽지로 대답(503 을 내지 않는다).
- **전용 스레드 풀이 없다** — LLM 을 기다리는 동안 Tomcat 스레드(최대 200)를 하나씩 잡고 있다.
- 스트리밍이 없어 **첫 토큰 시간(TTFT)은 잴 수 없다**. 토큰 수도 백엔드 응답에는 없다 (Ollama 를 직접 부르면 볼 수 있다).
- 실행 중 가짜 LLM 프로필은 없다. 대신 `NPC_MODE=relay` 에 릴레이를 붙이지 않으면 모든 대답이 쪽지로 간다 → "LLM 을 뺀 백엔드만" 잴 때 이걸 쓴다.

## 7. 이미 있던 성능 도구

- `tools/perf/` — Node 로 만든 부하 도구 (`loadtest.mjs` · `realtime.mjs` · `run-local.sh` …) 와 결과 문서 `docs/perf/`.
  k6 · Prometheus · Grafana 는 없었다.
- 이번 k6 환경은 `tools/perf/run-realtime.sh` 의 격리 방식(전용 DB · 포트 18080 · prod 프로필 jar)을 그대로 따른다.
- 계측: actuator metrics 에 `tick.time` · `tick.lag` · `ws.connections` · `ws.sent.bytes` · `hikaricp.*` · `jvm.*` 이 이미 있다 (`…/ops/RealtimeMeters`).
  → Prometheus/Grafana 를 새로 세우지 않고 actuator 를 2초마다 읽어 CSV 로 남겼다 (`performance/run/sample.mjs`).

## 8. 테스트 위험 요소와 막은 방법

| 위험 | 막은 방법 |
|---|---|
| 운영 서버에 부하 | `lib/config.js` 가 운영 · 스테이징 주소를 거부하고, 로컬이 아니면 `PERF_ALLOW_REMOTE=yes` 를 요구한다 |
| 개발 DB 오염 | 측정 전용 DB `seoulisland_k6` 만 쓴다. 스크립트가 DB 이름을 검사한다 |
| 실제 계정 변경 | 테스트 계정 `k6u0001…` 만 만든다. 비밀번호는 무작위로 만들어 Git 밖(`run/.state/`)에 둔다 |
| 유료 AI 비용 | LLM 은 로컬 Ollama (비용 0). 외부 유료 API 호출 없음 |
| 끝없는 부하 | 모든 단계에 시간 · VU 상한, 실패율 10% 가 넘으면 자동 중단 |
| 요청 제한에 걸려 숫자가 왜곡 | 가상 사용자가 모두 127.0.0.1 이라 로그인 전 요청이 IP 하나로 묶인다 → 측정 서버만 쓰기 상한을 올린다 (전 · 후 같은 값) |
