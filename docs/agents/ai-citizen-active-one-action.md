# AI 시민 4단계: ACTIVE 한 번 실행 (신일 · 격리 로컬 · 낚시)

> 상태: 구현 · 격리 실행 검증 (2026-11-11). 판정 **PASS**. 5단계(집 구매)는 시작하지 않음.
>
> 기준: `origin/master` `983d1349b` (3B · 프롬프트 v6 !2040 포함) · 브랜치 `codex/ai-citizen-active-one-action`
>
> 앞 단계: [Shadow Mode](ai-citizen-shadow-mode.md) · [3B 관찰](ai-citizen-shadow-observation-3b.md) · [home-planner 계약](ai-citizen-home-planner-contract.md)

로컬 Qwen(qwen3:8b · 프롬프트 v6)이 고른 돈벌이 행동 하나를 하네스 · 서버 검증을 거쳐 격리된 게임 서버에서 실제로 한 번 실행한다.
표시 이름은 **신일** (카드 파일 `kangsinil.card.json` · 내부 키 `kang-shin-il` · 계정 UUID 연결 방식은 그대로, 새 목표 종류 · 중복 계정 없음).

## 1. 허용 활동: 낚시 (fishing)

| 후보 | 판단 |
|---|---|
| **낚시** | 기존 `skills/fishing.mjs`: 낚시 자리 lease 예약 → 기존 이동 → `POST /api/v1/fishing/casts` → `POST /casts/{id}/claim`, 두 요청 모두 기존 멱등 키. 구매 · 대출 · 자산 변화 없음. 서버가 위치 · 물 · 입질 · 낚시 감시(FISH_GUARD)를 다시 검사 |
| 농사 | 텃밭(자산) 구매가 필요 → 이번 단계 금지 |
| 미니게임 | 게임장 이동 · 점수 제출 경로가 길고 보상 상한 정책이 얽힘 |

보상 방식: 낚시 claim 은 **물고기**(`sea_fish_catches` 상태 OWNED)를 준다. 판매(`sell-all`)는 실행하지 않았으므로 판매 수익은 없다.
격리 실행에서 claim 마다 **첫 포획 도감 보상** `FISH_COLLECTION_REWARD` 가 원장에 들어왔다 (8건 +392) — 결과에는 "판매 아님 · 서버 원장 변화" 로 따로 적는다.
사전 조건: 낚시 자리가 있어야 하고(기존 예약 · 이동), 실내가 아니어야 한다 (스킬 `canStart`).

## 2. 켜기 · 막기 · 끄기

실행기 (모두 맞아야 ACTIVE, 아니면 OFF):

| 환경변수 | 값 |
|---|---|
| `AI_CITIZEN_MODE` | `ACTIVE` (기본 OFF) |
| `AI_CITIZEN_PLAYER_ID` | 신일 계정 UUID (닉네임으로는 열지 않음) |
| `AI_CITIZEN_ACTIVE_ENV` | `isolated-local` (없거나 다르면 `ACTIVE_ENV_UNCONFIRMED`) |
| `AGENT_BASE` | 이 PC (127.0.0.1 · localhost · ::1). 그 밖은 `ACTIVE_ENV_NOT_LOCAL` |
| `AI_CITIZEN_ACTIVE_ACTIVITY` | `fishing` (코드 상한 `ACTIVE_ACTIVITIES` 밖이면 OFF) |

서버 (`AgentAiCitizenActive`, `POST /api/v1/agent/decide` 에서 `shadow.executedPolicy=AI` 판단을 받을 때):

| 설정 | 기본 | 뜻 |
|---|---|---|
| `app.agents.ai-citizen.active.enabled` | `false` | 꺼져 있거나 **prod 프로필이면** 400 `SHADOW_EXECUTION_FORBIDDEN` (3단계와 같은 거절) |
| `app.agents.ai-citizen.active.player-id` | 없음 | 다른 계정 403 `ACTIVE_NOT_TARGET` |
| `app.agents.ai-citizen.active.activities` | `fishing` | 코드 상한(낚시)과의 교집합. 도구는 WORK 만 → 그 밖 400 `ACTIVE_ACTION_NOT_ALLOWED` |
| `app.agents.ai-citizen.active.max-runs` | `1` | 상한 1. 이미 AI 정책 판단이 있으면 409 `ACTIVE_LIMIT_REACHED` (기록하지 않음) |

