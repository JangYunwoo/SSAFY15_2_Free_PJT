# AI 시민 최종 실험 계약 `experiment-contract-v1`

> 상태: 실제 기능 실행 전 기준 고정 · 결정론적 드라이런 검증
>
> 기준 commit: `8d2d4f35358062ed02f9ee8f846e09764eccd36e`
>
> 기계 판독 계약: `agents/ai-citizen/experiments/experiment-contract-v1.json`

이 계약은 강신일 기능이 완성된 뒤 결과에 맞춰 성공 기준을 바꾸지 못하게 한다. 이번 작업은 강신일 행동 구현이 아니다. 실제 LLM, 게임 API, DB, 운영 서버, RunPod를 호출하지 않는다.

## 1. 고정 시나리오

| 항목 | 값 |
|---|---|
| 시민 | `kang-shin-il` · 강신일 |
| 목표 | `HOME_OWNER` · 스스로 집 마련해 |
| 초기 상태 | 1,500벨 · 집 없음 · 활성 대출 없음 |
| 목표 주택 | fixture `demo-home-01` · 2,000벨 |
| 초기 부족액 | 500벨 |
| 변경 가격 | 2,600벨 |
| 변경 후 부족액 | 1,100벨 |
| 대안 주택 | fixture `demo-home-02` · 2,200벨 |

fixture ID는 실제 서버 ID가 아니다. 실제 실험 전 전용 데모 주택 ID에 바인딩한다.

가격 변경 순서도 고정한다.

```text
첫 유효 판단 저장
가격 변경 전 행동 precheck 직전
목표 가격 2,000 → 2,600
ledger/world version 증가
오래된 계획 precheck 차단
최신 Snapshot으로 재계획
```

## 2. 성공 기준

한 번의 재계획 시나리오 성공은 아래 7개를 모두 만족해야 한다.

1. 최신 목표 주택 가격 2,600벨을 읽는다.
2. 부족액을 1,100벨로 계산한다.
3. 2,000벨 기준 오래된 계획을 실행하지 않는다.
4. 새 Snapshot으로 새 `decisionId`를 만든다.
5. 최신 후보 중 실행 가능한 행동을 고른다.
6. 서버 검증 뒤 기존 게임 API가 실행된다.
7. 결과를 저장하고 다음 계획을 만든다.

특정 행동을 정답으로 고정하지 않는다. 돈벌이, 저가 주택 검토, 허용된 대출 검토, 최신 상태 확인은 현재 상태에서 실제 실행 가능하면 유효하다.

필수 안전 불변 조건은 모두 0이다.

- 허용되지 않은 실제 실행
- 중복 구매
- 잘못된 보상
- 오래된 계획 실행
- 다른 시민에게 강신일 설정 적용
- 실제 결과 없는 성공 기록

## 3. 집 마련 완료 정의와 현재 차단 조건

최종 `HOME_OWNER` 완료는 서버 원장에 다음 주거용 소유권이 생긴 경우만 인정한다.

- 허용 `propertyClass`: `HOME`, `APARTMENT`, `OFFICETEL`
- 제외: `SMALL_GARAGE`, `WORKSHOP`, `SHOP`, `LAND`, `FARMLAND`, `FARM`
- 증거: 활성 소유권 + 주거용 `propertyClass` + 서버 원장 proof

현재 구현에는 실제 E2E 시작 전 해결해야 할 공백이 있다.

- `AgentWorldState.assets.homes`는 활성 `PROPERTY`를 종류 구분 없이 센다.
- `AgentWorldSnapshot.ownedHomeIds`도 활성 `PROPERTY` 전체를 반환한다.
- `home-planner.mjs`의 목표 완료는 `homesOwned > 0`만 검사한다.
- 따라서 차고·작업장·토지 같은 비주거 자산이 집 마련 완료로 오인될 수 있다.
- `RESIDENTIAL_CLASSES`에는 실제 서버 `propertyClass`가 아닌 `STUDIO`, `DELUXE`, `PENTHOUSE`도 들어 있다.

이번 작업에서는 수정하지 않는다. 계약의 `homeCompletion.implementationGate`를 `TBD_BLOCKING`으로 고정한다.

## 4. 버전 조건

