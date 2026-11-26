# 동글서울 성능 · 부하 테스트 (k6)

로컬 PC 에서 백엔드 한 대를 따로 띄우고 k6 로 부하를 걸어 "어디가 먼저 막히는지"를 찾는 도구 모음이다.
결과와 분석은 `reports/` 에 있다.

| 문서 | 내용 |
|---|---|
| [reports/architecture-analysis.md](reports/architecture-analysis.md) | 코드로 확인한 구조 · 성능에 영향을 주는 설정 |
| [reports/test-plan.md](reports/test-plan.md) | 무엇을 · 어떤 단계로 · 어떤 기준으로 쟀는지 |
| [reports/test-results.md](reports/test-results.md) | 실측 결과 표 |
| [reports/bottleneck-analysis.md](reports/bottleneck-analysis.md) | 병목과 근거 |
| [reports/optimization-results.md](reports/optimization-results.md) | 고친 것과 전 · 후 비교 |
| [reports/portfolio-summary.md](reports/portfolio-summary.md) | 한 장 요약 |

## 안전 규칙 (스크립트가 강제한다)

- **운영 · 스테이징 주소는 거부한다.** `lib/config.js` 가 `k15b206.p.ssafy.io` · `jngbnmn.com` · `161.33.196.255` 를 만나면 바로 멈춘다.
  localhost 가 아닌 주소는 `PERF_ALLOW_REMOTE=yes` 를 줘야만 돈다.
- **개발 DB 를 쓰지 않는다.** 측정 서버는 전용 DB `seoulisland_k6` · 버킷 `seoulisland-k6` · 포트 `18080` 만 쓴다.
  DB 이름이 `seoulisland_k6` 로 시작하지 않으면 실행 도구가 멈춘다.
- **모든 단계에 상한이 있다.** VU · 시간은 `lib/profiles.js` 에 고정돼 있고, 실패율이 10% 를 넘으면 30초 뒤 스스로 멈춘다.
- **비밀값을 남기지 않는다.** 테스트 계정 비밀번호는 실행 때 무작위로 만들어 `run/.state/` 에 두고(Git 제외), 결과 파일에는 쿠키 · 비밀번호를 쓰지 않는다.
- **유료 API 를 부르지 않는다.** AI NPC 는 LLM 없는 경로(mock) 또는 로컬 Ollama 로만 잰다.

## 준비물

- Docker (저장소의 `docker compose` 로 `seoulisland-postgres` · `seoulisland-objectstorage` 가 떠 있어야 한다)
- JDK 21, Node 20+, [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) (Windows: `winget install GrafanaLabs.k6`)
- 루트 `.env` (DB 비밀번호를 읽는다. 다른 곳에 있으면 `PERF_ENV_FILE=<경로>`)
- Windows 는 Git Bash 에서 실행한다.

## 처음부터 한 판 돌리기

```bash
# 1) 측정할 버전을 jar 로 만든다
(cd backend && ./gradlew bootJar -x test)

# 2) 측정 서버를 띄운다 (전용 DB 를 새로 만든다. 이어 쓰려면 PERF_FRESH_DB=0)
bash performance/run/start-server.sh backend/build/libs/<이름>.jar before

# 3) 테스트 계정 200개를 만들고 코인을 넣는다 (경제 테스트용)
bash performance/run/seed.sh 200 1000000

# 4) 측정 (script · profile · label)
bash performance/run/k6.sh smoke smoke before-smoke
bash performance/run/k6.sh api-load baseline before-baseline     #  5 VU · 1분
bash performance/run/k6.sh api-load load before-load             # 20 VU · 3분
bash performance/run/k6.sh api-load high before-high             # 50 VU · 5분
bash performance/run/k6.sh api-load stress before-stress         # 25→100 VU
bash performance/run/k6.sh api-spike s100 before-spike-100       # 100명 동시 로그인
bash performance/run/k6.sh websocket-load c50 before-ws-50       # 섬 동시 접속 50
bash performance/run/economy.sh before-economy                   # 경제 동시성 + DB 정합성

# 5) 결과 한 줄 요약
node performance/run/report.mjs performance/results/load/before-high

# 6) 끝나면 서버를 내린다
bash performance/run/stop-server.sh
```

"처리 한계"(생각 시간 없이 계속 요청)를 잴 때는 사람별 요청 상한을 풀고 서버를 띄운다.

```bash
PERF_FRESH_DB=0 PERF_RATE_LIMIT=1000000 RATE_LIMIT_MAX_READ_REQUESTS=1000000 \
  bash performance/run/start-server.sh <jar> before-capacity
bash performance/run/k6.sh api-load cap50 before-cap-50 -e THINK_MAX=0
```

AI NPC 는 서버를 NPC 모드로 다시 띄운다.

```bash
# LLM 없는 경로 (서버 자체 비용만)
NPC_MODE=relay PERF_FRESH_DB=0 bash performance/run/start-server.sh <jar> before-npc-mock
bash performance/run/k6.sh npc-load mock before-npc-mock
# 로컬 Ollama (GPU 한 장의 실제 추론)
NPC_MODE=direct PERF_FRESH_DB=0 bash performance/run/start-server.sh <jar> before-npc-llm
bash performance/run/k6.sh npc-load llm before-npc-llm
```

## 폴더

```
performance/
  lib/        config(주소 검사) · auth(로그인) · profiles(부하 단계) · summary(결과 저장)
  scripts/    smoke · api-load · api-spike · websocket-load · npc-load · economy-concurrency · seed
  run/        start-server · stop-server · seed · k6(실행+자원 표본) · economy · sample.mjs · report.mjs
  results/    <group>/<label>.summary.json · .resources.csv · .resources.json · .txt
  reports/    분석 문서
```

## 결과 파일 읽는 법

- `*.summary.json` — k6 지표와 실행 조건(프로필 · VU · 시간 · 주소). 엔드포인트별 지연은 `http_req_duration{name:...}`.
- `*.resources.csv` — 2초마다 뜬 서버 표본: CPU · 힙 · 스레드 · GC · DB 연결 풀(사용 중 · 대기) · WebSocket 접속 수 · tick 시간 · PostgreSQL 연결 상태.
- `*.resources.json` — 위 표본의 평균 · 최대 · 처음 · 마지막.
- RPS = 초당 HTTP 요청 수. TPS = 초당 성공한 경제 거래 수(`biz_tx`: 카페 주문 · 옷 구매).

## 알아둘 한계

- 부하 발생기(k6) · 백엔드 · PostgreSQL 이 **한 PC** 에서 돈다. 절대 수치가 아니라 "전 · 후 비교"와 "어느 지표가 먼저 나빠지는지"로 읽는다.
- 가상 사용자가 모두 `127.0.0.1` 이라 IP 기준 요청 상한을 측정용으로 올렸다 (`PERF_RATE_LIMIT`). 전 · 후 같은 값을 쓴다.
- Tomcat 사용 중 스레드 수는 actuator 에 나오지 않아 `미측정` 이다 (`server.tomcat.mbeanregistry` 꺼짐).
