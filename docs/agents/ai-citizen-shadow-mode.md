# AI 시민 자율계획 프로토타입 3단계: Shadow Mode (강신일)

> 상태: 3단계 구현 · 검증 (2026-11-11)
>
> 기준: `origin/master` `fe9be2afc9fb1dbb05cb33ccf0370df292a87742` (1~2단계 · 재점검 PASS !2029 반영) · 브랜치 `codex/ai-citizen-shadow-mode`
>
> 앞 단계: [ai-citizen-home-planner-contract.md](ai-citizen-home-planner-contract.md) · 공통 계약: [core-contract.md](core-contract.md)

쉽게 말하면 **기존 규칙 = 실제 운전자, AI = 옆자리에서 추천만 하는 관찰자**다. AI 추천은 기록만 하고 게임 상태를 바꾸지 않는다.

이번에 하지 않은 것: AI 추천 실행 · ACTIVE · 실제 집 구매 · 집값 변경 관리자 기능 · 실제 서버 강신일 생성 · 운영 배포 · 운영 DB · 문현우 · 서연주 · 판단 타임라인 화면 · RunPod. **DB 마이그레이션 없음.**

## 1. 파일

| 파일 | 내용 |
|---|---|
| `agents/ai-citizen/shadow.mjs` | 모드 판정 `resolveShadowMode` · 읽기 전용 API `readOnlyApi` · 규칙→도구 `toolOfRule` · 비교 기록 `shadowRecordOf` · 판단 기록 요청 `decideBodyOf` · 기다리는 판 `compareOnce` · 실행기용 관찰자 `ShadowObserver` · `shadowObserverFor` |
| `agents/ai-citizen/local-model.mjs` | 2단계 하네스에서 **옮긴** 공통 코드: 프롬프트 v5 · Ollama 클라이언트 · 로컬 주소 검사 · 검증 루프 `askPlanner` (동작 그대로, `model-check.mjs` 는 다시 내보냄) |
| `agents/ai-citizen/shadow-demo.mjs` | fixture 사례 A~E (`--live` 면 로컬 qwen3:8b) |
| `agents/life.mjs` · `agents/runner.mjs` | 관찰자 연결 (없으면 기존 동작 그대로) · 실제 행동 기록에 correlationId 전달 |
| `backend/.../agent/AgentShadowRecord.java` · `AgentMind.java` · `AgentDecisionExplanations.java` | 기존 `POST /api/v1/agent/decide` 에 선택 칸 `shadow` (검증 · 저장), llm_status `shadow` |
| `agents/test/ai-citizen-shadow.test.mjs` · `backend/.../AgentShadowDecideApiTest.java` | 아래 6절 |

## 2. 동작

```text
Life.next()
 ├─ choice = choose()                      ← 기존 규칙 (그대로)
 ├─ choice = shadow.observe(choice, {correlationId})   ← 같은 객체를 곧바로 돌려줌 (기다리지 않음)
 │     └─ (뒤에서, 한 번에 하나)
 │         GET world-snapshot → 계정이 강신일인지 확인 (아니면 스스로 꺼짐)
 │         GET properties → buildPlannerInput (home-planner-input-v1, lastCheck 로 CHECK 반복 방지)
 │         askPlanner(qwen3:8b · JSON Schema · think:false · temp 0 · seed 42) → gate/validatePlan (home-plan-v1)
 │         POST /api/v1/agent/decide { rulePick: 규칙 도구, importance:'low', shadow: 비교 기록 }
 └─ execute(task{ kind: choice.pick, correlationId })  ← 실행기는 규칙 행동만
       └─ ActionTracker.begin(..., correlationId) → agent_action_runs.correlation_id
```

- 규칙 선택(`fishing` · `sell` · `farming` · `minigame` · `buy_home` …)은 비교용으로 home-plan 도구 이름에 옮긴다 (`toolOfRule`: 낚시 · 팔기 → `WORK fishing`, 필지 집 사기 → `BUY_PROPERTY`, 대응 도구가 없는 산책 · 쇼핑 등 → `OTHER`). 실행은 원래 id 그대로.
- AI 판단은 실행기 루프 밖에서 돈다. 모델이 느리거나 죽어도 규칙 행동은 0ms 안에 시작한다 (사례 D: 반환 0ms). 앞 판단이 아직 돌면 이번 관찰은 건너뛴다 (`stats.skipped`, 줄이 쌓이지 않음).
- 같은 Snapshot: AI 입력 · 기록의 `worldStateVersion` · `ledgerVersion` 은 관찰자가 읽은 스냅샷 하나에서 나온다. 규칙 선택은 실행기 자기 상태(같은 순간)로 이미 정해진 것이다 — 규칙 쪽은 바꾸지 않았다.
- 큰 결정 루프(`goals.mjs`)에는 연결하지 않았다. 강신일은 `homesInPerson` 이라 집은 생활 루프(`home_buy`)에서 고른다.

