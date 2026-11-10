# 에이전트 핵심 두뇌 공통 계약 (터미널 1 소유)

터미널 2(관리자 화면 · 생성기 · 대화)와 터미널 3(콘텐츠 어댑터 · 월드 배치)이 추측 없이 쓰는 DTO · 상태 · 이벤트 계약이다.
필드를 바꾸면 이 문서와 버전 문자열을 같이 바꾼다. 지표 정의는 [metrics-contract.md](metrics-contract.md).

| 계약 | 버전 문자열 | 소유 코드 |
|---|---|---|
| 세계 상태 스냅샷 | `world-state-v2` | `AgentWorldSnapshot.java` |
| 실패 분류 · 복구 | `failure-v1` | `AgentFailures.java` = `agents/core/failures.mjs` (`agents/test/core.test.mjs` 가 두 표가 같은지 검사) |
| 평가 계산식 | `eval-v2` | `AgentEvaluation.FORMULA_VERSION` |

기존 설계(재사용): 세계 상태 · 이벤트 `docs/designs/agent-world-state.md`, 평가기 `agent-evaluation.md`, 스케줄러 `agent-scheduler.md`,
목표 `agent-goals.md`, 기억 `agent-memory.md`, AI 관문 `agent-scale.md`. 이 문서는 그 위에 더한 계약만 적는다.

## 1. 사실의 권한

| 출처 | `trust` | 예 | 규칙 |
|---|---|---|---|
| 서버 원장 | `fact` | 돈 · 소유권 · 아이템 · 퀘스트 완료 · 게임 결과 · 목표 완료 | 유일한 사실. 목표 완료 · 성공 증거(serverProof)의 근거 |
| 실행기 관측 | `observation` | 위치 · 상태 · 진행 중 행동 · 줄 | `observedAt` + `expiresAt`(3분). 지나면 `stale: true` |
| AI 해석 | `interpretation` | 요약 · 말 | 세계 상태에 넣지 않는다. 사실로 확정하지 않는다 |

- 오래된 실행기 기록이 최신을 덮지 않게: 체크포인트는 `version` 단조 증가(기존), 실행기 인계는 lease `token`(fencing).
- 한 판단 사이클은 같은 스냅샷 `version` 을 쓰고, 위험한 실행(돈 · 소유권 · 보상) 직전에 `precheck` 로 서버가 다시 본다.
- LLM 추론 원문 · 프롬프트 · 대화 원문은 어디에도 저장하지 않는다 (`reasoning` · `thought` · `prompt` · `raw` … 키는 400 `REASONING_NOT_STORED`).

## 2. 세계 상태 스냅샷 `GET /api/v1/agent/world-snapshot` (`world-state-v2`)

관리자: `GET /api/v1/admin/agents/{playerId}/world-snapshot` (같은 모양, 이벤트를 만들지 않음).

```text
schema          "world-state-v2"
version         long   원장 요약 또는 실행기 상태가 바뀔 때마다 +1 (agent_runtime_state.world_version)
observedAt      ISO
sourceVersions  { ledger: long (원장 요약이 바뀔 때마다 +1), runner: long (체크포인트 version) }
identity        { trust: fact, playerId, nickname, locale }
presence        { trust: observation, online, onDuty, placeId, x, z, movement, vehicle, observedAt, expiresAt, stale }
economy         { trust: fact, coins, debt{loans,owed,nextDueAt}, homes, vehicles, ownedHomeIds[], ownedVehicleIds[] }
appearance      { trust: fact, equippedSlots, ownedOutfits, furniture }
social          { trust: fact, friends{count,names}, activePlans, pendingInvites }
content         { trust: fact, fishing, quests, story, minigames, cooldowns(실행기가 잠시 쉬게 한 활동 — 관측) }
goals           { trust: fact, longTerm[], activeGoal, currentStep, blockers[] }
runtime         { trust: observation, currentAction{actionKey,activity,status,attempts,since,source}, retryCount, queued[], lease, aiAvailability }
recentEvents    최근 20개 (기존 형식)
```

칸 하나를 읽다 실패하면 그 칸만 `null` 이고 나머지는 나온다. 기존 `GET /api/v1/agent/world-state` 는 그대로이며 `version` · `ledgerVersion` 이 추가됐다.

