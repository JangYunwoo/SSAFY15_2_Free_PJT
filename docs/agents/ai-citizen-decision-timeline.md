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
