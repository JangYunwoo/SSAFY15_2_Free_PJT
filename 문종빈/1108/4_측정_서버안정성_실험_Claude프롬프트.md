# 4. 측정·서버 안정성 — 150명 실험 설계와 Claude 실행 프롬프트

작성일: 2026-11-08
기준 브랜치: 최신 `origin/develop`
목표: “150명이 된다”가 아니라 **어떤 조건에서 얼마나 안정적인지**, 느려지는 원인이 서버·DB·WebSocket·브라우저·에이전트 중 어디인지 객관적으로 증명한다.

## 결론

실험 도구와 지표 계약은 상당 부분 이미 있다. 그러나 현재 증거만으로 150명 안정성을 확정할 수는 없다. 이번 작업은 새 부하 도구를 처음부터 만드는 일이 아니라 다음 4단계다.

1. 측정 환경과 commit·설정·데이터를 고정한다.
2. 10→30→75→150명 일반 부하를 같은 조건에서 3회 반복한다.
3. **150명 동시 시작 폭주**와 **분산 시작**을 따로 비교한다.
4. 서버 수치, 브라우저 FPS, NPC 행동 품질을 한 보고서로 합친다.

## 현재 준비 상태

약 70%는 준비되어 있다.

| 영역 | 현재 상태 | 주요 근거 | 남은 일 |
|---|---|---|---|
| 가상 사용자 부하 | 구현됨 | `tools/perf/loadtest.mjs` | 최신 코드 반복 실행 |
| 실시간 시나리오 | 구현됨 | `realtime.mjs`, `run-realtime.sh` | A/C/D/F/E 시나리오 확인 |
| 단계 증가·비교 | 구현됨 | `ramp.mjs`, `ramp-workers.mjs`, `compare.mjs` | 150명 프로필 정리 |
| NPC 평가 지표 | 구현됨 | `docs/agents/metrics-contract.md`, admin evaluation API | 실험 전후 snapshot |
| 운영 대시보드 | 구현됨 | admin Dashboard/OpsOverview | 측정 누락 점검 |
| 브라우저 렌더링 | 별도 측정 필요 | 기존 부하 도구는 headless 서버 부하 중심 | 고정 기기 FPS 측정 |
| 150명 반복 증거 | 불충분 | 과거 결과·사고 기록은 있으나 최신 반복 아님 | 3회 반복·중앙값 |

과거에는 300명 재시작 시 DB pool 포화가 있었고, 150명 정상 운용은 버텼지만 재시작 순간 약 1분 timeout이 관측됐다. 따라서 정상 부하와 시작 폭주를 섞으면 원인을 찾을 수 없다.

## 실험 질문

1. 150명이 30분 이상 접속해 움직일 때 서버 오류 없이 유지되는가?
2. 150명이 동시에 로그인·입장하면 DB pool과 API가 버티는가?
3. 시작을 분산하면 같은 150명에서 timeout이 사라지는가?
4. 서버가 버텨도 브라우저가 30 FPS 아래로 떨어지는가?
5. NPC 수만 채운 것이 아니라 실제로 목표를 수행하고 실패에서 회복하는가?
6. 변경 전후 차이가 한 번의 우연이 아니라 반복 측정에서도 유지되는가?

## 중단계 0 — 실험 사전 고정

### 0-1. 반드시 기록할 환경

- Git commit SHA와 브랜치
- backend, DB, Redis/object storage, agent runner, frontend 버전
- CPU, RAM, GPU, OS, Java/Node/Python, 네트워크 위치
- JVM heap, Hikari pool, PostgreSQL max connections
- agent max, tick/heartbeat, 이동·채팅 빈도, 시작 방식
- 부하 발생기와 서버가 같은 장비인지 별도 장비인지
- 데이터 seed, scenario, 사용자 수, duration, warmup
- 실험 중 함께 실행된 다른 프로세스

### 0-2. 환경 원칙

- 개발 DB와 분리된 측정 DB를 사용한다.
- 전후 비교는 commit을 제외한 환경·seed·시나리오를 동일하게 한다.
- 운영 서버는 명시적 승인 없이 재시작·장애 주입·대량 쓰기를 하지 않는다.
- 비밀키와 접속 정보는 결과 파일에 남기지 않는다.
- 시간 동기화를 확인하고 파일 이름에 KST와 run id를 넣는다.
- 실험 중 코드·설정을 바꾸면 해당 run은 폐기 사유를 남기고 새로 시작한다.

## 중단계 1 — dry-run과 계측 검증

### 1-1. 순서