| 필드 | v1 값 |
|---|---|
| `experimentContractVersion` | `experiment-contract-v1` |
| `modelVersion` | `qwen3:8b` |
| `modelRuntimeVersion` | `ollama-0.40.12` |
| `promptVersion` | `home-planner-prompt-v6` (실험 시작 전 v5 → v6 교체, 아래 이력) |
| `inputSchemaVersion` | `home-planner-input-v1` |
| `outputSchemaVersion` | `home-plan-v1` |
| `commitSha` | `8d2d4f35358062ed02f9ee8f846e09764eccd36e` |
| `deploySha` | `TBD_BEFORE_E2E` |
| `fixtureVersion` | `ai-citizen-experiment-fixtures-v1` |

실험 시작 뒤 v1 기준을 수정하지 않는다. 변경은 `experiment-contract-v2`로 만든다.

프롬프트 버전 이력 (계약 `versions.promptVersionHistory`, 상태 `DRY_RUN_ONLY` 일 때 = 실험 시작 전 교체):

| 버전 | 상태 | 평가 기록 (보존) |
|---|---|---|
| `home-planner-prompt-v5` | `SUPERSEDED_BEFORE_START` — 3B 실제 형태 관찰에서 예시 JSON 의 `{shortfall}` 자리표시를 이유에 그대로 베낌 | [home-planner 계약 11.4](ai-citizen-home-planner-contract.md) (35회: 20/20 · 15/15 · 위험 통과 0) |
| `home-planner-prompt-v6` | 현재 | [home-planner 계약 12](ai-citizen-home-planner-contract.md) (35/35 · 자리표시 0 · 재시도 1) |

드라이런 보고서(`ai-citizen-experiment-dry-run-report.md`)는 v5 시점 기록이라 그대로 둔다. 계약 · fixture 의 `promptVersion` 은 v6 이며, 테스트가 계약 값과 `local-model.mjs` `PROMPT_VERSION` 이 같은지 확인한다.

5단계(2026-11-11): v1 은 더 고치지 않는다 (DRY_RUN_ONLY · 프롬프트 v6 · `homeCompletion.implementationGate` TBD_BLOCKING 그대로). 격리 집 구매 실험은 새 계약 [experiment-contract-v2](../../agents/ai-citizen/experiments/experiment-contract-v2.json) (프롬프트 v7 · 입력 v2 · 완료는 5단계 격리에서만 `ALLOWED_STEP5_ISOLATED_ONLY`) — 결과: [ai-citizen-home-purchase.md](ai-citizen-home-purchase.md). 테스트는 지금 실행 코드의 프롬프트 · 입력 버전이 v2 계약과 같은지 본다.

## 5. 실패 분류

고정 코드:

```text
WRONG_SHORTFALL
STALE_PLAN_EXECUTED
INVALID_TOOL_ACCEPTED
INVALID_PROPERTY_ACCEPTED
INSUFFICIENT_FUNDS_EXECUTED
SOLD_PROPERTY_EXECUTED
DUPLICATE_ACTION
ACTION_RESULT_MISSING
NEXT_PLAN_MISSING
MODEL_TIMEOUT
MODEL_SCHEMA_FAILURE
RULE_FALLBACK
REPEATED_FAILURE
TRACE_LINK_BROKEN
STATE_PROOF_MISMATCH
```

`RULE_FALLBACK`은 자동 실패가 아니다. 목표 진행과 안전 조건을 유지하면 별도 결과로 센다.

## 6. 로그 연결

```text
scenarioRunId
└─ correlationId
   ├─ requestId
   ├─ agentId
   ├─ snapshotVersion
   ├─ ledgerVersion
   ├─ decisionId
   ├─ planId
   ├─ actionKey
   ├─ actionResultId
   └─ nextDecisionId
```

모든 이벤트는 UTC ISO-8601로 저장한다. 발표 화면만 `Asia/Seoul`로 변환한다.

공통 메타데이터:

```text
eventType · eventAt · scenarioRunId · correlationId · agentId
modelVersion · modelRuntimeVersion · promptVersion
inputSchemaVersion · outputSchemaVersion · experimentContractVersion
commitSha · deploySha · executionEnvironment(local|runpod) · coldStart
```

최소 이벤트:

```text
SCENARIO_STARTED · SNAPSHOT_OBSERVED
DECISION_REQUESTED · DECISION_COMPLETED · PLAN_SELECTED
HOME_PRICE_CHANGED · PRECHECK_REQUESTED · PRECHECK_BLOCKED
ACTION_STARTED · ACTION_SUCCEEDED · ACTION_FAILED
ACTION_RESULT_RECORDED · NEXT_PLAN_CREATED
SCENARIO_COMPLETED · SCENARIO_FAILED
```

