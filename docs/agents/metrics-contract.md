# 에이전트 평가 지표 계약 (계산식 `eval-v2`, 실패 분류 `failure-v1`)

변경 전후를 **같은 정의 · 같은 기간 · 같은 분모**로 비교하기 위한 계약이다. 계산식을 바꾸면 `AgentEvaluation.FORMULA_VERSION` 을 올리고 여기에 적는다.
수치를 좋게 보이게 하려고 실패 표본을 빼지 않는다: 알 수 없는 실패는 `UNCLASSIFIED` 로 세고, 옛 행(분류 열이 빈 행)도 같은 표로 분류해 센다.

## 기준선 수집 방법

1. 이 MR 이 배포된 직후(새 코드가 아직 데이터를 거의 만들지 않았을 때) 관리자 API 로 지난 24시간 스냅샷을 남긴다.
   `POST /api/v1/admin/agents/evaluation/snapshots { "label": "1107-core-baseline", "hours": 24, "reason": "핵심 두뇌 변경 전 기준선" }`
   새 계산식은 옛 행도 같은 방식으로 분류하므로 변경 전 데이터의 기준선이 된다.
2. 아래 SQL 기준선(평가 API 에 없는 지표)을 운영 DB 읽기 전용 계정으로 같은 24시간 창에서 실행해 결과를 MR · 운영 기록에 붙인다.
3. 24시간 · 50명 운영 뒤 같은 API · 같은 SQL 로 다시 재고 `GET /api/v1/admin/agents/evaluation/compare?from=&to=` 로 비교한다.

> 이 저장소 작업 환경에서는 운영 DB 에 접근할 수 없어 기준선 **값**은 아직 비어 있다. 정의 · 쿼리 · 수집 절차만 확정한다.

## 지표 정의

창(window): 평가 API `hours` (기본 24). 행동은 `selected_at` 이 창 안인 것, 하트비트는 `at` 이 창 안인 것.

| 지표 | 계산식 | 분모 | 제외 | 출처 |
|---|---|---|---|---|
| 행동 선택 수 | `count(*)` | — | 없음 | `agent_action_runs` · API `actions.selected` |
| 실제 시작 수 | `count(*) WHERE started_at IS NOT NULL` | — | 없음 | 아래 SQL B1 |
| 완료 수 | `status='DONE'` | — | 없음 | `actions.done` |
| 확인된 성공 수 | `status='DONE' AND evidence_level='both'` | — | 없음 | `actions.verifiedDone` |
| 증거 없는 완료 | `status='DONE' AND evidence_level<>'both'` | — | 없음 | `actions.unverifiedDone` |
| 실패 수 | `status='FAILED'` | — | 없음 | `actions.failed` · 종류별 `failureClasses` |
| 취소 수 | `status='CANCELLED'` | — | 없음. 이유별 `cancelReasons` | `actions.cancelled` |
| 성공률 | `done / (done + failed)` | 끝난 행동 중 취소 제외 | 취소(관리자 중지 · 출퇴근 · 서버 종료 · 끼어들기)는 실패가 아니라 분모에서 뺀다 | `totals.successRate` |
| 확인된 성공률 | `verifiedDone / (done + failed)` | 같음 | 같음 | `totals.verifiedSuccessRate` |
| 30초 안에 시작 안 된 비율 | `(started_at 없음 또는 started_at - selected_at > 30초) / 대상` | 고른 지 30초가 지난 행동 (평가 시각 기준) | 아직 30초 안 된 행동만 (판단 보류) | `startLag` |
| 같은 행동 3회 이상 반복 실패한 에이전트 수 | `repeatedFailures` 가 비어 있지 않은 에이전트 | 에이전트 수 | 없음 | `totals.agentsWithRepeatedFailures` |
| 관리자 주의 에이전트 수 | 같은 원인 5회 이상 | 에이전트 수 | 없음 | `totals.agentsNeedingAttention` · `/admin/agents/attention` |
| 목표 달성률 | `DONE / (DONE + ABANDONED)` 목표 | 창 안에 끝난 목표 | 진행 중 목표 | SQL B2 |
| 목표별 평균 정체 시간 | `avg(now - updated_at)` ACTIVE · BLOCKED 목표, 종류별 | 진행 중 목표 | 끝난 목표 | SQL B3 |
| 대화 반복률 | 같은 에이전트의 같은 문장 / 에이전트 채팅 수 | 에이전트 채팅 | 없음 | SQL B4 |
| 응답 성공률 | `ok` 인 `chat` 목적 AI 호출 / `chat` 목적 호출 | 건너뜀(`skipped`) 포함 | 없음 | `agent_ai_calls` SQL B5 |
| AI 평균 · p95 지연 | `avg(latency_ms)` · `percentile_cont(0.95)` | 실제 호출 (`latency_ms` 있는 것) | 캐시 · 건너뜀 (지연 없음) | `ai.avgLatencyMs` · `ai.p95LatencyMs` |
| AI 호출 수 · 실패율 | `count(*)` · `1 - ok/count` | 모든 호출 기록 | 없음 | `ai.calls` · `ai.failureRate` |
| 에이전트별 비용 | `sum(prompt_chars)` (대략의 비용) · 호출 수 | — | 없음 | `/admin/agents/ai-usage` · SQL B5 |
| 약속 생성 · 수락 · 현장 도착 · 완료율 | 생성 수, `ACCEPTED 멤버 / 초대 멤버`, `arrived_at 있는 수락 멤버 / 수락 멤버`, `DONE / 끝난 약속` | 각 줄 | 없음 | SQL B6 |
| 사람 개입 없이 정상 활동한 시간 | 관리자 지시 중이 아니고 멈춤 구간 밖인 하트비트 사이 시간 합 (사이 3분 이하) | — | 3분 넘는 공백(끊김) | `autonomousMinutes` |
| 멈춤 · 무한 반복 · 중복 · 기억 오류 | 기존 정의 (docs/designs/agent-evaluation.md) | 기존 | 기존 | 기존 |