1. 1명으로 로그인·월드 입장·WebSocket·이동·종료 흐름 확인
2. 10명으로 5분 실행해 metrics와 결과 JSON이 모두 채워지는지 확인
3. 관리자 evaluation snapshot을 실험 직전 저장
4. CPU·heap·Hikari·DB·WS·NPC 행동 지표의 시간축이 맞는지 확인
5. 테스트 계정·잔여 세션·DB 데이터 초기화 절차 확인

### 1-2. 필요한 기존 API·도구

- `POST /api/v1/agent/actions`
- `POST /api/v1/agent/heartbeat`
- `GET /api/v1/admin/agents/evaluation?hours=24`
- `POST /api/v1/admin/agents/evaluation/snapshots`
- `GET /api/v1/admin/agents/evaluation/compare?from=&to=`
- `GET /api/v1/admin/agents/ai-usage?hours=24`
- `GET /api/v1/admin/ops/overview`
- `tools/perf/loadtest.mjs`
- `tools/perf/run-realtime.sh`
- `tools/perf/compare.mjs`

dry-run 결과에 핵심 필드가 비면 본 실험을 시작하지 않고 계측부터 고친다.

## 중단계 2 — 일반 부하 단계 실험

### 2-1. 고정 매트릭스

| 단계 | 동시 사용자/NPC | 측정 시간 | 반복 | 목적 |
|---|---:|---:|---:|---|
| S1 | 10 | 10분 | 3회 | 기본 오버헤드 |
| S2 | 30 | 15분 | 3회 | 정상 소규모 |
| S3 | 75 | 20분 | 3회 | 증가 추세 |
| S4 | 150 | 30분 | 3회 | 발표 목표 |

각 단계 사이에 서버·DB가 정상 상태로 돌아왔는지 확인한다. 앞 run의 연결이나 DB 작업이 남아 있으면 다음 run을 시작하지 않는다.

### 2-2. 기존 실행 방식

실시간 한 판의 기본 형식은 다음과 같다.

```bash
tools/perf/run-realtime.sh \
  <backend-jar> <label> <scenario-A-C-D-F> \
  <users> <duration-sec> <result-dir> [추가 옵션]
```

접속 폭주 시나리오 E는 `loadtest.mjs --scenario E`의 실제 옵션을 먼저 확인해서 실행한다. `--base2`와 `--switch-at`은 서버 전환·종료가 포함될 수 있으므로 staging/local에서만 승인 후 사용한다.

### 2-3. 서버·DB 합격 기준

| 지표 | 발표 합격선 |
|---|---:|
| 150명 정상 부하 | 30분 × 3회 완료 |
| 서버 비정상 종료·자동 재시작 | 0회 |
| Hikari connection timeout | 0건 |
| 5xx·network error | 1% 미만, 0%를 목표로 별도 공개 |
| 핵심 사용자 API p95 | 1초 미만 |
| 예상하지 않은 WS 종료 | 0건 |
| 중복 claim·중복 접수·이중 결제 | 각 0건 |
| 데이터 정합성 오류 | 0건 |

평균만 보고하지 않는다. p50, p95, p99, max와 실행별 범위를 함께 기록한다.

## 중단계 3 — 시작 폭주와 회복력 실험

### 3-1. 비교할 두 조건

- B1 폭주 시작: 150명이 짧은 burst 안에 로그인·입장
- B2 분산 시작: 같은 150명을 일정 시간에 걸쳐 순차 투입

두 조건은 commit, 계정 수, 행동 scenario, 측정 시간, 서버 설정을 동일하게 한다. 각 3회 반복한다.

### 3-2. 판단할 내용

- 150명 전원이 online이 되는 데 걸린 시간
- 로그인·월드 입장 p95/p99
- Hikari active/pending/timeout
- PostgreSQL active/total connection
- WS 연결 성공·종료 수
- CPU·heap peak와 회복 시간
- NPC heartbeat 누락, action 시작 지연, stuck 증가

### 3-3. 권장 합격선

- DB pool timeout 0건
- 150명 전원 5분 이내 online
- 오류율 1% 미만
- 폭주 후 5분 이내 CPU·DB pending·API latency가 정상 구간으로 회복
- 분산 시작이 폭주 대비 timeout과 p95를 명확히 줄이는지 수치 제시

서버 재시작·프로세스 종료·네트워크 장애 주입은 별도 승인된 staging/local에서만 한다. 일반 150명 실험과 한 번에 섞지 않는다.

## 중단계 4 — 브라우저 FPS와 NPC 품질 결합

### 4-1. 브라우저 성능

