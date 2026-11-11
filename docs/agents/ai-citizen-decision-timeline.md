# AI 시민 7단계: 신일 판단 · 행동 타임라인 화면

관리자 화면에서 신일(AI 시민)의 흐름을 실제 서버 기록으로 따라간다:
집 마련 목표 → 판단 당시 돈 · 집값 → 행동 후보 → AI 선택 → 서버 검증 → 실제 결과 → 집값 변경 → 기존 판단 무효 → 새 판단 → 다음 행동 → 집 구매.

- 기준: master `550756d59` (5단계 !2062 · 6단계 !2071 포함). 브랜치 `codex/ai-citizen-decision-timeline`, worktree `C:\S15P31B206-timeline`.
- 읽기 전용. ACTIVE 켜기 · 가격 변경 · 초기화 · 구매 버튼은 없다.
- 운영 서버 · 운영 DB · RunPod 는 쓰지 않았다. 확인은 일회용 Docker DB(127.0.0.1) + 로컬 백엔드 + 로컬 vite + 로컬 Ollama qwen3:8b.

## 1. 화면 위치

관리자 → 에이전트 운영 → **에이전트 목록** → 신일 → 탭 **AI 판단 타임라인**
(같은 탭이 에이전트 카드의 상태 패널 `DetailPanel` 에도 있다.) 다른 시민의 기존 탭은 그대로다.

필터: 정책(전체 · AI 실행 · 규칙 실행) · 결과(성공 · 실패 · 건너뜀/무효 · 재계획 · 결과 없음) · 순서 · 실행 묶음(correlationId) · 새로고침 · 쪽 넘기기(20개씩).
자동 갱신은 넣지 않았다(수동 새로고침). 늦게 도착한 옛 응답은 버리고, 탭을 닫으면 응답을 쓰지 않는다.

## 2. API

`GET /api/v1/admin/agents/{playerId}/ai-timeline?page&size&order&policy&outcome&correlationId&from&to` (관리자만)

- 관리자 검사 `AdminGuard.require` → 비관리자 403. 에이전트가 아니면 404. 잘못된 필터 400.
- 이 playerId 의 AI 시민 판단(`agent_decisions.evidence.shadow` 가 있는 것)만. 다른 계정 판단 · 행동은 섞지 않는다 (모든 쿼리에 player_id).
- 판단 ↔ 행동은 **ID 로만**: `agent_action_runs.decision_id = 판단 id` 또는 `agent_decisions.action_key = 행동 키`. 한 판단에 행동이 둘 이상이면 `AMBIGUOUS`, 없으면 `NONE`. 시간이 가까운 것만으로 잇지 않는다.
- 구매는 멱등 키 `ai-home-{판단 id}` 의 `PROPERTY_BUY` 업무와 그 업무의 코인 원장 줄(`business_operation_id`)로 확인.
- 재계획: 다음 판단의 `replan.fromDecisionId` 로 `replacedBy` 를 붙인다.
- 정렬 `created_at, id` (같은 시각이면 id). 쪽 크기 최대 50. 쿼리 수는 쪽 크기와 무관 (판단 · 행동 · 원장 · 구매 · 다음 판단 · 현재 상태).
- 새 클래스 `AgentAiTimeline`, 라우트는 기존 `AgentCoreController` 에 추가. 새 테이블 · 마이그레이션 없음.

## 3. 기록 보완 (새 실행부터)

조사해 보니 판단 당시 목표 집 · 대안 집 가격과 서버 precheck 결과가 저장되지 않았다. 기존 저장 구조(`evidence.shadow`)에 최소 칸만 더했다.

| 칸 | 언제 | 보내는 쪽 | 저장 |
|---|---|---|---|
| `shadow.home` = { target{id,이름,가격,상태}, alternatives(최대 4), buyCandidateIds } | 판단 기록 | 실행기 `shadow.mjs homeAtDecision` | `AgentShadowRecord.home` (정해진 칸만) |
| `shadow.outcome` = { check{verdict,code,price,priceRevision,saleStatus,coins,ledgerVersion}, changes, coinsBefore/After, coinCauses, fishBefore/After, caught, sold, homesBefore/After, propertyId, paidPrice, recovery, apiCode } | 판단 결과 (`POST /agent/decisions/{id}/result` 의 `facts`) | 실행기 `active.mjs` (서버 precheck · 스냅샷 · 코인 원장에서 읽은 값) | `AgentShadowRecord.outcomeFacts` → `jsonb_set(evidence,'{shadow,outcome}')`, AI 시민 판단에만. 추론 · 프롬프트 키면 400 |

