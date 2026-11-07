# AI 에이전트 평가기 (로드맵 1단계)

기능을 늘리기 전에 에이전트가 얼마나 잘 사는지 숫자로 잰다. 이후 단계는 같은 평가기로 변경 전후를 비교한다.

## 데이터 출처

| 표 | 누가 쓰나 | 내용 |
|---|---|---|
| `agent_action_runs` | 실행기 `ActionTracker` (`agents/telemetry.mjs`) | 행동 하나의 수명. `action_key`(멱등 키)마다 한 행. 상태는 `SELECTED → STARTED → RUNNING → DONE/FAILED/CANCELLED` 로 앞으로만 간다 |
| `agent_heartbeats` | 실행기 1분 하트비트 | 상태 · 위치 · 진행 카운터 · 기다리는 이유 · 관리자 지시 중 여부 · 실행기가 믿는 지갑/물고기 수 + 서버가 같이 적은 원장 값 |
| `agent_ai_calls` | 서버 `AgentMind` | AI 호출 목적(decide · chat · dialogue · command) · 성공 · 지연 · 실패 이유. 프롬프트와 원문은 저장하지 않는다 |
| `agent_journal`, `agent_decisions` | 기존 | 계획 세우기 횟수, "조건이 바뀌어 건너뜀" 결과 |
| `players.coin_balance`, `sea_fish_catches` | 기존 원장 | 기억 사실 오류 비교의 기준 |

하트비트는 20초 안에 다시 오면 저장하지 않고, 14일이 지난 행은 지운다.

## 지표 정의

| 지표 | 정의 |
|---|---|
| 목표 달성률 `goalSuccessRate` | 출처가 `goal`(집 · 차 · 옷 · 대출 등 큰 결정)인 행동의 `DONE / (DONE + FAILED)` |
| 잘못된 행동 선택률 `wrongChoiceRate` | 고르기 전에 확인했어야 하는 조건(`PRECONDITION_FAILED`, `INSUFFICIENT_COIN`, `CONTENT_LOCKED`, `NOT_AVAILABLE`, `INVALID_TARGET`, `MISSING_ITEM`)으로 실패한 행동 / 고른 행동 |
| 중복 실행률 `duplicateRate` | 같은 `dedupe_key`(예: `buy_style:hat01`, `quest_claim:<runId>`)로 `DONE` 이 두 번 이상인 초과 횟수 / 중복 키가 있는 `DONE` |
| 재전송 `replayedReports` | 이미 끝난 행동에 같은 키로 다시 온 보고 수 (중복 보상 · 중복 처리 없이 흡수됐는지 확인) |
| 취소 · 실패 · 재시도 | 상태별 개수와 `attempts - 1` 의 합 |
| 멈춤 `stalls` | 쉬는 상태(`free` · `away` · `home` · `idle` · `offline`)가 아니고 기다리는 이유도 없는데 진행 카운터와 위치(1m)가 10분 이상 그대로인 구간. 하트비트 사이가 3분 넘게 비면 끊긴 것으로 보고 나눈다 |
| 무한 반복 `loops` | 같은 활동이 같은 실패 코드로 3번 이상 연달아 실패한 구간 |
| 정상 활동 시간 `autonomousMinutes` | 관리자 지시 중이 아니고 멈춤 구간 밖인 하트비트 사이 시간의 합 (사이 3분 이하만) |
| 콘텐츠별 시도 · 성공 · 실패 `content` | 활동별 고른 수 · 끝 · 실패 · 취소 · 성공률 |
| 기억 사실 오류율 `memory.errorRate` | 하트비트에서 실행기가 믿는 지갑 · 물고기 수가 같은 순간 원장 값과 다른 비율 |
| 계획 변경 `plan.changes` | 계획 세우기(`agent_journal kind=plan`) + 건너뛴 판단 + `REPLANNED` 로 취소된 행동 |
| 계획 최종 성공 `plan.successRate` | 출처가 `plan` · `ai` · `rule` 인 행동의 성공률 |
| AI 호출 `ai` | 호출 수 · 실패율 · 평균 · p95 지연 · 목적별 수 |