서버 부하 스크립트는 화면 렌더링 성능을 증명하지 못한다. 고정 QA PC와 브라우저에서 10·30·75·150명 장면을 각각 측정한다.

- 평균 FPS와 하위 1% FPS
- frame time p95
- main thread long task 수
- JS heap과 GPU memory 가능 범위
- 표시되는 avatar/차량/이펙트 수
- 동일 카메라 위치·해상도·그래픽 설정

1차 목표는 평균 30 FPS 이상, frame time p95 33.3ms 이하로 둔다. 장비 사양과 함께 결과를 공개한다.

### 4-2. NPC가 ‘잘 동작한다’는 지표

`docs/agents/metrics-contract.md`의 `eval-v2`, `failure-v1` 정의를 그대로 사용한다.

- selected → started → done → verifiedDone funnel
- verified success rate
- 30초 초과 start lag
- 반복 실패와 attention agent 수
- goal completion, stuck time, recovery rate
- chat repetition
- AI 호출 성공률·latency·cost
- 콘텐츠별 최소 인원과 실제 체류 시간

제안 목표는 verified success 90% 이상, 20초 초과 stuck 1% 미만, 실패 후 recovery 90% 이상이다. 이는 현재 보장값이 아니라 **최신 기준선을 잰 뒤 확정할 release target**이다.

## 실험 중 즉시 중단 조건

- 오류율이 5% 이상으로 2개 측정 구간 연속 유지
- 핵심 API p95가 5초를 넘는 상태가 2개 구간 연속 유지
- CPU 95% 이상이 5분 지속
- OOM, 반복 GC 정지, DB connection timeout 발생
- 데이터 정합성 훼손, 중복 결제·중복 claim 발견
- 운영 사용자 영향 또는 테스트 대상이 아닌 시스템으로 트래픽 유출

중단 후 환경을 보호하고 로그·시간·마지막 정상 지점을 저장한다. 기준을 낮춰 같은 run을 성공 처리하지 않는다.

## 전후 비교 규칙

- 같은 commit을 세 번 반복하고 중앙값과 최소·최대 범위를 사용
- 변경 전과 후는 동일 장비·설정·seed·scenario로 실행
- 제외한 run도 파일을 지우지 않고 제외 사유를 기록
- warmup과 측정 구간을 분리
- 서버 수치와 브라우저 FPS를 서로 대신하지 않음
- “150명 접속 성공”과 “150명에게 좋은 사용자 경험”을 별도 판정

## 결과물 구조

```text
docs/perf/results/agent-society-2026-11-XX/
├─ README.md                    # 환경·commit·결론
├─ config.json                 # 비밀 제외 고정 설정
├─ runs/
│  ├─ s1-10-r1.json
│  ├─ s2-30-r1.json
│  ├─ s3-75-r1.json
│  ├─ s4-150-r1.json
│  ├─ burst-150-r1.json
│  └─ stagger-150-r1.json
├─ system/                     # CPU·heap·DB·WS 시계열
├─ browser/                    # FPS·frame time·화면 증거
├─ agent-eval/                 # snapshot·compare 결과
├─ summary.csv
└─ summary.md                  # 발표용 전후 표·한계·개선점
```

## 발표에 사용할 핵심 숫자

최종 슬라이드에는 아래만 먼저 보여준다.

1. 150명 30분 × 3회 중 성공한 횟수
2. 오류율, 핵심 API p95, WS 비정상 종료, DB timeout
3. 폭주 시작과 분산 시작의 online 완료 시간·p95 비교
4. 브라우저 평균/하위 1% FPS
5. NPC verified success, stuck, recovery
6. 개선 전후 차이와 아직 남은 한계

## Git과 작업 안전 규칙

- 최신 `origin/develop` 기준 별도 worktree와 기능 브랜치를 사용한다.
- 현재 더러운 루트 작업트리를 switch/reset/clean하지 않는다.
- 도구·계측 수정은 기능 브랜치에서 `develop` 대상 MR로 올린다.
- `master`/`main` 직접 반영은 금지한다.
- 새 migration은 `./scripts/new-migration.sh`로만 만든다.
- 실제 부하 실행과 코드 MR을 분리해도 되며, raw 결과는 크기·민감도를 확인한 뒤 커밋한다.
- 운영 서버 재시작, 장애 주입, 150명 쓰기 부하는 명시적 대상·시간·승인을 받은 뒤 실행한다.

## Claude에게 그대로 줄 프롬프트