옛 기록에는 이 칸이 없다 → 화면은 "기록 없음" (지금 값으로 채우지 않음).

## 4. 화면 항목 ↔ 데이터 원천

| 화면 | 원천 |
|---|---|
| 목표 · 상태 | `agent_goals` (goal_key `long.home`) |
| 최신 잔액 | `players.coin_balance` (지금 값) |
| 사는 집 수 | `AgentAiCitizenActive.residentialHomes` (HOME · APARTMENT · OFFICETEL, 스냅샷과 같은 기준) |
| 목표 집 (지금 값) · 소유 | ACTIVE 설정 목표 id (없으면 마지막 판단의 `home.target`) → `property_parcels` + 소유(`property_instances`·`owned_assets`) |
| 지금 부족액 | 지금 집값 − 지금 잔액, 이미 집이 있으면 "해당 없음" |
| 모드 | 서버 ACTIVE 허가(설정) · 마지막 기록 정책(AI→ACTIVE, RULE→SHADOW/폴백) · 진행 중 행동(`agent_action_runs` SELECTED/STARTED/RUNNING) |
| 판단 시각 · id · 묶음 | `agent_decisions.created_at · id`, `shadow.correlationId` |
| 버전 | `world_state_version`, `shadow.ledgerVersion · model · promptVersion · inputSchema` |
| 판단 당시 잔액 · 부족액 | `shadow.coins · shortfall` |
| 판단 당시 목표 집 · 대안 · 살 수 있는 집 | `shadow.home` (7단계부터) |
| 행동 후보 · 제외와 이유 | `shadow.candidates · excluded` |
| 선택 · 이유 | ACTIVE: `shadow.ai` / SHADOW · 폴백: AI 추천(실행 안 함) + 규칙 `shadow.rule.pick` |
| 서버 검증 | `shadow.outcome.check` (precheck 결과), 무효면 `outcome.changes` |
| 실행 상태 | 연결된 `agent_action_runs.status` |
| 원장 원인 | 연결된 행동의 선택~끝 시간 안 `coin_transactions` 사유별 합 (도감 보상 · 판매 대금 · 집 구매 분리) |
| 잡은 · 판 물고기, 잔액 · 집 수 변화 | `shadow.outcome` |
| 구매 결제 | `business_operations` (키 `ai-home-{id}`) + 그 업무의 코인 원장 |
| 재계획 연결 | `shadow.replan` (앞 판단 id · 원인 · 바뀐 값 · 부족액 전후) + `replacedBy` |
| 목표 집 변경 | `shadow.targetSwitch` |

## 5. 구분 규칙

- **SHADOW**: "AI 추천: … — AI 추천은 실행하지 않음" + "실제 실행: 규칙 행동 …". 서버 검증 칸은 "대상 아님". AI 구매 추천은 결제처럼 보이지 않는다.
- **ACTIVE**: "AI 선택 (실제 실행)" + 서버 precheck + 실제 결과.
- **폴백**(RULE 정책 + fallback.used): 폴백 원인 코드, "AI 행동 성공 아님", 규칙 실행.
- **결과 없음 · 모호**: "결과 기록 없음 (이 판단과 ID 로 이어진 행동 기록 없음)", 둘 이상이면 "연결 확인 필요".
- 낚시 결과는 "잡은 물고기 N마리 (판매 아님)", 수입은 원장 사유별.
- 상태는 글 + 아이콘(✔ ✖ ⊘ ▶ ↻ ⏳ ?). 모든 글은 React 텍스트 (HTML 로 넣지 않음, 시험으로 확인).
- 요약 위에 "출처: 실제 서버 기록" 을 보인다 (fixture 는 "확인 필요").

## 6. 실제 화면 확인 (격리 로컬, 실제 qwen3:8b · 실제 게임 API)

