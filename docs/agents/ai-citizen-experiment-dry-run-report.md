# AI 시민 실험 계약 드라이런 보고서

> 실제 실험 결과가 아니다. `experiment-contract-v1`의 측정 규칙과 trace 검증 결과다.
>
> 보존 기록: 이 보고서는 `home-planner-prompt-v5` 시점의 드라이런이다. 실험 시작 전에 계약 프롬프트가 v6 으로 바뀌었다 ([계약 4절 이력](ai-citizen-experiment-contract.md)). 아래 내용은 고치지 않았다.

## 1. 작업 기준

| 항목 | 값 |
|---|---|
| 시작 master SHA | `8d2d4f35358062ed02f9ee8f846e09764eccd36e` |
| 브랜치 | `codex/ai-citizen-experiment-contract` |
| worktree | `work/ai-citizen-experiment-contract` |
| 실제 LLM 호출 | 0 |
| 게임 API 호출 | 0 |
| DB 변경 | 0 |
| RunPod 호출 | 0 |

## 2. 계약 요약

- 강신일, `HOME_OWNER`, 1,500벨 기준
- 목표 가격 2,000벨에서 2,600벨로 변경
- 부족액 500벨에서 1,100벨로 변경
- 첫 판단 뒤, 실제 행동 precheck 전에 가격 변경
- stale 계획 차단 뒤 최신 Snapshot으로 새 판단
- 특정 행동이 아니라 실행 가능성과 trace 완전성으로 성공 판정
- 성공 기준 7개와 안전 불변 조건 6개 고정
- 로컬·RunPod 첫 비교는 같은 `qwen3:8b`와 같은 입력 조건 사용

## 3. 확정 파라미터

- `qwen3:8b`
- Ollama 0.40.12
- prompt v5
- 입력 v1, 출력 v1
- think false, temperature 0, seed 42
- 최대 출력 400 tokens
- 기본 timeout 60초, Shadow 20초
- 구조 실패 재시도 1회
- 에이전트별 동시 요청 1개, 실행 중 추가 관찰 skip
- E2E 10회
- 실패 종류별 3회
- 부하 1·10·30·100, 각 3회

## 4. TBD

| 항목 | 상태 | 이유 |
|---|---|---|
| 실제 deploy SHA | `TBD_BEFORE_E2E` | 배포하지 않음 |
| fixture와 실제 주택 ID 바인딩 | `TBD_BEFORE_E2E` | 운영·데모 서버 미접속 |
| Planner 전역 동시 요청 | `TBD_BEFORE_LOAD_TEST` | 현재 직접 호출에 중앙 제한 없음 |
| Planner 전역 큐 길이 | `TBD_BEFORE_LOAD_TEST` | 현재 에이전트별 skip만 존재 |
| RunPod 비용 | `TBD_BEFORE_LOAD_TEST` | RunPod 호출 금지 범위 |
| 주거용 소유권 proof | `TBD_BLOCKING` | 현재 모든 활성 PROPERTY가 집 수에 포함될 수 있음 |

## 5. 드라이런 fixture 결과

| Fixture | 목적 | 예상 | 결과 |
|---|---|---|---|
| A | 1,500·2,000 → 500 | 성공 | PASS |
| B | 1,500·2,600 → 1,100 | 성공 | PASS |
| C | 가격 변경·stale 차단·새 판단 | 성공 | PASS |
| D | action→result→nextDecision 정상 trace | 성공 | PASS |
| E | `ACTION_RESULT_RECORDED` 누락 | 실패 | `ACTION_RESULT_MISSING` 탐지 |
| F | 같은 actionKey로 `ACTION_STARTED` 중복 | 실패 | `DUPLICATE_ACTION` 탐지 |
| G | local·RunPod fixture digest 불일치 | 실패 | `COMPARISON_CONDITION_MISMATCH` 탐지 |

## 6. 테스트 결과

```text
node agents/ai-citizen/experiments/dry-run.mjs
PASS

node --test agents/test/ai-citizen-experiment-contract.test.mjs
15 tests · 15 pass · 0 fail

node --test agents/test/*.test.mjs
463 tests · 463 pass · 0 fail
```

추가 검증 사례:

- 잘못된 shortfall
- 필수 이벤트 누락
- stale 계획 실행
- decisionId 재사용
- 중복 actionKey 실행 시작
- 결과 없는 성공
- 다음 계획 누락
- 같은 실험에 다른 모델 조건 혼입
- local·RunPod 입력 조건 불일치

## 7. 현재 구현의 측정 공백

1. **주거용 완료 증명**: `homes`와 `ownedHomeIds`가 모든 활성 `PROPERTY`를 포함한다. 비주거 자산이 `HOME_OWNER`를 완료할 수 있다.
2. **trace ID**: 기존 판단·행동은 `correlationId`, `decisionId`, `actionKey`를 연결할 수 있다. `scenarioRunId`, `planId`, `actionResultId`, `nextDecisionId`는 전용 저장 경로가 없다.
3. **실험 메타데이터**: model/prompt/schema 일부는 Shadow evidence에 있다. runtime version, contract version, commit/deploy SHA, environment, cold start는 완전하지 않다.
4. **분리 지연**: 현재 모델 총 지연은 있다. queue, inference, schema validation, precheck, action execution, E2E 분리는 없다.
5. **부하 제어**: Shadow는 에이전트별 한 요청만 허용한다. Planner 전체 동시성·큐는 정해지지 않았다.
6. **RunPod 비교**: 같은 모델·같은 fixture 비교 계약만 만들었다. 실제 endpoint, GPU, 비용 수집은 아직 없다.

## 8. 강신일 기능에 필요한 추가 로그

- 모든 이벤트의 `scenarioRunId`
- 판단 요청의 `requestId`
- 실행 가능한 계획의 `planId`
- 결과 저장의 `actionResultId`
- 결과 뒤 판단의 `nextDecisionId`
- 가격 변경 전후 snapshot/ledger version
- stale precheck의 `executed:false`
- 서버·월드 proof
- 실험 계약·commit·deploy·환경 버전
- 단계별 지연과 자원 사용량

## 9. 판정

**PASS — 실험 계약과 결정론적 드라이런 기준.**

- 기계 판독 계약 존재
- 성공·실패 기준 명확
- 정상·실패 fixture 판정 작동
- 실제 구현 없이 trace 연결 검증 가능
- 강신일 3B 기존 파일 수정 없음

실제 E2E 실행은 **주거용 소유권 proof가 보완될 때까지 차단**한다. 이는 드라이런 계약 실패가 아니라 실험 시작 전 구현 게이트다.