## 실패 코드

실행기 `failureCodeOf` 가 API 응답을 바꾼다: 네트워크 `NETWORK`, 타임아웃 `TIMEOUT`, 429 `RATE_LIMITED`, 5xx `SERVER_ERROR`,
돈 부족 `INSUFFICIENT_COIN`, 잠김 `CONTENT_LOCKED`, 409 `CONFLICT`, 404 `NOT_AVAILABLE`, 그 밖에는 서버 코드.
이동 실패는 `TRAVEL_FAILED`, 목적지가 없으면 `INVALID_TARGET`.

## 실행기 안의 자기 보호

- `LoopDetector`: 같은 활동이 같은 이유로 3번 연달아 실패하면 30분 동안 후보에서 뺀다 (산책은 항상 남김).
- `StallDetector`: 하트비트 때 멈춤을 로그로 남긴다. 복구는 4단계(스케줄러)에서 한다.
- `walkAndWait`: 걷는 중 길이 사라지면 30분을 기다리지 않고 바로 `TRAVEL_FAILED`.
- 관리자 지시는 서버 `updatedAt` 으로 한 번만 따른다 (`dedupeControl`).
- 행동 기록은 네트워크 · 429 · 5xx 면 줄에 남겨 같은 키로 다시 보낸다. 서버가 같은 키를 한 행으로만 저장한다.

## API

```text
POST /api/v1/agent/actions                         { actionKey, activity, source, status, attempts?, failureCode?, dedupeKey?, detail?, coins? }
POST /api/v1/agent/heartbeat                       { activity, state, place?, x?, z?, progress, waiting?, forced?, beliefCoins?, beliefFish? }
GET  /api/v1/admin/agents/evaluation?hours=24      → { windowHours, generatedAt, totals, agents:[…] }
POST /api/v1/admin/agents/evaluation/snapshots     { label, hours, reason }  (감사 기록)
GET  /api/v1/admin/agents/evaluation/snapshots
GET  /api/v1/admin/agents/evaluation/compare?from=&to=   → 합계 · 에이전트별 지표 차이 (to − from)
```

## 실패 시나리오 테스트

| 시나리오 | 테스트 |
|---|---|
| 이동 중 목적지가 사라짐 | `agents/test/evaluation.test.mjs` — 길이 사라지면 `TRAVEL_FAILED` |
| 돈이 부족해짐 | 같은 파일 — 구매 거절이 `INSUFFICIENT_COIN` + 중복 키로 남음 |
| API 429 · 500 · 타임아웃 | 같은 파일 — 429 는 재시도 수, 500 은 `SERVER_ERROR`, 실패 코드 변환 |
| 서버 재시작 | 같은 파일 — 끊긴 동안 쌓인 기록이 같은 키 · 같은 순서로 한 번씩 저장 |
| 같은 명령 두 번 | 같은 파일(`dedupeControl`) · `AgentEvaluationApiTest` (같은 행동 키 재전송은 한 행) |
| 채팅 · 초대 · 입질 동시 | 같은 파일 — 바쁠 때 초대 거절, 관리자 지시는 다음 차례 |
| 계획 도중 조건 변경 | 같은 파일 — 계획 건너뛰고 판단 결과에 "조건이 바뀌어 건너뜀" |
| 의도적인 멈춤 · 중복 실행 탐지 | `AgentEvaluationApiTest`, `AgentEvaluationTest` |

## 한계

- 하트비트가 들어오기 전 기록은 멈춤 · 정상 활동 시간 · 기억 오류가 0 으로 보인다. 처음 하루는 기준선 수집 기간이다.
- 목표 달성률은 6단계(목표 관리자) 전까지 큰 결정 행동만 센다.
- 기억 오류는 지갑 · 물고기만 비교한다. 5단계에서 기억 종류별로 넓힌다.