## 기준선 SQL (`:from` = 창 시작, `:to` = 창 끝)

```sql
-- B1 선택 · 시작 · 완료 · 확인된 성공 · 실패 · 취소 · 30초 안에 시작 안 됨
SELECT count(*) AS selected,
       count(*) FILTER (WHERE started_at IS NOT NULL) AS started,
       count(*) FILTER (WHERE status='DONE') AS done,
       count(*) FILTER (WHERE status='DONE' AND evidence_level='both') AS verified_done,
       count(*) FILTER (WHERE status='FAILED') AS failed,
       count(*) FILTER (WHERE status='CANCELLED') AS cancelled,
       count(*) FILTER (WHERE selected_at <= :to - interval '30 seconds'
                          AND (started_at IS NULL OR started_at - selected_at > interval '30 seconds')) AS not_started_30s,
       count(*) FILTER (WHERE selected_at <= :to - interval '30 seconds') AS start_eligible
FROM agent_action_runs WHERE selected_at >= :from AND selected_at < :to;

-- B2 목표 달성률
SELECT count(*) FILTER (WHERE status='DONE') AS done, count(*) FILTER (WHERE status='ABANDONED') AS abandoned
FROM agent_goals WHERE finished_at >= :from AND finished_at < :to;

-- B3 목표별 평균 정체 시간 (분)
SELECT kind, count(*) AS goals, avg(extract(epoch FROM (:to - updated_at)) / 60) AS avg_stuck_min
FROM agent_goals WHERE status IN ('ACTIVE','BLOCKED') GROUP BY kind ORDER BY avg_stuck_min DESC;

-- B4 대화 반복률 (에이전트만)
WITH a AS (SELECT p.id FROM players p JOIN auth_identities ai ON ai.account_id=p.account_id
           JOIN agent_cards c ON c.login_id=ai.provider_subject WHERE ai.provider='LOCAL'),
     c AS (SELECT h.player_id, h.text FROM island_chat_history h JOIN a ON a.id=h.player_id WHERE h.at >= :from AND h.at < :to)
SELECT count(*) AS lines, count(*) - count(DISTINCT (player_id, text)) AS repeated FROM c;

-- B5 AI 호출 · 응답 성공률 · 지연 · 대략의 비용 (목적별)
SELECT purpose, count(*) AS calls, count(*) FILTER (WHERE ok) AS ok, count(*) FILTER (WHERE skipped) AS skipped,
       avg(latency_ms) AS avg_ms, percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95_ms, sum(prompt_chars) AS chars
FROM agent_ai_calls WHERE created_at >= :from AND created_at < :to GROUP BY purpose;

-- B6 약속
SELECT count(DISTINCT p.id) AS plans,
       count(*) FILTER (WHERE m.role='guest') AS invited,
       count(*) FILTER (WHERE m.role='guest' AND m.response='ACCEPTED') AS accepted,
       count(*) FILTER (WHERE m.response='ACCEPTED' AND m.arrived_at IS NOT NULL) AS arrived,
       count(*) FILTER (WHERE m.response='ACCEPTED') AS accepted_all,
       count(DISTINCT p.id) FILTER (WHERE p.status='DONE') AS done,
       count(DISTINCT p.id) FILTER (WHERE p.status IN ('DONE','FAILED','CANCELLED','DECLINED')) AS finished
FROM agent_social_plans p JOIN agent_social_plan_members m ON m.plan_id=p.id
WHERE p.created_at >= :from AND p.created_at < :to;

-- B7 실패 종류 (옛 행은 failure_code 로 같은 표에 맞춰 분류: AgentFailures.classify)
SELECT coalesce(failure_class, 'UNCLASSIFIED(legacy:' || coalesce(failure_code,'-') || ')') AS cls, count(*)
FROM agent_action_runs WHERE status='FAILED' AND selected_at >= :from AND selected_at < :to GROUP BY 1 ORDER BY 2 DESC;
```

B7 의 옛 행은 SQL 만으로 분류하지 않는다. 평가 API(`failureClasses`)가 Java 표로 분류한 값이 기준이다.

## 장기 운영 판정 (완료 기준)

| 판정 | 기준 |
|---|---|
| 무한 반복 없음 | `loops` · `repeatedFailures` 의 같은 구간이 1시간 넘게 이어지지 않음 (실행기 `LoopDetector` 30분 쉼 + REPLAN) |
| 영구 lease 없음 | `agent_leases` 중 `expires_at < now() - 10분` 인데 그 에이전트 하트비트가 이어지는 행이 없음 |
| 모든 실패 분류 | `failureClasses.UNCLASSIFIED` 비율을 보고, 새 코드가 나오면 `failure-v2` 로 표에 추가 |
| 돈 · 보상 한 번 | `duplicateRate` = 0, `replayedReports` 는 흡수됐는지만 확인 |
| AI 없이 생활 지속 | AI `RULE` 모드 구간에도 `autonomousMinutes` 가 줄지 않음 |