## 3. 실행 직전 재검사 `POST /api/v1/agent/actions/precheck`

```json
{ "activity": "shopping", "ledgerVersion": 12, "cost": 3000, "dedupeKey": "buy_style:hat01", "fencingToken": 3 }
→ { "verdict": "READY|BLOCKED|INVALID", "code": null|"…", "ledgerVersion": 13, "version": 40, "coins": 5100, "checkedAt": "…" }
```

서버가 원장을 지금 다시 읽는다 (바뀐 것은 사실 이벤트로 남기고 버전을 올린다). 판정 순서:

| 순서 | 조건 | verdict / code |
|---|---|---|
| 1 | `fencingToken` 이 현재 lease token 보다 작음 | `INVALID` / `STALE_LEASE` |
| 2 | 같은 `dedupeKey` 로 이미 `DONE` 인 행동이 있음 (이미 산 집 · 차 · 옷) | `INVALID` / `ALREADY_DONE` |
| 3 | `ledgerVersion` 이 현재보다 작음 (판단 뒤 원장이 바뀜) | `BLOCKED` / `STALE_WORLD_STATE` → 스냅샷 다시 읽고 재계획 |
| 4 | `cost` > 지갑 | `BLOCKED` / `INSUFFICIENT_FUNDS` → 수입 확보 단계 |
| - | 그 밖 | `READY` |

precheck 는 조언이다. 실제 구매 · 보상 · 베팅의 최종 검사와 한 번만 처리는 각 콘텐츠 서버(원장)와 `Idempotency-Key` 가 맡는다.

## 4. 행동 상태 기계 `POST /api/v1/agent/actions`

```text
plan(context)                 → 판단 기록 (5절) — decisionId
precheck(plan, fresh state)   → READY | BLOCKED | INVALID (3절)
start(plan, idempotencyKey)   → actionKey(UUID, 멱등 키) 로 SELECTED → STARTED
tick                          → RUNNING (진행할 때마다, 같은 키)
끝                            → DONE(SUCCEEDED) | FAILED | CANCELLED
recover(failure)              → RETRY | REPLAN | FALLBACK | ABANDON (6절)
evidence                      → serverProof + worldProof
```

요청 (기존 필드 + 새 필드, 새 필드는 모두 선택 — 옛 실행기 호환):

| 필드 | 뜻 |
|---|---|
| `actionKey` | UUID 멱등 키. 같은 키는 한 행. 재전송은 기존 실행을 돌려주고(`changed:false`, `replays+1`) 다시 처리하지 않는다 |
| `activity` `source` `status` `attempts` `failureCode` `dedupeKey` `detail` `coins` | 기존 |
| `correlationId` | 같은 행동에서 나온 이벤트 · 요청 묶음. 없으면 `actionKey` |
| `decisionId` | 이 행동을 고른 판단 기록. 다른 에이전트의 판단이면 400 `INVALID_DECISION`. 붙이면 판단의 `action_key` 도 채운다 |
| `worldStateVersion` | 판단에 쓴 스냅샷 `version` |
| `serverProof` | 콘텐츠 서버가 돌려준 결과 참조 (주문 id · 판 id · 보상 id). 평평한 객체, JSON 1000자 이하 |
| `worldProof` | 실행기가 본 월드 결과 (도착 장소 · 손에 든 물고기 · 착용) |
| `recoveredFrom` | 실패 · 취소된 이전 실행의 `actionKey` (이 에이전트 것만 연결) |
| `fencingToken` | lease token. 현재보다 작으면 409 `STALE_LEASE` |

상태 규칙:

- 상태는 앞으로만 간다: `SELECTED → STARTED → RUNNING → DONE | FAILED | CANCELLED`. 끝난 행동은 바뀌지 않는다.
- `SELECTED` 만으로는 성공이 아니다. 평가 · 관측은 끝 상태만 센다.
- **`SUCCEEDED` = `DONE` + `serverProof` + `worldProof`.** `status:"SUCCEEDED"` 로 보내려면 둘 다 있어야 한다(없으면 400 `EVIDENCE_REQUIRED`), 저장은 `DONE`.
  `DONE` 은 증거 없이도 받지만 `evidence_level` 이 `none|server|world` 로 남고 관측 API 에서 `DONE_UNVERIFIED` 로 보인다.
