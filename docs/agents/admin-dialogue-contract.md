# 에이전트 관리자 · 생성기 · 대화 계약 (터미널 2, 2026-11-07)

작업 지시: `문종빈/1107/개선/2_관리자_생성기_대화/작업프롬프트.md`

## 1. 계정 유형

- `accounts.account_type`: `REAL_USER` · `AI_AGENT` · `GUEST_BOT` · `ADMIN` · `TEST_ACCOUNT` (마이그레이션 `V20261107113352__account_types_agent_admin_dialogue.sql`).
- 기존 계정은 한 번만 채운다 (에이전트 카드 · 관리자 역할 · 성능 도구가 예약한 로그인 ID). 새 계정은 트리거가 정한다.
  - 로그인 ID 가 에이전트 카드에 있으면 `AI_AGENT` (카드를 나중에 만들어도 같음)
  - 관리자 역할을 주면 `ADMIN`, 빼면 `REAL_USER` (에이전트 · 시험 계정은 그대로)
- 닉네임 모양으로 추정하지 않는다. 닉네임이 `bot17` 이어도 실제 유저는 `REAL_USER`.
- `GET /api/v1/admin/players?type=REAL_USER|AI_AGENT|ADMIN|TEST|ALL` — 기본 `REAL_USER`. 행마다 `accountType`,
  `summary.byType.<유형>.{active,online,deleted,total}` (한 계정은 한 유형에만).
- 실제 유저 행동 학습 표본(`HumanBehaviorAnalysis` · `AgentUserChatLearning` · 닉네임 학습)은 `REAL_USER` 만.

## 2. 에이전트 목록 · 상세

- `GET /api/v1/admin/agents/board/page?page&size&q&status&place&goal&problem&sort` → `{ agents[], page, size, total, totalPages, allAgents, places[] }`.
  줄마다 `goalSummary`("집 구매 38%") · `goalProgress` · `problems`(개수) · `severity`(high|medium|none) · `onDuty`. 줄은 20초 캐시.
- 상세 패널은 `frontend/admin/agentObservation.js` 의 한 모양만 읽는다:
  `{ summary{doing,why,next}, goals{long,current,doneWhen,progress,lastProgressAt,blocked,steps[]}, memories[], actions[], evidence[], aiMode, degraded }`.
  - 터미널 1 관측 API(`docs/agents/core-contract.md` §11)에 연결됨: 지금 · 왜 · 다음 · 현재 목표는 `GET /admin/agents/{id}/observability`,
    행동 기록 · 완료 증거는 `GET /admin/agents/{id}/actions?size=50`. 목표 나무 · 기억 · 관계 · 7일 분포는 `GET /admin/agents/{id}/detail`.
  - 관측 API 가 실패하면 상세만으로 같은 모양을 만들고 `degraded` 에 이유를 보여 준다. 상세가 실패하면 오류 + 다시 시도.
  - 목록의 심각도에는 터미널 1 `attention`(같은 원인 5번 이상 실패)을 더한다 — 실패 원장을 따로 만들지 않는다.
  - 터미널 3 장소 · 콘텐츠 증거는 행동 기록의 `evidence.level` 로 받는다 (콘텐츠 원장을 화면에서 복제하지 않는다).

## 3. 출퇴근 고정

- `PUT /api/v1/admin/agents/workforce { mode: auto|all_in|all_out|fixed, fixedOn: "HH:MM", fixedOff: "HH:MM", ... , reason }`.
- `fixed` 는 KST 매일 `fixedOn ~ fixedOff`(자정 넘김 가능) 모두 출근(`forcedOnDuty=true`), 밖이면 모두 퇴근. 개인 프로필 · 자동 교대보다 우선, 새 에이전트도 따름, DB 저장.
- `settings_version` 은 값이 바뀔 때만 오른다. `GET /api/v1/agent/duty` 가 `version` 을 주고 읽은 버전을 `agent_duty_acks` 에 남긴다.
- 관리자 응답 `delivery{acked,waiting,failed,targets,confirmed,notReached[]}` — 화면은 `confirmed` 일 때만 "반영됨".

## 4. 생성기

- `POST /api/v1/admin/agents/generate { mode: all|life|game|ai|profile }` — 초안만 (저장은 `POST /admin/agents/full`, 관리자 승인).
  - 초안마다 `nicknameCandidates`(3~5개, 숫자 꼬리 없음) · `validation`(schema · content · consistency · duplicate · nickname · approval).
  - `ai` 인데 AI 가 꺼졌거나 초안이 검사를 못 넘으면 같은 기준의 규칙 생성기, `by=rule` 과 `issues` 로 출처를 알린다.
  - `profile` 은 기준 카드의 행동 프로필만 다시 뽑고 `changes[{field,label,before,after}]` 를 준다. 20번 뽑아도 같으면 `422 PROFILE_UNCHANGED`.
  - `partial` · `similar` 는 없앴다 (`400 INVALID_MODE`).
- 생성기 닉네임은 숫자 꼬리를 붙이지 않는다. 겹치면 다른 후보를 다시 뽑는다.

## 5. 대화

- 실행기 답: 답변권(`/agent/chat/claim`) → 대사 후보 DB(`/agent/dialogue/select`) → 후보가 없거나 문맥을 이어야 할 때만 LLM(`/agent/chat-reply`, `memory` 포함).
  서버가 일부러 침묵을 고르면(반복 호출 · 모르는 사람이 이름만 부름) 말하지 않는다. 다른 에이전트 이름을 부른 말에는 끼어들지 않는다.
- 상대는 `speakerId`(섬 공개 번호 또는 UUID)로 플레이어 ID 에 잇는다 (`AgentCounterparts`). 없을 때만 닉네임.
- `agent_conversation_state`: 답 못 한 질문은 원문 대신 `unanswered_intent`, 약속은 `promise_activity · promise_status · promise_plan_id`.
  `select` 응답 `memory{lastTopic,lastIntent,unansweredIntent,turns,promise}` — 원문 없음.
- 말로 수락한 약속(`promise.status=accepted`)은 실행기가 사회 계획(`/agent/social-plans`)을 만들고 `POST /agent/dialogue/promise {speakerId, planId, status}` 로 잇는다.
- 이름만 불렀을 때: 10분 안에 주제가 있던 대화나 답 못 한 질문이 있으면 `FOLLOW_UP`(LLM 이 이어 감), 2분 안에 여러 번이면 침묵.
