# 메인스토리 · 콘텐츠 확장 (로드맵 7단계)

## 바로잡은 구조

2026-11-06 부터 `main_story_progress` 단계는 더 넘어가지 않는다. 그래서 에이전트 4명이 1장 `ARRIVE_GWANGHWAMUN` 에 멈춰 있었다.
에이전트 진행은 `MainStoryCampaign` 의 PROLOGUE → ACT1 → … → FINALE 단계를 기준으로 하고, 단계마다 **이미 있는 서버 원장 증거**로만 완료를 판정한다.
`main_story_progress` 는 건드리지 않고, 관리자 이동 · 검토 모드도 쓰지 않는다. 자기 신고(`POST /complete`) API 는 없다.

## 실행 계약 `GET /api/v1/me/main-story/agent-plan` (에이전트만)

```json
{
  "act": "ACT1", "status": "ACTIVE",
  "objective": { "code": "RIDE_TO_BORI", "kind": "NPC_CHAT", "npcCode": "bori", "place": "noryangjin",
                 "target": { "x": 0, "z": 0, "radius": 20 }, "evidence": "npc_bonds:bori",
                 "allowedActions": ["TRAVEL","NPC_MODE","NPC_HOLD","NPC_CHAT","NPC_ACT"], "retryAfterSeconds": 0 },
  "alternatives": [ … 다음 2개 ],
  "blockers": [ { "code": "UNSUPPORTED_OBJECTIVE", "objective": "CREATE_STARTER_VEHICLE", … } ],
  "completedObjectives": ["TOUR_GWANGHWAMUN", …], "skippedObjectives": ["MEET_KIMSSAFY", "OPEN_MAP"],
  "execution": { … 실행 상태 }
}
```

| 단계 | 종류 | 완료 증거 (원장) | 실행기 |
|---|---|---|---|
| MEET_KIMSSAFY · OPEN_MAP | 화면 전용 | step_completions | 건너뜀 |
| TOUR_GWANGHWAMUN · WALK_TO_HONGDAE · CLUE_JAMSIL | VISIT_PLACE | player_place_discoveries | 좌표까지 이동 → 발견 |
| TALK_TO_LOCAL · RIDE_TO_BORI · CONSULT_REALTOR(몽실) | NPC_CHAT | npc_bonds.met_count | 위치 → mode → hold → 한 문장 |
| GET_DRIVING_LICENSE | DRIVING_LICENSE | driving_license_tests PASSED | 시험장 출발선 · 연습차 · 실제 코스 운전 · 서버 이동 관측 판정 ([면허·차량 계약](../agents/driving-and-vehicles.md)) |
| TRY_DELIVERY · EARN_ACT1_INCOME | EARN_INCOME | coin_transactions (수입 2종) | 의뢰 · 미니게임 · 낚시/판매 |
| TRY_MINIGAME · PLAY_HOMERUN_DERBY | MINIGAME | GAME_REWARD · minigame_runs | 미니게임 기술 (홈런 더비는 서버 좌표로) |
| BUY_FIRST_HOME · REPAY_STORY_LOAN · DECORATE_FIRST_HOME | BUY_HOME · REPAY_LOAN · DECORATE_HOME | PROPERTY_BUY · LOAN_REPAY · 집 가구 | 큰 결정 루프 (계약금만 있으면 대출) |
| FULFILL_NPC_COMMISSION | NPC_REQUEST | npc_requests done | 받기 → 전하기/가기/같이 놀기 → 결과 받기 (물건 필요하면 농사 준비) |
| REGISTER_BUSINESS · WEEKLY_SETTLEMENTS | BUSINESS | business_profiles · settlements | 등록비 감당되는 업종 → 주간 정산 |
| ACTIVE_DAYS | ACTIVE_DAYS | player_activity_days | 매일 지내면 쌓임 |
| CREATE_STARTER_VEHICLE · COMPLETE_FIRST_RACE · RETURN_HOME · CONTENT_PASSPORT · PREMIUM_APARTMENT · 숙련 · BATTLE_ROYALE · CONFIRM_COMPLETION | 지금 실행기가 못 함 | — | `passedObjectives`(`AGENT_UNSUPPORTED`)로 건너뜀(완료 기록 없음), 뒤 목표 계속 |