- 취소와 실패는 다르다: 관리자 중지 · 출퇴근 · 서버 종료 · 끼어들기 · 재시작 · 재계획 · lease 이전은 `CANCELLED` + 이유 코드
  (`ADMIN_STOP` `DUTY_SHIFT` `SHUTDOWN` `PREEMPTED` `RESTARTED` `REPLANNED` `STOPPED` `LEASE_LOST` `CANCELLED`) — 실패율에 섞지 않는다.

응답 (실패일 때 추가):

```json
{ "id": 1, "status": "FAILED", "changed": true,
  "failureClass": "TRANSIENT_NETWORK", "failureVersion": "failure-v1", "recovery": "RETRY", "streak": 1, "attention": false }
```

## 5. 판단 기록 `POST /api/v1/agent/decide` (기존 경로, 필드 추가)

요청 추가 필드 (모두 선택):

| 필드 | 뜻 |
|---|---|
| `worldStateVersion` | 판단에 쓴 스냅샷 version |
| `goalKey` | 지금 목표 (`agent_goals.goal_key`) |
| `scores[]` | `{ action, score, allowed, rejectionCode }` 최대 12. `allowed:false` 후보는 AI 가 골라도 받지 않는다. 규칙의 선택이 거절된 후보면 400 |
| `reasonCode` | 규칙 이유 코드 (대문자_밑줄). AI 가 고르면 `AI_SELECTED`, 관리자 지시면 `ADMIN_DIRECTED`, 없으면 `RULE_SELECTED` |
| `constraintsChecked[]` | 확인한 조건 코드 최대 12 |
| `expectedCost` `expectedDurationSec` | 예상 비용(냥) · 시간(초) |
| `policy` | `"admin"` 이면 AI 를 부르지 않고 `policySource:"admin"` |

응답 추가: `policySource(rule|ai|admin)` · `reasonCode` · `reasonSummary` · `aiMode`.
`reasonSummary` 는 한 줄 120자, 메일 · 전화 · URL 모양은 `[가림]`. 프롬프트 · 대화 원문 · 숨은 추론은 저장하지 않는다.
판단 난이도 `difficulty` = 요청 `importance`(low/normal/high) → `LOW/NORMAL/HIGH`. LOW 는 규칙으로 처리(기존).

## 6. 실패 분류와 복구 (`failure-v1`)

| 종류 | 대표 코드 | 복구 |
|---|---|---|
| `TRANSIENT_NETWORK` | NETWORK · TIMEOUT · SERVER_ERROR · EXCEPTION · INCOMPLETE | 지수 백오프 RETRY, 같은 멱등 키 |
| `RATE_LIMITED` | RATE_LIMITED | RETRY (백오프) |
| `STALE_WORLD_STATE` | CONFLICT · STALE_* | REPLAN (최신 상태 재조회) |
| `INSUFFICIENT_FUNDS` | INSUFFICIENT_COIN · *INSUFFICIENT* | REPLAN → 수입 확보 (실행기: 낚시를 `recovery` 로 넣음, 목표: `nextStep:"EARN_INCOME"`) |
| `CONTENT_LOCKED` | CONTENT_LOCKED · LICENSE_REQUIRED · *LOCKED* | REPLAN → 해금 조건 (`nextStep:"UNLOCK_REQUIREMENT"`) 또는 다른 콘텐츠 |
| `PATH_NOT_FOUND` | TRAVEL_FAILED · INVALID_TARGET | FALLBACK (대체 출입구 · 다른 장소) |
| `VENUE_FULL` | *_FULL · NO_SEAT | FALLBACK (주변 장소 · 대기, 같은 좌표 강제 배치 금지) |
| `AI_UNAVAILABLE` | AI_* · RELAY_OFFLINE | FALLBACK (규칙 정책) |
| `PERMANENT_INVALID` | ALREADY_OWNED · ALREADY_DONE · PRECONDITION_FAILED · NOT_AVAILABLE · INVALID_* | ABANDON (즉시 포기) |
| `UNCLASSIFIED` | 그 밖 | REPLAN. 관측 목록 `problems.unclassified` 로 보인다 |