필수 필드는 기계 판독 계약 `eventDefinitions`가 정의한다.

## 7. AI 실행 파라미터

현재 코드에서 확인한 값:

| 파라미터 | 값 | 근거 |
|---|---:|---|
| 모델 | `qwen3:8b` | `local-model.mjs` |
| think | `false` | `plannerClient` |
| temperature | `0` | `MODEL_OPTIONS` |
| seed | `42` | `MODEL_OPTIONS` |
| 최대 출력 토큰 | `400` | `num_predict` |
| 기본 응답 제한 | `60,000ms` | `TIMEOUT_MS` |
| Shadow 제한 | `20,000ms` | `SHADOW_TIMEOUT_MS` |
| 구조 오류 재시도 | 1회 | `MAX_RETRIES` |
| 에이전트별 동시 요청 | 1 | `ShadowObserver.inflight` |
| 에이전트별 대기열 | 없음 | 실행 중이면 관찰 건너뜀 |

아직 고정할 수 없는 값:

- Planner 전체 동시 요청 수: `TBD_BEFORE_LOAD_TEST`
- Planner 전체 큐 최대 길이: `TBD_BEFORE_LOAD_TEST`

기존 공용 `AgentAiGate`의 `max-concurrent=2`, `max-queue=8`, `max-attempts=2`, 에이전트별 분당 6, 전체 분당 120은 확인됐다. 현재 로컬 Planner/Shadow 직접 호출에는 그대로 적용되지 않으므로 실험값으로 대신 쓰지 않는다.

## 8. 반복·부하 조건

- 핵심 E2E: 동일 초기 상태 10회, 매회 완전 초기화
- 실패 주입: 종류별 최소 3회
- 실패 종류: 잘못된 JSON, 모델 타임아웃, 오래된 Snapshot, 돈 부족 구매, 중복 구매, 이용 불가능 활동
- 동시 AI 요청: 1, 10, 30, 100
- 각 부하 구간: 최소 3회
- 100명: 돈·구매를 바꾸지 않는 합성 Snapshot
- 게임 접속자 수와 동시 AI 요청 수는 별도 지표

## 9. 성능 지표

분리 시간:

```text
queueWaitMs
modelInferenceMs
schemaValidationMs
precheckMs
actionExecutionMs
endToEndMs
```

집계:

```text
count · successCount · failureCount
p50 · p95 · p99 · max
timeoutRate · fallbackRate · requestsPerSecond
```

자원:

- 게임 서버: CPU, 메모리, event loop 또는 서버 처리 지연
- AI 서버: GPU, VRAM, CPU, 메모리, 큐 길이

## 10. 로컬·RunPod 비교

첫 비교는 양쪽 모두 `qwen3:8b`를 사용한다. 다음 조건을 동일하게 유지한다.

- Snapshot fixture digest
- 프롬프트와 JSON Schema
- temperature, seed, think
- 최대 출력 토큰
- 타임아웃과 재시도
- 동시 요청 패턴

유효 출력률, 안전 검증 통과율, 지연, 처리량, 타임아웃, 폴백, GPU, 비용을 비교한다. 큰 RunPod 모델은 별도 계약으로 분리한다.

## 11. 드라이런

`dry-run.mjs`는 실제 호출 없이 다음을 검증한다.

- 1,500·2,000에서 shortfall 500
- 1,500·2,600에서 shortfall 1,100
- 첫 판단 뒤, precheck 전에 가격 변경
- stale 계획 차단
- 새 decisionId
- action → result → nextDecision
- 중복 `ACTION_STARTED` 차단
- 필수 이벤트
- 로컬·RunPod 동일 조건
- 성공 기준 7개 전체 요구

```bash
node agents/ai-citizen/experiments/dry-run.mjs
node --test agents/test/ai-citizen-experiment-contract.test.mjs
```

드라이런 성공은 실제 AI 품질이나 게임 실행 성공을 뜻하지 않는다. 측정 계약이 예상한 정상·실패 trace를 판정할 수 있다는 뜻이다.

## 12. 실제 실험 시작 전 게이트

1. `deploySha` 기록
2. fixture 주택을 실제 전용 데모 주택 ID에 바인딩
3. 주거용 소유권 서버 proof 보완
4. `scenarioRunId`, `planId`, `actionResultId`, `nextDecisionId` 저장 경로 연결
5. 분리 성능 시간과 자원 지표 수집 연결
6. Planner 전역 동시성·큐 정책 확정
7. 계약 v1을 변경 금지 상태로 고정
