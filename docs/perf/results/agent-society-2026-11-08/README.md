# 150명 측정 · 서버 안정성 실험 — 세팅 완료, 본 실험 미실행 (2026-11-08)

지시: `문종빈/1108/4_측정_서버안정성_실험_Claude프롬프트.md`.
**이번 단계는 세팅까지만 했다.** 사용자가 "실제 실험은 지금 말고 세팅만" 하라고 해서 10·30·75·150명 반복 측정과
폭주 · 분산 비교는 돌리지 않았다. 아래 숫자는 **계측이 채워지는지 보는 dry-run 숫자**이고 성능 결과가 아니다.

## 1. 준비돼 있던 도구 (그대로 다시 씀)

| 도구 | 하는 일 |
|---|---|
| `tools/perf/loadtest.mjs --scenario A~F` → `realtime.mjs` | 봇이 가입 · 로그인 · 섬 WebSocket 접속 · 이동. E = 접속 폭주 (`--burst 초`) |
| `tools/perf/run-realtime.sh` | 판마다 측정 DB(`seoulisland_perf`)를 새로 만들고 jar 를 18080 에 띄운 뒤 한 판 돌리고 내림 |
| `ramp.mjs` · `ramp-workers.mjs` · `compare.mjs` | EC2 단계 부하 · 섬 일꾼 수 실험 · 옛 생성 흐름 비교표 (이번 매트릭스에는 안 씀 — 운영 EC2 전용 · 옛 결과 형식) |
| 관리자 평가 API | `GET /admin/agents/evaluation`, 스냅샷 · compare, `ai-usage`, `population-fill` (eval-v2 · failure-v1) |
| `agents/runner.mjs` | 실제 NPC 실행기 |

## 2. 새로 보탠 계측 · 도구 (새 부하 발생기는 없음)

| 파일 | 내용 |
|---|---|
| `realtime.mjs` (수정) | Hikari active · pending · timeout · max, 서버 uptime(재시작 감지), heap 최대값, 폭주 포함 CPU · heap 최고점 · `--guard` 중단 기준 · `--api-every s`(정상 구간에도 입장 API 4개를 주기적으로 불러 API p50/p95/p99 가 쌓이게) · E 의 `onlineAllMs`(N명 모두 welcome 까지) · `recoveryMs` |
| `agent-society.mjs` (새) | 중단 판정 `stopReason`, 판 → 핵심 숫자, 3회 중앙값 · 범위 → `summary.csv` · `summary-table.md`, 비밀 없는 `config.json` |
| `run-society.sh` (새) | `run-realtime.sh` 를 조건별로 반복하는 매트릭스 (dry · normal · start). 중단 기준에 걸리면 즉시 멈추고 서버 로그 전체를 `system/` 에 보존, `STOPPED.txt` 에 이유 |
| `npc-quality.mjs` · `run-npc-quality.sh` (새) | 관리자 `population-fill` 로 NPC 카드를 만들고 실제 `agents/runner.mjs` 를 돌려 평가 스냅샷 전후 + 같은 창 SQL(B1 · B2 · B4 · B5 · B7 + 실패 뒤 회복 · stuck 하트비트) |
| `browser-fps.mjs` (새) | 실제 Chrome(CDP)으로 게임 dev 서버에 들어가 같은 자리 · 같은 창 크기에서 rAF 간격 → 평균 FPS · 하위 1% FPS · frame time p50/p95/p99 · long task · JS heap · draw call · 보이는 다른 사람 수 · WebGL 렌더러 · 캡처 |
| `frontend/tests/agent-society-perf.test.js` | 중단 기준(양쪽 경로) · 집계 · 회복 시간 · FPS 통계 · NPC 지표 계산 테스트 9개 |

### 지표 gap 표 (문서 요구 → 어디서)

| 요구 지표 | 출처 | 상태 |
|---|---|---|
| 오류율 · API p50/p95/p99/max | `realtime.mjs api` (+ `--api-every`) | 보강함 (전에는 정상 구간 API 가 없었음) |
| WebSocket 비정상 종료 | `clients.closedByServer` · `server.serverClosed` | 있었음 |
| DB pool timeout · active · pending | `server.hikari` | **새로** |
| CPU · heap · 회복 시간 | `server.cpu*` · `heapPeakAllMB` · `burst.recoveryMs` | 일부 새로 |
| 서버 재시작 | `server.restarts` (uptime 감소) | **새로** |
| 온라인 완료 시간 | `burst.onlineAllMs` | **새로** |
| 중복 claim · 결제 | 옛 생성 흐름(`loadtest.mjs` 기본) · NPC `duplicateRate` | 실시간 시나리오에는 결제가 없음 → NPC 쪽에서 봄 |
| verified success · start lag · recovery · stuck · 반복 대화 · AI 지연/비용 | `npc-quality.mjs` | **새로** (recovery = 실패 뒤 같은 에이전트의 다음 DONE 이 창 안에 있음) |
| 평균 · 하위 1% FPS · frame time p95 | `browser-fps.mjs` | **새로** |

## 3. dry-run 결과 (계측 확인용, 성능 결론 아님) — `dry-run/`