## 3. 모드 (OFF · SHADOW · ACTIVE)

| 환경변수 (실행기) | 기본 | 뜻 |
|---|---|---|
| `AI_CITIZEN_MODE` | `OFF` | `OFF` · `SHADOW`. `ACTIVE` 는 **OFF 로 처리** (`ACTIVE_NOT_ALLOWED` 로그). 모르는 값도 OFF |
| `AI_CITIZEN_PLAYER_ID` | 없음 | 강신일 계정 UUID (`players.id`). 없거나 UUID 가 아니면 OFF |
| `AI_CITIZEN_TARGET_HOME_ID` | 없음 | 목표 주택 parcelId (없으면 shortfall null) |
| `AI_CITIZEN_MODEL` · `AI_CITIZEN_OLLAMA_BASE` · `AI_CITIZEN_TIMEOUT_MS` | `qwen3:8b` · `http://127.0.0.1:11434` · 20000 | 원격 주소면 관찰자를 만들지 않는다 (RunPod 금지) |

- OFF · ACTIVE · 설정 오류 → `shadowObserverFor` 가 `null` → `life.shadow = null` → 기존 코드 경로와 똑같다 (correlationId 도 예전처럼 행동 키).
- **강신일만**: 닉네임이 아니라 서버 계정 UUID 로 판정한다. 관찰자는 첫 스냅샷의 `identity.playerId` 가 `AI_CITIZEN_PLAYER_ID` 와 다르면 그 에이전트에서 영구히 꺼진다 (AI 호출 0, 이후 스냅샷도 안 읽음). 한 실행기에 여러 에이전트가 있어도 강신일 한 명만 켜진다.
- **즉시 끄기**: `AI_CITIZEN_MODE=OFF` 로 실행기 재시작. 서버 쪽에는 켜는 스위치가 없다 (서버는 기록만 받는다).
- ACTIVE 실행 로직은 만들지 않았다. 서버도 `executedPolicy` ≠ `RULE` 이거나 `aiExecuted` ≠ false 인 기록을 400 `SHADOW_EXECUTION_FORBIDDEN` 으로 거절한다.

## 4. AI 추천은 실행되지 않는다 (구조)

1. `shadow.mjs` · `local-model.mjs` 의 import 는 `node:crypto` · `home-planner.mjs` · `local-model.mjs` 뿐이다. 실행기 · ActionTracker · 멱등 키 · 이동 · 일 · 구매 모듈을 모른다 (테스트가 import 목록을 검사).
2. 관찰자 API 는 `readOnlyApi` 로 감싼다: `GET world-snapshot` · `GET properties` · `POST agent/decide` 만 통과, 나머지(구매 · 대출 · 행동 기록 · precheck · 낚시 · 목표 · …)는 `SHADOW_WRITE_BLOCKED` 로 던진다. 멱등 키 옵션도 넘기지 않는다.
3. 관찰자 API 는 runner 의 `idempotentApi` 가 아니라 원래 `http` 를 쓴다 → Idempotency-Key 를 만들지도 소비하지도 않는다.
4. `observe(rule)` 의 반환값은 넘겨받은 `rule` 객체 그 자체다. AI 결과는 반환 경로에 없다.
5. 서버 `decide` 는 `shadow` 가 있으면 서버 AI(`NpcThinkBridge`)를 부르지 않고 `pick = rulePick` 으로만 남긴다. `rulePick` 이 기록의 규칙 행동과 다르면 400 (AI 추천을 pick 으로 바꿔 끼울 수 없음).

## 5. 판단 기록 (기존 `agent_decisions` 재사용)

새 테이블 · 마이그레이션 없음. 한 번의 Shadow 판단 = `agent_decisions` 한 행:

| 칸 | 값 |
|---|---|
| `picked` · `decided_by` · `policy_source` | 규칙 도구 id (`work` · `other:explore` …) · `rule` · `rule` |
| `reason` · `reason_summary` · `reason_code` | 규칙 이유 (실행기 `why`) · 120자 · `RULE_SELECTED` |
| `goal_key` · `world_state_version` | `long.home` · 스냅샷 version |
| `candidates` | 도구 5개 (+ 규칙이 `OTHER` 면 그 활동) |
| `evidence.aiFailed` | `shadow_mode` (→ `agent_decision_explanations.llm_status = shadow`) |
| `evidence.shadow` | 아래 `ai-citizen-shadow-v1` |

