# 기억 분리와 정확한 회상 (로드맵 5단계)

모든 것을 한 저장소에 넣지 않는다. 종류와 출처를 나누고, 정확한 사실은 원장에서 다시 확인한다.

## 기억 종류 (`agent_memories.kind`)

| 종류 | 예 | 저장 | 만료 |
|---|---|---|---|
| `fact` 사실 | 돈 · 자산 · 스토리 · 기록 | `facts` 칸에 숫자 (예 `{"homes":1}`) | 없음. 회상 때 원장과 비교해 `verified` / `stale` |
| `episode` 사건 | 우승 · 패배 · 큰 구매 · 약속 | 실행기 (`memory.mjs`) · 서버 사실 이벤트(`verifiedEvents`) | 중요도 7 이상 1년, 그 밖 90일 |
| `relation` 관계 | 누구와 무엇을 했는지 | 같이 놀기 끝 → 상대마다 | 없음 |
| `conversation` 대화 | 나를 부르며 한 말 | 상대 · 짧은 원문(80자) | 중요도 3 이하 3일, 그 밖 14일 |
| `summary` 요약 | AI 가 만든 하루 · 주간 요약 | 출처는 반드시 `ai` | 30일 |
| `procedure` 절차 | 활동별 성공 · 실패 경험 | 저장하지 않고 행동 기록(1단계)에서 계산 | — |

## 출처 (`origin`)

`direct` 직접 겪음 · `claim` 상대가 말함 · `rumor` 소문 · `ai` AI 요약. AI 요약은 `summary` 종류 · `ai` 출처로만 저장되고(DB 제약), AI 가 직접 경험을 주장할 수 없다.

회상 결과의 `trust`: `verified` · `stale`(예전 사실, 지금은 다름) · `direct` · `claim` · `rumor` · `interpretation`(AI 요약).

## 회상 점수

```text
0.4 × 관련성(글자 두 개 묶음 겹침) + 0.2 × 중요도/10 + 0.2 × 최근성(exp(-시간/72)) + 0.2 × 상대와의 관계 − 반복도
```

- 상대와의 관계: 같은 상대에 대한 기억이면 0.6 + 함께 쌓인 기억 수 × 0.1 (최대 1)
- 반복도: 24시간 안에 꺼낸 기억은 0.1 + 꺼낸 횟수 × 0.05 (최대 0.3) 감점
- 후보는 같은 상대 기억 우선 최근 300개, 만료된 기억은 제외

## 안전 규칙

- 정확한 사실은 회상 응답의 `facts`(지금 원장에서 읽은 값)로만 판단한다. 저장된 사실 기억이 원장과 다르면 `stale`.
- 채팅 답장(`AgentMind.chatReply`)은 상대 · 받은 말과 관련된 기억 3줄을 출처 표시와 함께 넣고, "AI 요약 · 상대가 한 말 · 소문 · 예전 사실은 단정하지 않는다"고 지시한다.
- 전화 · 이메일 · 주민번호 · 카드 · 계좌 모양, 비밀번호 · 주소 같은 말이 있으면 저장하지 않는다 (`stored:false, reason:sensitive`).
- 사소한 대화는 3일 뒤 지운다. 저장할 때마다 만료된 기억을 지운다.
- 관리자: 기억 목록, 기억 하나 지우기, 특정 상대에 대한 기억 전부 지우기 (감사 기록).
- LLM 추론 원문 키(`reasoning` · `thought` 등)는 `facts` 에 넣을 수 없다.

## API

```text
POST   /api/v1/agent/memories                 { kind, origin, subject, counterpartName?, content, facts?, importance?, sourceEventId? }
POST   /api/v1/agent/memories/recall          { query, counterpartName?, kinds?, limit? } → { memories, facts, procedures?, verifiedEvents? }
GET    /api/v1/admin/agents/{id}/memories
DELETE /api/v1/admin/agents/{id}/memories/{memoryId}?reason=
DELETE /api/v1/admin/agents/{id}/memories?counterpartId=&reason=
```