- `streak` = 같은 활동이 같은 실패 종류로 연달아 실패한 횟수(이번 포함, 취소는 건너뜀, 성공이면 끊김).
- `streak ≥ 3` 이면 단순 재시도 대신 REPLAN. `streak ≥ 5` 면 `attention:true` — 일반 생활은 계속하고 관리자 주의 목록에 올린다.
- 복구 뒤 새 실행은 `recoveredFrom` 으로 실패한 실행과 잇는다. 실패한 행은 그대로 `FAILED` 다.

## 7. lease 와 fencing

```text
POST /api/v1/agent/lease          { holder, ttlSeconds? (30~600, 기본 180) } → { holder, token, expiresAt, takenOver }
POST /api/v1/agent/lease/release  { holder, token } → { released }
```

- 같은 `holder` 는 갱신(token 그대로). 다른 `holder` 는 만료 뒤에만 인계(`token+1`, `takenOver:true`), 그 전엔 409 `LEASE_HELD`.
- 행동 보고 · 체크포인트 저장 · precheck 에 `fencingToken` 을 실으면, 현재 token 보다 작을 때 409 `STALE_LEASE` / `INVALID`.
- 실행기(`agents/core/lease.mjs`): 섬에 들어가기 전 얻고 하트비트(1분)마다 갱신. 잃으면 섬에서 나가 생활 루프를 멈춘다.
  새 실행기는 섬에 들어갈 때 마지막 체크포인트(`runtime-state`)로 복원한다. 옛 서버(404)면 lease 없이 계속한다.
- 주 행동은 에이전트마다 하나(`ResourceLocks` body). 채팅은 별도 루프라 주 행동을 취소하지 않는다(기존).

## 8. 중복 실행 · 결제 · 보상 방지

| 층 | 방법 |
|---|---|
| 행동 기록 | `actionKey` 한 행, 재전송은 기존 실행 반환 |
| 서버 사실 이벤트 | 이름 기반 `eventId` (기존) |
| 돈 · 보상 요청 | `Idempotency-Key` (서버 기존). 실행기 `agents/core/idempotency.mjs`: 결과를 모르고 끝난 요청(응답 없음 · 타임아웃 · 429 · 5xx)은 같은 method · path · body 로 다시 보낼 때 **같은 키**를 쓴다. 확실한 응답을 받으면 잊는다. 30분 · 200개 상한, 체크포인트로 재시작 뒤에도 이어진다 |
| 같은 물건 재구매 | `dedupeKey` + precheck `ALREADY_DONE` |
| 관리자 지시 · 줄 | `dedupeControl`, `Agenda` 멱등 키 (기존) |

## 9. AI 장애 · 비용 통제

- 장애 차단(`AgentAiGate`): 실제 호출이 연달아 5번 실패하면 `RULE` 모드 — AI 를 부르지 않고 규칙으로. 60초 뒤 시험 호출 하나(`PROBE`),
  성공하면 재시작 없이 `AI` 로 복귀, 실패하면 쉬는 시간 두 배(최대 5분). 릴레이가 꺼져 있으면(`relayOnline:false`) 항상 `RULE`.
- 채팅은 AI 가 없으면 꾸며 답하지 않고 침묵한다(기존 `chatReply` → `reply:null`). 생활 · 이동 · 출퇴근 · 진행 중 거래는 규칙으로 계속한다.
- 상한: 에이전트별 분당 `app.agents.ai.per-agent-per-minute`(기본 6) · 전체 분당 `app.agents.ai.global-per-minute`(기본 120) ·
  동시 실행 `max-concurrent`(2) · 줄 `max-queue`(8). 대기열은 `HIGH → NORMAL → LOW` 우선순위이고, 넘으면 건너뛰어 `agent_ai_calls.failure='budget'` 또는 `shed`를 남긴다.
- `HIGH`·`NORMAL`의 빈 응답·예외는 `max-attempts`(기본 2)까지 자동 재시도한다. 복구되지 않으면 생활 판단은 규칙 행동으로 전환하고 채팅은 기존 안전 정책대로 침묵한다. `LOW`는 즉시 규칙/침묵으로 전환한다.
- 같은 질문 캐시(5분)는 원장 요약이 바뀌면 그 에이전트 것만 지운다.
- `GET /api/v1/agent/ai-status` · `GET /api/v1/admin/agents/ai-status` → `{ mode, reason, since, consecutiveFailures, retryAt, active, waiting, waitingByPriority, maxConcurrent, retries, recoveredByRetry, fallbacks, perAgentPerMinute, globalPerMinute, relayOnline }`.