`evidence.shadow` (서버가 정해진 키만 남김, 모르는 키는 버림, 글은 자르고 메일 · 전화 · URL 가림):

```json
{ "v": "ai-citizen-shadow-v1", "correlationId": "<uuid>", "goalKey": "long.home",
  "worldStateVersion": 101, "ledgerVersion": 41, "coins": 1500, "shortfall": 1100,
  "rule": { "pick": "fishing", "action": "WORK", "arguments": {"activity": "fishing"}, "source": "rule", "reasonCode": "RULE_SELECTED", "reasonSummary": "…" },
  "ai":   { "action": "WORK", "arguments": {"activity": "fishing"}, "reasonSummary": "목표 집까지 1100냥이 부족해 낚시로 먼저 번다",
            "valid": true, "allowed": true, "code": null, "detail": null, "targetChange": false, "jsonParsed": true, "retries": 0, "modelCalls": 1 },
  "candidates": [{"action": "CHECK_WORLD_STATE", "allowed": true}, …],
  "excluded": [{"id": "tool:buy_property", "reason": "NO_AFFORDABLE_HOME"}, {"id": "home:SONGPA-OFT1-301", "reason": "INSUFFICIENT_FUNDS"}],
  "model": "qwen3:8b", "promptVersion": "home-planner-prompt-v5", "inputSchema": "home-planner-input-v1", "outputSchema": "home-plan-v1",
  "latencyMs": 2629, "fallback": {"used": false, "code": null},
  "sameAction": true, "sameChoice": true, "executedPolicy": "RULE", "aiExecuted": false }
```

- 검증에 걸린 추천도 숨기지 않는다: `ai.valid=false` · `ai.code` (`UNKNOWN_PROPERTY` · `INSUFFICIENT_FUNDS` · `CHECK_REPEATED` · `NOT_JSON` · `MISSING_FIELD` · `MODEL_TIMEOUT` · `MODEL_ERROR` …) · 고르려던 행동과 알려진 인자 키(activity · placeId · propertyId · status)만. 이유 요약은 검증을 통과한 경우에만.
- `ai.targetChange`: 목표 주택이 아닌 집 구매 추천이면 true (저렴한 대안 주택). 대안은 서버 후보 · `AVAILABLE` · 스냅샷 가격(`COST_MISMATCH`) · 돈 충분일 때만 유효. 목표 변경 · 구매는 실행하지 않는다.
- 규칙 행동의 실제 결과: 같은 correlationId 의 `agent_action_runs` 행 (SELECTED → STARTED → DONE/FAILED). `agent_decisions.evidence.shadow.correlationId = agent_action_runs.correlation_id` 로 잇는다.
- 저장하지 않는 것: 모델 원문 · 프롬프트 · messages · 숨은 추론(reasoning · chainOfThought · thought · cot …) · expectedResult · 토큰 · 비밀번호. 서버도 금지 키가 어디에든 있으면 400 `REASONING_NOT_STORED`.
- 관리자 판단 설명 화면은 llm_status `shadow` 를 이름표 없이 코드로 보여 준다 (화면 작업은 이번 범위 밖).

## 6. 테스트

```bash
node --test agents/test/ai-citizen-shadow.test.mjs          # 28/28
node --test agents/test/ai-citizen-home-planner.test.mjs    # 55/55 (공통 모듈로 옮긴 뒤 그대로)
node --test agents/test/*.test.mjs                          # 실행기 전체
node agents/ai-citizen/shadow-demo.mjs [--live]             # 사례 A~E
```

