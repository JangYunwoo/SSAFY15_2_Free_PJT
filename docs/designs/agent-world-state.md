# 에이전트 통합 세계 상태와 이벤트 규격 (로드맵 2단계)

모듈마다 제각각 들고 있던 상태를 하나로 모은다. 서버가 보장하는 사실과 실행기가 본 것, AI 가 만든 해석을 구분한다.

## 세계 상태 `GET /api/v1/agent/world-state`

| 칸 | 출처 | 내용 |
|---|---|---|
| `facts.money` | 원장 `players` | 지갑 |
| `facts.debt` | `loans` | 활성 대출 수 · 남은 원리금 · 다음 만기 |
| `facts.assets` | `owned_assets` · `player_vehicle_models` · `customization_stock` · `player_customization` | 집 · 차 · 옷 수량 · 장착 칸 · 가구 |
| `facts.fish` | `sea_fish_catches` | 들고 있는 물고기 |
| `facts.friends` | `friendships` | 친구 수 · 최근 이름 20명 |
| `facts.quests` | `quest_runs` | 진행 · 보상 대기 · 완료 |
| `facts.story` | `main_story_progress` · `main_story_campaign` | 장 · 단계 · 막 |
| `facts.minigames` | `minigame_runs` | 게임별 판 수 · 최고 점수 · 마지막 시각 (숙련도 근거) |
| `runner` | `agent_runtime_state.state` | 실행기가 마지막으로 확정한 상태: 진행 중 행동 · 계획 · 최근 활동 · 쉬는 활동 |
| `recentEvents` | `agent_events` | 최근 20개 |

원장 섹션은 하나씩 따로 읽는다. 하나가 실패하면 그 섹션만 `{ "error": "unavailable" }` 이고 나머지는 보인다.
관리자는 `GET /api/v1/admin/agents/{playerId}/world-state` 로 같은 모양을 본다 (이벤트를 만들지 않음).

## 이벤트 공통 형식 `POST /api/v1/agent/events`

```text
eventId        UUID — 멱등 키. 같은 id 는 한 번만 저장
agentId        저장 시 로그인한 에이전트 (player_id)
type           소문자 점 표기 (fishing.caught · action.done · story.advanced …)
occurredAt     ISO-8601 (5분 넘는 미래 · 7일 넘는 과거는 거절)
source         runner | ai  (server 는 서버만)
participants   최대 10명
place          장소 id
payload        4KB 이하 객체. reasoning · thought · prompt · raw 같은 키는 거절 (LLM 추론 원문 저장 금지)
result         짧은 결과 코드
correlationId  같은 행동에서 나온 이벤트 묶음 (행동 기록 actionKey)
```

| source | trust | 뜻 |
|---|---|---|
| `server` | `fact` | 서버가 원장에서 확인한 사실. 세계 상태를 읽을 때 원장 요약이 바뀌었으면 서버가 만든다 (`asset.acquired` · `friend.added` · `quest.claimed` · `story.advanced` · `debt.changed` · 1000냥 이상 `coins.changed`) |
| `runner` | `observation` | 실행기가 직접 본 것 (낚음 · 팔기 · 도착 · 행동 끝/실패) |
| `ai` | `interpretation` | AI 가 만든 해석 · 요약. 사실로 확정하지 않는다 |

서버 사실 이벤트의 id 는 `(에이전트, 칸, 이전 값, 새 값)` 에서 만든 이름 기반 UUID 라 같은 변화를 두 번 저장하지 않는다.
처음 보는 에이전트는 기준선만 남기고 이벤트를 만들지 않는다. 이벤트는 30일 지나면 지운다.

## 재시작 복원 `GET|PUT /api/v1/agent/runtime-state`

- 실행기는 2분마다 바뀐 것이 있을 때만 `{ version, state }` 를 저장한다. `version` 은 시각(ms)이라 재시작 뒤에도 커진다.
- 서버는 더 큰 `version` 만 저장한다. 재시작 직전에 늦게 도착한 옛 상태가 새 상태를 덮지 않는다.
- 재시작하면 계획(아직 유효할 때) · 최근 활동 · 판매 기준 · 쉬는 활동을 되살리고, 하다 만 행동은 같은 행동 키로 `CANCELLED / RESTARTED` 로 닫는다.
- 6시간 넘게 지난 상태는 되살리지 않는다.
- AI 가 쓴 이유 문장은 체크포인트에 넣지 않는다.

## 실행기

- `agents/world.mjs`: `EventLog` · `WorldModel` · `Checkpoint`
- 5분마다 원장 사실을 읽어 실행기가 믿던 물고기 수 · 지갑을 고친다 (평가기의 기억 오류율이 줄어야 한다).
- 생활 사건(낚음 · 팔기 · 도착 · 같이 놀기 · 지하철)과 행동 끝/실패를 이벤트로 남긴다.

## 한계

- 위치는 되살리지 않는다. 다시 접속하면 카드 자리에서 시작한다 (가게 · 농장섬 안에서 끊겼을 때 잘못된 곳에 나타나지 않게).
- 약속 · 목표 · 계획 구조는 6단계(목표 관리자)와 14단계(사회 약속)에서 이 상태에 더한다.