## 10. 목표 변경 이력

- 완료는 원장으로만(기존). 실패 보고 `POST /api/v1/agent/goals/{id}/failures` 응답에 `failureClass` · `nextStep`(`EARN_INCOME` | `UNLOCK_REQUIREMENT` | null) 추가.
- 상태 변경(ACTIVE↔BLOCKED, 정의 변경)은 서버 사실 이벤트 `goal.changed` `{ goal, from, to, reason }` 로 남는다 (이전 목표 · 이유 보존).
  완료 · 포기는 기존 `goal.done` · `goal.abandoned`.

## 11. 관측 API (관리자, 터미널 2 소비)

| 경로 | 내용 |
|---|---|
| `GET /api/v1/admin/agents/observability?page=0&size=20&q=&filter=all&sort=nickname` | 목록. `filter`: all · attention · failing · running · idle · offline, `sort`: nickname · problems · updated (같은 값이면 playerId). `size` 1~100 |
| `GET /api/v1/admin/agents/{id}/observability` | 상세: `currentAction` · `why`(판단) · `next`(줄 → 계획 → 목표) · `currentGoal` · `recentFailures` · `lease` · `aiMode` · `story`("현재 → 이유 → 다음") |
| `GET /api/v1/admin/agents/{id}/actions?page&size&status` | 행동 기록. `lifecycle{selectedAt,startedAt,finishedAt,startLagSec,durationSec}` · `evidence{level,serverProof,worldProof}` · `failureClass` · `recovery` · `recoveredFrom` · `outcome` |
| `GET /api/v1/admin/agents/{id}/decisions?page&size` | 판단 기록 (구조화 근거, 원문 없음) · `resultingActionKey` |
| `GET /api/v1/admin/agents/attention` | 같은 원인 5번 이상 연속 실패 |
| `GET /api/v1/admin/agents/ai-status` | 9절 |
| `GET /api/v1/admin/agents/evaluation?hours=24` | 평가 (기존) + `formulaVersion` · `failureVersion` · 새 지표 (metrics-contract.md) |
| `GET /api/v1/admin/agents/{id}/goals` · `/memories` · `/world-state` | 기존 |

목록 항목:

```text
{ playerId, nickname, online, lastSeenAt,
  currentAction { actionKey, activity, status, outcome(SUCCEEDED|DONE_UNVERIFIED|…), since, updatedAt } | null,
  currentGoal   { key, title, status, progress, lastProgressAt } | null,
  problems      { failed(24h), unclassified, repeated[{activity,failureClass,times,attention}], attention, count },
  lease         { holder, token, expiresAt, active } | null }
```

목록은 에이전트 수와 무관하게 쿼리 5개로 만든다 (50명 운영 기준). 대량 JSON 을 한 번에 돌려주지 않는다.

## 12. 실행기 공통 모듈 (`agents/core/`)

| 파일 | 내용 |
|---|---|
| `failures.mjs` | `classify` · `recover` · `FailureStreaks` (서버와 같은 표) |
| `lease.mjs` | `LeaseClient` acquire · renew · release · fencingToken |
| `idempotency.mjs` | `IdempotencyKeys` · `idempotentApi` (결과 모르는 요청 키 재사용) |

`ActionTracker.begin(activity, { decisionId, worldStateVersion, correlationId, recoveredFrom })`,
`settle(action, { ok, serverProof, worldProof, … })` — 콘텐츠 어댑터(터미널 3)는 결과 객체에 `serverProof` · `worldProof` 를 채우면 확인된 성공이 된다.
`Agenda.complete(task, ok, failure, { actionKey })` → `done | retry | fallback | replan | gave_up`.

## 13. 마이그레이션 · 롤백

`V20261107113331__agent_core_observability.sql`: `agent_action_runs` · `agent_decisions` · `agent_runtime_state` 에 열 추가(NULL 허용 · 기본값),
`agent_leases` 표 추가. 기존 열 · 제약은 바꾸지 않는다. 롤백은 이전 애플리케이션으로 되돌리면 된다 (새 열은 무시된다).