6단계 일회용 DB 는 지워져서 기록을 새로 만들었다. DB 두 개 (`ai-citizen-7a-pg`, `ai-citizen-7b-pg`), 관리자 화면은 로컬 vite → 격리 백엔드, Chrome headless 로 실제 로그인 폼 · 목록 검색 · 탭 클릭.

### 사례 A (`real-case-a-purchase-and-replan.png`, `real-case-a-replan-filter.png`)

| 판단 | 화면에 보인 실제 기록 |
|---|---|
| #7 · #8 SHADOW | AI 추천 낚시 (실행 안 함) · 실제 실행 규칙 farming / battle · 검증 대상 아님 · 결과 "ID 로 이어진 행동 기록 없음" |
| #9 ACTIVE | 잔액 1,500 · 정원 주택 2,000 · 부족 500 · AI 낚시 → "실행 직전 다시 확인: 집값이 판단 때와 달라짐 (PRICE_CHANGED) → 판단 무효", 집값 2,000 → 2,600, 실행 안 함, "다음: #10" |
| #10 ACTIVE | 재계획 ← #9 · 부족액 500 → 1,100 · 같은 행동(낚시)이어도 재계획으로 표시 · precheck READY · 성공 · 도감 보상 +670 · 잡은 물고기 12 (판매 아님) · 1,500 → 2,170 |
| #13 ACTIVE | 물고기 팔기 · 판매 대금 +1,094 · 2,170 → 3,264 |
| #20 ACTIVE | 정원 주택 2,600 구매 · precheck 가격 2,600 (가격 버전 65) · 원장 집 구매 -2,600 · 멱등 키 ai-home-20 · 사는 집 0 → 1 |

요약: 사는 집 1채 · 목표 집 "✔ 신일 소유" · 부족액 "해당 없음". (목표 상태는 `agent_goals` 그대로 "진행" — 실행기를 끈 뒤라 목표 갱신 전.)

### 사례 B (`real-case-b-stale-purchase-rejected.png`)

- #13 AI 구매(2,000) → precheck READY(가격 2,000 · 버전 62) → 결제 순간 409 PRICE_CHANGED → "구매 결제 기록 없음", 잔액 2,100 → 2,100, 사는 집 0 → 0, "다음: #14".
- #14 재계획 ← #13 (부족 0 → 500) · AI 물고기 팔기 → 길찾기 막힘(기존 이동 문제)으로 끝나지 못함 → 실행기 재시작 때 같은 키로 **취소** (⊘ 취소 표시). 실행 중일 때는 "▶ 실행 중", 검증 칸 "⏳ 결과와 함께 기록됨" 으로 보였다.
- 이어서 #27 판매 +83, #31 낚시 도감 보상 +872, #32 정원 주택 2,600 구매.

### 그 밖

- 빈 상태: 다른 시민(돼산) → "AI 시민 판단 기록이 없어요" (`real-empty-state.png`).
- 좁은 화면 390px: 줄바꿈, 가로 넘침 없음 (`real-case-a-narrow-390.png`).
- **목표 집 변경**: 이번 실제 실행에서는 AI 가 대안 집을 고르지 않았다 (잔액이 2,600 을 넘어 목표 집을 삼). 그래서 `FIXTURE-target-switch.png` 는 **시험용 fixture** (6단계 사례 B 숫자를 옮겨 적음, 화면에 "FIXTURE · 실제 서버 기록 아님" 표시, 저장소에 넣지 않은 임시 페이지) 로만 확인했다.
- 폴백 · 권한 없음 · 서버 오류 화면은 자동 시험(SSR 그리기)으로 확인. 실제 브라우저 캡처는 없음.

## 7. 시험

- 백엔드 `AgentAiTimelineApiTest` 4개: 권한 · 검증 · ID 연결(LINKED · AMBIGUOUS · NONE, 시간만 가까운 행동 · 다른 계정 행동 안 이음) · 원장 사유 분리 · 정렬 · 쪽 · 건수 제한 · 필터 · 재계획 연결 · 결과 사실 저장(모르는 키 버림, 추론 키 400, AI 시민 판단만) · 구매 키 확인 · 부분 기록(null).
- 프런트 `aiTimeline.test.js` 10개: SHADOW · ACTIVE · 폴백 · 성공/실패/취소/진행 중/미연결/모호 · 500→1,100 · 목표 변경 · 과거/현재 구분 · 도감 보상 vs 판매 대금 · 기록 없음 · 오류 상태 · 안전한 글 · 실행 버튼 없음.
- 실행기 시험 갱신 (결과 facts · 판단 당시 집 사실).