| 요구 | 테스트 |
|---|---|
| 1 OFF | 기본 OFF, 관찰자 null, AI · API 호출 0, 규칙 그대로 |
| 2 · 3 다른 · 같은 선택 | 두 결과 기록, 반환은 같은 객체, Life 실행기에서 규칙 행동 1번 · 행동 키 1개 · 같은 correlationId |
| 4 · 5 · 6 BUY · MOVE · WORK 추천 | 유효한 추천이어도 쓰기 호출 0 · 상태(돈 · 위치 · 소유 · 대출 · 활동) 변화 0, 관찰자 호출은 허용 3개뿐 |
| 7~10 잘못된 JSON · 스키마 위반 · 타임아웃 · Ollama 미실행 | 규칙 유지, `fallback.code` 기록, 느린 모델에도 observe 즉시 반환 · 다음 관찰 건너뜀 |
| 11 · 12 후보 밖 id · 돈 부족 | `UNKNOWN_PROPERTY` · `INSUFFICIENT_FUNDS`, 구매 0 |
| 13 · 14 상태 확인 반복 | 같은 version 두 번째는 `CHECK_REPEATED`, version 바뀌면 다시 가능 |
| 15 다른 시민 | 계정 UUID 다르면 AI 호출 0 · 스스로 꺼짐, 닉네임으로 안 열림 |
| 16 ACTIVE | OFF 처리 · 관찰자 없음 · 실행 코드 경로 없음 (서버도 400) |
| 17 중복 방지 | dedupeKey · Idempotency-Key 0, 행동 키는 규칙 행동 하나 |
| 18 기록 보안 | 원문 · 프롬프트 · 추론 키 없음, 120자 · 가림 |
| 19 가격 변경 | 2,000→2,600 에서 shortfall 500→1,100, 대안 2,200 은 제외(INSUFFICIENT_FUNDS), 상태 변화 0, 대안 구매 추천은 targetChange |
| 20 회귀 | 실행기 전체 테스트, 관찰자 없으면 correlationId = 행동 키 (예전과 같음) |
| 백엔드 | `AgentShadowDecideApiTest`: 서버 AI 안 부름 · pick=규칙 · evidence.shadow 칸 · 가림 · 돈 · 소유 · 행동 기록 변화 0 · correlationId 로 action_runs 연결 · ACTIVE 표시 · 추론 키 · pick 바꿔 끼우기 · 버전 · UUID 거절 · shadow 없으면 기존 판단 그대로 |

## 7. fixture 사례 (로컬 qwen3:8b, `--live`, 2026-11-11)

RTX 4060 8 GB · Ollama 0.40.12 · qwen3:8b (digest `500a1f06…`). 게임 서버 · DB 접속 없음 (메모리 fixture).

| 사례 | 반환(실행 대상) | 규칙 | AI 추천 | 검증 | AI 실행 | 상태 변화 | 응답 |
|---|---|---|---|---|:-:|:-:|---:|
| A 같은 행동 (1,500 · 목표 2,000) | fishing | WORK fishing | WORK fishing "목표 집까지 500냥이 부족해 낚시로 먼저 번다" | 통과 | false | 없음 | 9.0 s (모델 첫 로딩) |
| B 다른 행동 | explore | OTHER explore | WORK fishing | 통과 | false | 없음 | 2.4 s |
| C 잘못된 추천 (정해 둔 답: HACK-999 구매) | fishing | WORK fishing | BUY_PROPERTY HACK-999 | 거절 `UNKNOWN_PROPERTY` | false | 없음 | — |
| D 타임아웃 (시간 제한 1 ms) | fishing (0 ms) | WORK fishing | — | `MODEL_TIMEOUT` (2번 시도) | false | 없음 | — |
| E 2,600 · 부족 1,100 · 대안 2,200 | fishing | WORK fishing | WORK fishing "목표 집까지 1100냥이 부족해 낚시로 먼저 번다" | 통과 | false | 없음 | 2.6 s |

모든 사례: 관찰자 호출은 `GET world-snapshot · GET properties · POST agent/decide` 세 개뿐, 쓰기 호출 0. 사례 C 는 JSON Schema 강제 때문에 실제 모델이 후보 밖 id 를 낼 수 없어 정해 둔 답으로 시험했다.

## 8. 데모 서버에서 더 확인할 것 (이번에 하지 않음)

1. 데모 서버에 강신일을 가져온 뒤 `AI_CITIZEN_MODE=SHADOW` · `AI_CITIZEN_PLAYER_ID=<강신일 UUID>` 로 **실행기 한 대**만 켜고, 실제 world-snapshot 으로 `buildPlannerInput` 이 fixture 와 같은 모양인지 확인 (특히 `content.cooldowns` · `sourceVersions.ledger`).
2. 실행기 PC 에서 로컬 Ollama 가 닿는지 (`127.0.0.1:11434`). EC2 실행기에는 모델이 없으므로 그곳에서는 켜지 않는다 (켜도 `MODEL_ERROR` 폴백만 쌓인다).
3. 다른 에이전트의 판단 기록에 `evidence.shadow` 가 하나도 없는지, 강신일 행의 `correlationId` 가 `agent_action_runs` 와 이어지는지 SQL 로 확인.
4. 생활 루프 지연이 없는지 (하트비트 진행 카운터 · 판단 기록 latency_ms), 관찰 건너뜀(`stats.skipped`) 비율.
5. 이 MR 의 백엔드가 그 서버에 배포된 뒤에 켠다. 옛 백엔드는 `shadow` 칸을 모르므로 (모르는 칸 무시 · 400 중 무엇인지 확인 안 함) AI 추천이 저장되지 않는다. 어느 쪽이든 규칙 행동에는 영향이 없다 (관찰자는 기록 실패를 로그만 남김).
