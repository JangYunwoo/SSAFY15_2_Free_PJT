# 에이전트 관계형 채팅 (2026-11-07)

## 바뀐 점

- 사람 채팅 원문을 대사 후보(`agent_utterance_templates`, `source=user_chat`)로 넣지 않는다. 이미 들어간 원문 후보는 마이그레이션에서 지웠다.
- 사람 채팅에서는 말투 집계만 남긴다 (`agent_chat_style_profile`): 존댓말·반말 비율, 평균 길이 구간, ㅋㅋ/ㅎㅎ·이모티콘 빈도, 질문·감탄 비율, 짧은 말 비율, 장소별 시간당 대화 수.
  원문 · 닉네임 · 개인정보 · LLM 추론 원문은 저장하지 않는다. 숫자·링크·개인정보·관리자·에이전트 채팅은 집계에도 넣지 않는다.
- 실행기는 고정 문장을 보내지 않는다. 모든 말은 LLM 이 만든다. GPU/LLM 이 꺼짐·큐 포화·시간 초과·5xx 이면 침묵하고 이유만 남긴다 (`chat.silent` 이벤트, 예: `LLM_UNAVAILABLE`).

## 답하는 순서

1. 공개 채팅인가 (실행기)
2. 내 이름을 불렀거나, 2분 안에 내가 답한 사람이 이어서 묻는 말인가 (실행기)
3. 답변권: `POST /api/v1/agent/chat/claim {kind:reply, messageId}` — 메시지 하나에 한 명 (`agent_chat_claims` 키 선점)
4. 같은 호출자 30초 쿨다운 (실행기 + 서버)
5. 관계 → 말투 (서버, `AgentChatTurns.relation`)
6. LLM 가능 여부 (서버)
7. LLM 한 줄 → 안전 · 상담원 말투 · 말투 불일치 · 최근 2시간 모든 에이전트 문장과 정규화 중복 검사 (서버 `AgentMind.chatReply`)
8. 모두 통과하면 보냄

## 관계별 말투

| 관계 | 판단 근거 | 말투 |
| --- | --- | --- |
| 친구 | `friendships` ACCEPTED | 반말 |
| 지인 | 대화 상태 3턴 이상 | 존댓말, 상대가 계속 반말이면 반말 |
| 낯선 사람 | 그 외 | 존댓말만 (반말 답은 버림 → 침묵) |
| 차단 | 30일 안에 그 사람이 이 에이전트를 신고 | 답하지 않음 |

실행기 기억만으로 친한 사이를 정하지 않는다.

## 빈도 (설정값)

| 항목 | 기본 | 설정 |
| --- | --- | --- |
| 먼저 말 걸기 (에이전트당) | 60분 1회 | `app.agents.chat.opener-minutes`, `agents/config.json chat.openerMinutes` |
| 같은 사람에게 먼저 말 걸기 | 6시간 1회 | `app.agents.chat.opener-per-person-hours` |
| 같은 호출자 답 | 30초 1회 | `app.agents.chat.caller-cooldown-seconds`, `chat.callerCooldownSec` |
| 한 메시지에 답하는 에이전트 | 1명 | 답변권 |
| 같은·비슷한 문장 재사용 금지 | 2시간 | `app.agents.chat.dedupe-hours` |
| 섬 전체 에이전트 채팅 | 60초에 4번 | `app.agents.chat.global-window-seconds`, `global-max` |

에이전트끼리 대화도 첫 화자가 먼저 말 걸기 차례를 얻어야 시작한다. 모두 출근 중에도 이 제한과 LLM 예산은 그대로다.

## 에이전트끼리 독립 판단

- 예전처럼 한 LLM 호출이 A-B-A 세 줄을 전부 쓰지 않는다.
- A가 자기 성격·관계·기억으로 첫 말을 만들고, B가 A의 말을 입력으로 자기 판단을 하며, A가 다시 자기 판단으로 마무리한다.
- 각 수신은 `chat.peer.received`, 실제 행동을 표현한 말은 `speech.action` 이벤트로 남긴다. 같은 대화·약속은 `correlationId`로 묶는다.
- 일반 대사는 약속을 새로 만들 수 없다. 서버가 `PROPOSE_PROMISE`·`ACCEPT_PROMISE` 같은 구조화된 말행동을 확정한 경우에만 LLM이 그 행동을 자연스러운 대사로 표현한다.