## 8. 남은 것

- SHADOW 판단의 규칙 행동은 판단 id 로 이어지지 않아 "결과 기록 없음" 으로 보인다 (추측해서 잇지 않음).
- 구매처럼 행동 기록보다 결제가 먼저 남는 경우가 있어 원장 시간 범위는 행동 "선택" 시각부터 잡는다. 구매는 멱등 키로 따로 확인한다.
- `agent_goals` 상태는 실행기가 갱신해야 바뀐다 (실행기를 끄면 "진행" 으로 남을 수 있음).
- 판단 당시 집 사실 · 검증 사실은 이번 단계 실행기부터 남는다. 옛 기록은 "기록 없음".
- 실험 단위 id 는 없어서 correlationId · 날짜 범위로 거른다.

## 9. 후속 수정: SHADOW 결과 연결 · 목표 상태 표시 (코드 수정 완료 · 실행 검증 보류)

> (작성 당시) 이 절의 수정은 **실행 검증을 하지 않았다.** → 부하테스트 종료 뒤 9-5절에서 검증했다. 부하테스트가 같은 서버 · DB · GPU 를 쓰는 동안이라
> 사용자 지시로 테스트 · 테스트 선택기 · 빌드 · 서버 · Docker/DB · Ollama · 브라우저를 하나도 실행하지 않았다.
> 위 1~8절의 확인 결과(실제 화면 · 테스트 수)는 이 수정 **전** 코드 기준이다. 이 수정까지 확인된 것으로 넓혀 읽지 않는다.

### 9-1. SHADOW 판단 ↔ 실제 규칙 행동

- 원인: 실행기는 이미 규칙 선택마다 `correlationId` 를 만들어(`life.mjs` `next()`), 같은 값을 Shadow 판단 기록(`shadow.correlationId`)과
  실제 행동 기록(`agent_action_runs.correlation_id`, ActionTracker)에 붙인다. 그러나 타임라인 API 는 `decision_id` · `action_key` 로만 이어
  SHADOW 카드가 늘 "결과 기록 없음" 이었다. Shadow 판단은 규칙 행동과 다른 판단 id 라 `decision_id` 로는 이어지지 않는다.
- 수정(서버 읽기만, 저장 · 실행기 변경 없음): 규칙 실행 판단(SHADOW · 폴백)은 **같은 계정 · 같은 correlationId · 규칙 출처(source≠ai)** 의
  행동 기록과 잇는다 (`linkBy: CORRELATION`). 그 행동이 다른 AI 시민 판단에 `decision_id` 로 묶여 있으면 잇지 않는다 (ACTIVE 재계획처럼
  한 묶음에 판단이 여럿인 경우). AI 정책 판단은 예전처럼 `decision_id` · `action_key` 로만 잇는다. 시간 · 행동 이름으로 추측하지 않는다.
- 비동기 순서: Shadow 관찰자는 규칙 선택을 곧바로 돌려주고(`observe`) AI 판단은 뒤에서 돈다. 규칙 행동이 AI 응답 전에 끝나든 뒤에 끝나든
  두 기록은 같은 `correlationId` 를 가지며, 서버는 **읽을 때** 잇는다 → 순서와 상관없이 연결되고, 다시 읽어도 같은 결과(중복 연결 없음).
  AI 추천용 ActionTracker · 멱등 키는 없다 (기존 구조 그대로, 시험으로 고정).
- 화면: "AI 추천: … — AI 추천은 실행하지 않음" / "실제 실행: 규칙 행동 …" / 결과 칸 제목 "실제 실행한 규칙 행동의 결과 (AI 추천 결과 아님)",
  "연결: 같은 실행 묶음(correlationId)의 규칙 행동 기록". SHADOW · 폴백 카드에는 구매 결제 줄을 붙이지 않는다 (서버도 ACTIVE 구매만 결제 기록을 찾는다).