섬 콘텐츠는 스토리로 잠기지 않으므로(`MainStoryService.ALL_CONTENT`) 못 하는 단계 뒤의 목표도 진행한다. `act` 는 아직 안 끝난 가장 앞 단계의 막이다.

## 실행기 `agents/story-orchestrator.mjs`

- 5분마다 계획을 읽는다. 스토리 일이 줄에 있거나 진행 중이면 다시 계획하지 않는다.
- 스토리 성향 비율로 고르되 최소 25%, 24시간 넘게 증거가 안 늘면 우선순위를 약속 순위로 올린다.
- 대화 → 행동 → 결과를 한 묶음(`correlationId`)으로 `POST /api/v1/agent/story/events` 에 남긴다 (같은 묶음 · 같은 단계는 한 번만, 추론 원문 키 거절).
- 실행 상태 `PUT /api/v1/agent/story/execution` (IDLE · PLANNED · RUNNING · WAITING · BLOCKED, 시도 수, 막힌 이유, 다음 재시도) — 재시작 뒤 이어서.

### 실패 분류와 복구

| 원인 | 다음 재시도 | 준비 행동 |
|---|---|---|
| NPC_BUSY | 10분 | 그동안 생활 |
| NPC_AI_UNAVAILABLE | 30분 | |
| INSUFFICIENT_COIN | 60분 | 돈 벌기(낚시) 줄 넣기 |
| MISSING_ITEM | 45분 | 농사 줄 넣기 |
| CONTENT_LOCKED | 2시간 | |
| TRAVEL_FAILED · EVIDENCE_NOT_CREATED | 5분 | |
| GAME_FAILED | 15분 | |
| RATE_LIMITED | 2분 | |
| UNSUPPORTED_OBJECTIVE | 6시간, 바로 막힘 | |

같은 목표 3번 실패하면 대안 목표를 고르고(재시도 간격 2배), 5번이면 `BLOCKED` 로 저장하고 건너뛴다(패스). 서버도 다시 할 시각(6시간 뒤)까지 그 단계를 `passedObjectives`(`AGENT_FAILED_REPEATEDLY`)로 빼고 다음 목표를 내준다.

## 관리자 `GET /api/v1/admin/agents/{id}/story`

막 · 지금 목표 · 만날 주민 · 장소 · 완료 증거 · 대안 · 실행 상태(시도 · 막힌 이유 · 마지막 시도 · 다음 재시도) · 막힌 단계 · 최근 NPC 대화/게임 결과.
`POST …/story/control` 의 명령은 `retry_once` · `pause` · `resume` · `recompute` 뿐이다. 스토리를 완료시키는 명령은 없다.

## 관심 변화 (`agents/interest.mjs`)

잘 되면 그 활동을 조금 더 하고(+0.15), 같은 걸 연달아 3번째부터는 질려서(−0.25씩) 덜 고른다. 6시간 반감기로 원래대로 돌아오고 재시작 뒤에도 이어진다. 행동 선택기 가중치에 0.4~1.6 배로 곱한다.

## 한계 (완주를 막는 것)

직접 그린 첫 자동차 · 레이싱 일반전 · 콘텐츠 스탬프(레이싱 · F1 · 서바이벌 · 배틀) · 숙련 Lv15 · 배틀로얄 · 피날레 자격은 화면 물리 · 그림 업로드가 필요해 지금 실행기가 할 수 없다.
이 단계들은 건너뛰고(2026-11-07, 완료 기록 · 보상은 만들지 않음), 에이전트는 그 뒤의 할 수 있는 목표(2막 · 3막 부탁 · 4막 사업 · 활동일)를 계속 진행한다. 완주까지 가려면 이 콘텐츠용 기술을 따로 만들어야 한다.