| 판 | 결과 |
|---|---|
| 1명 60초 · 10명 300초 (A) | 모든 필드 채워짐. 오류 0, Hikari timeout 0, pending 0, active 최대 10~13/20, 서버 재시작 0 |
| 폭주 10명 (5초) / 분산 10명 (30초) | 전원 온라인 5.1초 / 27.4초, 입장 p95 852 / 559ms, 회복 7.6 / 5.1초 |
| NPC 5명 (워밍업 90초 · 측정 120초) | 카드 채우기 · 실행기 · 스냅샷 · SQL 모두 동작. 실패 7건 전부 `PATH_NOT_FOUND` (같은 날 develop 에 들어간 길찾기 수정 이전 코드) · AI 호출 0 (로컬에 AI 릴레이 없음 → 규칙 모드) |
| 브라우저 10명 (헤드리스 Chrome, 1600×900) | 평균 21.5 FPS · 하위 1% 4.4 · p95 83ms · 다른 사람 10명. **Intel Arc 내장 GPU** 로 그려짐 (RTX 4050 아님) |

눈에 띈 점 (본 실험에서 확인할 가설): 10명 판에서 섬 tick 지연 p99 최대 4.8초가 한 번 나왔다. 같은 시간 PC 전체 CPU 가 이미 50~65%
(다른 프로그램)라 서버 문제인지 잡음인지 이 한 판으로는 가를 수 없다.

## 4. 본 실험 실행 방법 (그대로 복사)

전제: docker `seoulisland-postgres` · `seoulisland-objectstorage` 가 떠 있고, 18080 · 5173 포트가 비어 있다. 개발 DB · 운영 서버는 안 건드린다.

```bash
cd backend && ./gradlew bootJar -x test && cp build/libs/seoul-island-backend-1.0.0.jar /c/perf/society.jar && cd ..
export PERF_ENV_FILE=/c/S15P31B206/.env SOCIETY_LOG_DIR=/c/perf/logs   # 워크트리에 .env 가 없을 때
R=docs/perf/results/agent-society-2026-11-XX

# 1) 일반 부하 10·30·75·150 × 3회 (10·15·20·30분) — 약 4시간
bash tools/perf/run-society.sh /c/perf/society.jar $R normal
# 2) 150명 폭주(5초) vs 분산(150초) × 3회 번갈아, 판당 10분 — 약 1시간 10분
bash tools/perf/run-society.sh /c/perf/society.jar $R start
# 3) NPC 품질 10·30·75·150 (워밍업 5분 · 측정 15분), 서버 부하 판과 따로
for n in 10 30 75 150; do for r in 1 2 3; do bash tools/perf/run-npc-quality.sh /c/perf/society.jar npc-$n-r$r $n 300 900 $R/agent-eval; done; done
# 4) 브라우저 FPS: 봇 N명을 띄워 둔 채 (같은 자리 · 같은 창)
bash tools/perf/run-realtime.sh /c/perf/society.jar fps-bots-150 A 150 900 /c/perf/fps --spread clusters --moving 0.5 &
(cd frontend && BACKEND_PORT=18080 npx vite --port 5173) &     # 서버 CORS 허용 주소가 5173 이라 5173 이어야 함
node tools/perf/browser-fps.mjs --app http://localhost:5173 --seconds 60 --label fps-150-r1 --out $R/browser/fps-150-r1.json
```

- 중단 기준(오류율 5% · API p95 5초 2구간 연속, CPU 95% 5분, DB pool timeout, 재시작, 응답 없음, heap 98%)에 걸리면 매트릭스가 멈추고
  `STOPPED.txt` · `system/<판>.server.log` 를 남긴다. 기준을 낮춰 다시 성공 처리하지 않는다.
- 같은 판 이름의 결과가 있으면 건너뛰므로, 중간에 끊겨도 같은 명령으로 이어서 돌릴 수 있다.
- 노트북에서 브라우저가 내장 GPU 를 쓰면 Windows 그래픽 설정에서 Chrome 을 "고성능"으로 바꾸고 결과의 `webglRenderer` 로 확인한다.

## 5. 미실행 · 한계

- **미실행 (사용자 지시)**: 10·30·75·150명 3회 반복, 150명 폭주 · 분산 비교, NPC 10~150명, 브라우저 30 · 75 · 150명.
- **운영 서버**: 재시작 · 장애 주입 · 대량 부하 없음. `--base2` · `--switch-at`(서버 종료) 옵션도 쓰지 않았다.
- **같은 PC**: 서버 · DB · 부하 발생기 · 브라우저가 한 PC 를 나눠 쓴다. 상대 비교로만 읽는다. 다른 프로그램이 CPU 50~65% 를 쓰고 있었다 (`system/*.log-summary.txt` 의 `pc_load_before_pct`).
- **AI 지연 · 비용**: 로컬에 AI 릴레이가 없어 0건. 운영과 같은 릴레이를 붙여야 의미 있는 값이 나온다.
- **20초 stuck**: 하트비트가 1분 간격이라 20초 단위로는 못 잰다. 하트비트 중 `stuck_reason` 이 있는 비율과 평가기의 10분 `stalls` 로 대신한다.
- **dev 서버 화면 깨짐 (별도 MR !1913)**: develop · master 의 `engine.js` 가 지워진 `boatFishingBlockedText` 를 import 해 vite 개발 서버에서 게임이 하얗게 떴다.
  운영 빌드는 경고만 나고 지나가 운영 영향은 없다. FPS dry-run 은 이 수정 위에서 했다.