- 한계: 관찰자는 한 번에 하나만 돌아서, 앞 판단이 도는 중이면 그 규칙 선택은 판단 기록이 없다 (행동만 있음). 묶음 id 가 없는 예전 행동
  (`correlation_id` 가 행동 키와 같은 OFF 시절 기록)과 이어지지 않은 과거 판단은 그대로 "기록 없음".

### 9-2. 실행기 종료 뒤 목표 상태

- 원인: 저장된 목표(`agent_goals`)는 실행기가 `GET /api/v1/agent/goals` 를 부를 때만 원장으로 다시 판정 · 저장된다. 구매 직후 실행기가 꺼지면
  "진행" 으로 남는다. 타임라인은 저장된 값만 보여 줬다.
- 수정(읽기만): `current.goalFact` = { storedStatus, residentialHomes, requiredHomes(done_when.homesAtLeast, 없으면 1), conditionMet, code }.
  사는 집 수는 기존 판정 `AgentAiCitizenActive.residentialHomes` (HOME · APARTMENT · OFFICETEL, 텃밭 · 차고 제외)를 그대로 쓴다.
  읽기에 실패하면 0 이 아니라 null → "확인 불가". GET 은 목표 원장 · 이벤트를 쓰지 않는다 (이전 초안의 원장 재판정 호출은 넣지 않았다).
- 화면: "저장된 목표 상태" · "현재 주거용 집 소유 N채 (서버 판정)" · 안내
  (ACTIVE+집 → "집 소유 조건 충족 · 목표 기록 갱신 대기", DONE+집 → "목표 완료 · 지금도 사는 집 있음",
  DONE+집 없음 → "과거에 목표 완료 · 지금은 사는 집 없음 (과거 완료는 그대로 둠)", 소유 확인 실패 → "확인 불가").
  과거 판단 카드에는 지금 소유 정보를 넣지 않는다.
- 추가 제안(이번 범위 밖): 구매 성공 직후 실행기가 목표를 한 번 다시 읽게 하거나, 구매 트랜잭션에서 목표 원장을 갱신하는 보완.

### 9-3. 작성한 회귀 시험 (실행 안 함)

- `agents/test/ai-citizen-shadow.test.mjs` 7-1 ~ 7-6: AI 응답 전 규칙 행동 완료 · AI 응답 후 완료 · AI 오류 + 규칙 성공 · 규칙 행동 실패 · 취소 ·
  진행 중 · 관찰 겹침(판단 기록 없는 규칙 선택) · 행동 키 하나(AI 추천용 ActionTracker 없음) · 멱등 키 미사용.
- `AgentAiTimelineApiTest.실행_묶음_연결`: SHADOW ↔ 같은 묶음 규칙 행동, 다른 계정 · AI 실행 행동 · 다른 AI 시민 판단에 묶인 행동 · AI 정책 판단 미연결,
  과거 미연결 유지, 다시 읽어도 같음(중복 없음), SHADOW 구매 추천에 결제 기록 없음.
- `AgentAiTimelineApiTest.목표_상태와_소유_사실`: ACTIVE+1 · DONE+1 · ACTIVE+0 · 텃밭/차고만 · DONE+0, 조회 전후 목표 원장 · 이벤트 그대로, 판단 카드에 지금 소유 없음.
- `AgentAiTimelineGoalFactTest` (DB 없는 단위): 판정표 · 소유 조회 실패 → null · homesAtLeast 읽기.
- `frontend/tests/aiTimeline.test.js` 마지막 두 시험: SHADOW 구매 추천 + 규칙 낚시 결과 구분 · 묶음 표시 · 실패/진행 중/미연결, 목표 안내 · 확인 불가 · 과거/현재 구분.

### 9-4. 부하테스트 종료 뒤 할 검증 (순서)

1. `cd backend && ./gradlew compileJava compileTestJava` (컴파일)
2. `node --test agents/test/ai-citizen-shadow.test.mjs` → `node --test agents/test/*.test.mjs`
3. `cd frontend && node --test tests/aiTimeline.test.js` → `TEST_BASE_SHA=$(git merge-base HEAD origin/master) npm run test:related`
4. `./gradlew test --tests '*AgentAiTimeline*'` → `TEST_BASE_SHA=$(git merge-base HEAD origin/master) bash scripts/run-backend-tests.sh related`
5. 격리 로컬 화면 확인 (일회용 DB · 로컬 백엔드 · vite): SHADOW 카드에 "실제 실행한 규칙 행동의 결과" 와 상태가 보이는지, 구매 뒤 실행기를 끈 상태에서 "집 소유 조건 충족 · 목표 기록 갱신 대기" 가 보이는지 캡처
6. 그 뒤에만 Draft 해제 · 파이프라인 (사용자 결정)