검증을 통과하지 않은 추천(`ai.valid=false`)이나 `aiExecuted=true` 는 AI 정책으로 남길 수 없다. 마이그레이션 없음 (기록은 `agent_decisions.evidence.shadow`).

끄기: 실행기는 한 번 실행하면 스스로 꺼진다 (`ACTIVE_RUN_USED`). 서버 거절(409 · 403 · 400)을 받아도 꺼진다. 운영자가 끄려면 실행기에서 `AI_CITIZEN_MODE` 를 빼거나 서버 `active.enabled=false` 로 재시작 — 새 AI 실행은 막히고, 이미 시작한 낚시는 기존 종료 계약대로 끝난다 (강제 종료하지 않음).

## 3. 실행 순서 (`agents/ai-citizen/active.mjs` · `life.mjs`)

1. 최신 world-state-v2 스냅샷 · 매물 (계정 UUID 다시 확인)
2. 후보: 허용 활동(낚시)만, 방금 읽은 version 은 확인한 것으로 (CHECK 반복 금지), 이동 후보 없음
3. Qwen 이 다음 행동 하나 (v6 · JSON Schema · think false · temp 0 · seed 42)
4. home-plan-v1 · 이유 검증 (`validatePlan` · `reasonProblem`)
5. ACTIVE 판정 `activeGateOf`: 검증 통과한 WORK fishing 만. 아니면 RULE 판단 기록(폴백 코드) → 규칙 행동, 횟수 그대로
6. AI 판단 기록 → 서버 허가 · 횟수 확인 (여기서 횟수를 씀)
7. precheck (`ledgerVersion` · lease `fencingToken`) — READY 가 아니면 실행하지 않고 판단 결과 `skipped` · 실험 종료
8~10. Life 에 AI 할 일(`source=ai` · `decisionId` · `correlationId` · 끊지 않음 `interruptible=false`)을 넘김 → 기존 ActionTracker · 멱등 키 · 낚시 API · 서버 응답으로 성공 · 실패
11~13. `settle`: 새 스냅샷으로 전후 비교 → 판단 결과(`decisions/{id}/result`) 글 → 권한 해제

결과가 불명확하거나 타임아웃이면 행동을 다시 실행하지 않는다 (할 일 `maxAttempts 1`, 횟수 0). 같은 요청 재전송은 기존 `idempotentApi` 가 같은 키를 다시 써서 서버가 그 결과를 돌려준다.

## 4. 격리 실행

| 항목 | 값 |
|---|---|
| DB | Docker `postgres:16` 일회용 (127.0.0.1:55433, tmpfs). 끝나고 삭제 |
| 서버 | 이 브랜치 jar · 127.0.0.1:18080 · `NPC_ENABLED=false` · `NPC_WARMUP=false` · NPC 모델 주소는 닫힌 로컬 포트 (서버 쪽 kanana 호출 없음) · ACTIVE 설정은 이 프로세스 환경변수로만 |
| 실행기 | `agents/` 복사본 + 계측(`--import`, 저장소 밖). 신일 + 다른 시민 돼산 |
| 모델 | 로컬 Ollama qwen3:8b. 다른 프로세스가 올려 둔 kanana · bge-m3 는 그대로 둠 |

준비 (실행기를 멈춘 상태에서 격리 DB 만): 신일 · 돼산 가입, 신일 카드 등록, 보유금 1,500, 목표 `GARDEN-HOME` 2,000 · 대안 `BUKCHON-HOME` 2,200 판매 중, 운전면허 · 첫 게임 완료 표시.
OFF 로 한 번 돌려 시작 퀘스트 보상(+30)을 먼저 받게 함 → 반복 배달 퀘스트 길에서 막혀 규칙 선택이 20분 넘게 안 와서, **격리 DB 에서만** 그 퀘스트를 `ABANDONED`, 퀘스트 정의를 `DISABLED_FOR_4` 로 둠 → 매 실행 전 보유금 1,500 으로 다시 맞춤.

### 4.1 OFF (준비 실행)

모델 호출 0 · AI 판단 0 · precheck 0.

### 4.2 실패 경로: 모델 응답 없음 (로컬 중계 hang, 제한 5초)