```text
C:\S15P31B206 프로젝트에서 ‘150명 측정·서버 안정성 실험’을 준비하고, 안전한 범위에서 실행해줘.

먼저 반드시 읽을 문서:
- C:\S15P31B206\문종빈\1108\4_측정_서버안정성_실험_Claude프롬프트.md
- 저장소 루트 및 하위 AGENTS.md
- docs/perf/LOAD_TEST.md
- docs/agents/metrics-contract.md
- docs/designs/agent-scale.md
- docs/designs/agent-evaluation.md
- tools/perf/loadtest.mjs
- tools/perf/realtime.mjs
- tools/perf/run-realtime.sh
- tools/perf/ramp.mjs
- tools/perf/ramp-workers.mjs
- tools/perf/compare.mjs

중요:
- 기존 부하 도구와 평가 API를 버리고 새로 만들지 말고 먼저 재사용해라.
- 정상 150명 부하, 150명 시작 폭주, 브라우저 FPS, NPC 행동 품질은 서로 다른 실험으로 측정한 뒤 마지막에 합쳐라.
- 과거 300명 재시작 DB pool 포화와 150명 재시작 timeout 기록을 가설로 삼되, 현재도 그렇다고 단정하지 마라.
- 운영 서버 재시작·장애 주입·대량 쓰기는 사용자의 명시적 대상과 승인 없이는 실행하지 마라. local/staging dry-run까지만 진행하고 차단점을 보고해라.

작업 순서:
1. git fetch 후 최신 origin/develop 기준 별도 worktree와 feat/agent-scale-evidence-1108 브랜치를 만들어라. 현재 루트 사용자 변경은 건드리지 마라.
2. 기존 perf 도구와 admin evaluation/ops API가 실제로 수집하는 필드를 조사해 문서의 필요 지표와 gap 표를 만들어라.
3. commit, 환경, JVM/DB pool, agent 설정, scenario, seed, duration을 config.json으로 고정하는 실행 절차를 만들어라. 비밀은 제외해라.
4. 1명과 10명 dry-run으로 결과 JSON, CPU/heap, Hikari/DB, WS, agent evaluation snapshot이 모두 채워지는지 확인해라.
5. 빠진 계측이나 자동 요약만 최소 구현해라. 기존 도구와 중복되는 새 부하 발생기를 만들지 마라.
6. 안전한 측정 환경이 준비되면 10/30/75/150명을 각각 문서의 시간과 3회 반복으로 실행해라. 환경이 없으면 실행 가능한 정확한 명령과 체크리스트를 만들고 거기서 멈춰라.
7. 150명 폭주 시작과 분산 시작을 같은 조건에서 각각 3회 비교해라. 서버 종료가 포함된 옵션은 별도 승인 전 사용하지 마라.
8. 고정 QA 기기에서 브라우저 FPS/frame time을 별도로 측정하고 서버 부하 결과와 혼동하지 마라.
9. 실험 전후 agent evaluation snapshot을 비교해 verified success, start lag, stuck, recovery, chat repetition, AI latency/cost를 계산해라.
10. 오류율, API p50/p95/p99/max, WS 종료, DB pool timeout, 중복 claim/결제, online 완료 시간, CPU/heap 회복 시간을 집계해라.
11. 중단 기준에 닿으면 즉시 부하를 멈추고 실패 로그와 시간을 보존해라. 임계값을 낮춰 성공 처리하지 마라.
12. 결과를 docs/perf/results/agent-society-2026-11-XX/에 raw JSON, config, 시계열, summary.csv, summary.md로 남겨라.
13. 도구를 수정했다면 관련 자동 테스트를 실행하고 작은 커밋으로 나눠 develop 대상 MR을 준비해라. master/main 직접 병합은 금지다.

완료 보고 형식:
- 준비된 것 / 새로 보완한 것
- 실제 실행 환경과 commit
- 10/30/75/150 결과의 3회 중앙값과 범위
- 폭주 vs 분산 시작 비교
- 브라우저 FPS
- NPC verified success/stuck/recovery
- 중단·실패·미실행 항목과 이유
- MR/commit 및 결과 파일 경로
```

## 최종 완료 정의

- 150명 정상 부하가 30분 × 3회 같은 조건으로 측정된다.
- 시작 폭주와 정상 운용이 분리되어 병목 원인을 설명할 수 있다.
- 서버·DB·WS·브라우저·NPC 품질이 각각 수치로 남는다.
- raw 결과와 설정이 있어 다른 사람이 재현할 수 있다.
- 평균 하나가 아니라 p95/p99와 반복 범위를 제시한다.
- 개선 효과뿐 아니라 나빠진 수치와 미검증 영역도 숨기지 않는다.