### 9-5. 부하테스트 종료 뒤 실행 검증 (2026-11-11)

시험 (커밋 e55e5cff2 기준):

| 검증 | 결과 |
|---|---|
| 백엔드 컴파일 (main · test) | 통과 |
| `node --test agents/test/ai-citizen-shadow.test.mjs` | 41/41 (처음 7-5 하나가 시험 순서 문제로 실패 → 규칙 행동 시작을 기다리게 시험만 고침) |
| `node --test agents/test/*.test.mjs` | 572/572 |
| `frontend/tests/aiTimeline.test.js` | 12/12 |
| `./gradlew test --tests *AgentAiTimeline*` | 9/9 (ApiTest 6 · GoalFactTest 3) |
| 백엔드 selector `run-backend-tests.sh related` | 252/252 (처음 4개 실패: 새 시험 닉네임이 `AgentGoalsApiTest` 와 같아 같은 시험 DB 에서 충돌 → 닉네임만 바꿈. 기존 master 실패 아님) |
| 프런트 selector `npm run test:related` | 72/72 |

실제 브라우저 (일회용 DB `ai-citizen-7c-pg` · 로컬 백엔드 · 로컬 vite · 실제 qwen3:8b · Chrome headless, 실제 로그인 폼):

- **실제 기록** `real-followup-shadow-link-and-goal-pending.png`
  - SHADOW #7: "AI 추천: 돈 벌기: 낚시 — AI 추천은 실행하지 않음" / "실제 실행: 규칙 행동 fishing" /
    결과 칸 "실제 실행한 규칙 행동의 결과 (AI 추천 결과 아님)" → "⊘ 취소: 낚시 (규칙 실행)", "연결: 같은 실행 묶음(correlationId)의 규칙 행동 기록",
    서버 원장 도감 보상 +627 (행동이 끝나기 전 SHADOW 실행기 시간 제한 → 다음 실행기 시작 때 같은 키로 취소, RESTARTED).
    DB 에서도 그 판단의 correlationId 와 같은 행동은 신일의 규칙 행동 하나뿐 (다른 계정 행동 없음).
  - ACTIVE #11 판매 · #15 정원 주택 2,000 구매 뒤 **실행기를 바로 끔** → 저장된 목표 `long.home` ACTIVE 그대로인데 화면은
    "저장된 목표 상태: 진행 / 현재 주거용 집 소유: 1채 / 안내: 집 소유 조건 충족 · 목표 기록 갱신 대기", 부족액 "해당 없음".
  - 화면 조회 전후 DB 비교: 목표 5개 상태 · 진행률 · 갱신 시각, 이벤트 수 · 마지막 id, 잔액, 코인 거래 수, 소유 자산, 판단 · 행동 기록 수와 마지막 시각 **모두 같음**.
- **실제 기록** `real-followup-farm-not-home.png`: 돼산은 텃밭(FARMTOWER-0001, FARM)만 가짐 → "현재 주거용 집 소유: 0채".
- **FIXTURE** `FIXTURE-followup-unknown-and-unlinked.png` (화면에 "FIXTURE · 실제 서버 기록 아님", 저장소에 넣지 않은 임시 페이지): 소유 조회 실패 → "확인 불가" (0채 아님),
  연결 정보 없는 과거 SHADOW 기록 → "결과 기록 없음". 이 둘은 실제 기록으로 만들 수 없어(DB 를 망가뜨리거나 과거 기록을 지어내야 함) fixture 와 자동 시험으로만 확인했다.

남은 한계: 관찰이 겹쳐 판단 기록이 없는 규칙 선택은 이어지지 않는다. 묶음 id 가 없는 예전 기록은 "기록 없음". 저장된 목표 갱신은 여전히 실행기가 목표를 다시 읽을 때(제안: 구매 직후 한 번 읽기).