보유금 1,500 · shortfall 500 → `MODEL_TIMEOUT` (재시도 1회, 10초) → 판단 17 RULE · 폴백 `MODEL_TIMEOUT` → 규칙 낚시(source rule) 실행. precheck 0 · AI 실행 0 · 횟수 그대로.

### 4.3 성공 경로 (실제 qwen3:8b)

| 시각 (UTC) | 증거 |
|---|---|
| 05:24:17 | 규칙 선택 `farming` · Qwen `WORK fishing` "목표 집까지 부족한 돈 500을 번다" (보유금 1,500 · shortfall 500 · version 14 · ledger 3) |
| 05:24:17 | `POST /agent/decide` → 200 판단 18 (`pick work` · `by ai` · `executedPolicy AI`) |
| 05:24:17 | `POST /agent/actions/precheck` `{fishing, ledgerVersion 3, cost 0, fencingToken 4}` → READY |
| 05:24:17 | 행동 기록 SELECTED · STARTED (`source ai` · `decisionId 18` · correlation `a217ccb5…`) |
| 05:24:43 ~ 05:27:16 | 낚시 API: 던지기 9 · claim 8 (모두 Idempotency-Key, 같은 키 재사용 0). 1번은 입질 놓침 |
| 05:27:22 | 행동 기록 DONE (시도 1 · 재전송 0) · 새 스냅샷 · 판단 18 결과 · `ACTIVE_RUN_USED` |
| 이후 | 다음 판단 2번은 규칙(건설 · 낚시) — 두 번째 AI 실행 없음 |

전후 스냅샷: version 14→17 · ledger 3→5 · 보유 물고기 0→8 (실행기가 센 8마리와 같음) · 보유금 1,500→1,892 (판매 아님, 도감 보상 8건 +392) · 사는 집 0→0 · 대출 0→0 · 자산 0→0.
서버 원장: `sea_fish_catches` OWNED 8 (서로 다른 id 8), `agent_action_runs` source ai 1행, `agent_decisions` AI 정책 1행 (결과 글 붙음).
판단 결과 글은 실행 당시 문구("판매 전, 돈벌이 아님")로 남았다 — 도감 보상을 보고 문구를 "판매 아님 · 서버 원장 변화 +N, 도감 보상 등" 으로 고쳤다 (테스트 반영).

한도: 실행 뒤 같은 신일 계정으로 AI 판단을 다시 보내면 **409 `ACTIVE_LIMIT_REACHED`**, 돼산으로 보내면 **403 `ACTIVE_NOT_TARGET`**. 돼산: AI · Shadow 판단 0 · AI 행동 0.

## 5. 텃밭은 집이 아니다

원장 사실 `assets.residentialHomes` (HOME · APARTMENT · OFFICETEL) 를 만들고, 스냅샷 `economy.residentialHomes` 와 목표 `homesAtLeast`(long.home) 가 이것을 쓴다 (예전 사실에 칸이 없으면 `homes`). `homes` 는 그대로.

## 6. 남은 것

- ACTIVE 판단 동안 규칙 행동이 모델 응답을 기다린다 (성공 10초 · 응답 없음 10초). 한 번뿐이라 받아들였지만, 반복 실행 단계에서는 시간 상한을 다시 정해야 함.
- 서버 횟수 확인은 한 서버 안의 `synchronized` 다 (여러 서버 동시 요청은 DB 잠금이 필요).
- 판단 결과 글은 300자 문장이다. 다음 판단에서 쓰려면 구조화(물고기 수 · 원장 변화)가 더 필요 — 이번에는 정규화된 사실을 `settle` 의 `runs` · 판단 결과 · 행동 기록으로 연결만 했다.
- 프롬프트 v6 본문의 이름은 평가된 그대로 "강신일" (표시 이름은 신일). 바꾸면 v7 로 다시 평가해야 함.
- 규칙 쪽 `sell` 판단 기록(shadow 칸 없음)이 400 `INVALID_REQUEST` 를 받는 로그가 있다. 원인은 확인하지 않았다 (이번 변경은 shadow 칸이 있는 판단만 바꿈).
- 5단계 전에: 집 구매 도구의 precheck(가격 · 상태 · 소유권 증명), 실제 주거용 소유권 증명(`residentialHomes` 를 E2E 에서 확인), 실험 계약 v1 의 `homeCompletion.implementationGate` 해제 여부 결정.
