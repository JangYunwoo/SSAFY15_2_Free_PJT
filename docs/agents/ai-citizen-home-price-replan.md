# AI 시민 6단계: 집값이 바뀌면 다시 판단 (신일 · 격리 로컬 · ACTIVE)

계획한 뒤 목표 집값이 바뀌면 낡은 판단을 실행하지 않고, 최신 상태를 다시 읽어 후보를 다시 만들고, AI 가 다시 판단해
실제 격리 게임 API 로 실행한다 (감지 → 재조회 → 후보 재생성 → 재판단 → 실행).

- 기준: 브랜치 `codex/ai-citizen-home-price-replan`, 5단계 MR !2062 (`codex/ai-citizen-home-purchase`, 9c042e987) 위에 쌓음.
  당시 master 는 70862b266. 5단계가 머지되지 않아 MR 은 5단계 브랜치를 대상으로 한다.
- 실험 계약: `agents/ai-citizen/experiments/experiment-contract-v3.json` (v2 · v1 은 그대로 둠)
- 운영 서버 · 운영 DB · RunPod 는 쓰지 않았다. 모든 실행은 일회용 Docker DB (127.0.0.1) + 로컬 백엔드 jar + 로컬 Ollama qwen3:8b.

## 1. 버전

| 항목 | 값 | 바뀜? |
|---|---|---|
| 모델 | qwen3:8b · think false · temperature 0 · seed 42 · JSON Schema | 그대로 |
| 프롬프트 | home-planner-prompt-v7 | 그대로 (35회 평가 다시 하지 않음) |
| 입력 스키마 | home-planner-input-v2 | 그대로 (재계획은 같은 입력을 최신 값으로 다시 만든다) |
| 출력 스키마 | home-plan-v1 | 그대로 |
| 판단 기록 | ai-citizen-shadow-v1 + `replan` · `targetSwitch` 칸 추가 (서버 sanitize) | 칸 추가 |
| 실험 계약 | experiment-contract-v3 (basedOn v2) | 새 파일 |

## 2. 가격 변경을 어떻게 알아채나

- **원장 version 은 집값을 담지 않는다.** `ledgerVersion` 은 신일의 돈 · 대출 · 자산 · 친구 · 퀘스트 요약이 바뀔 때만 오른다.
  가짜로 version 을 올리지 않았다 (실험에서 집값이 바뀌어도 ledgerVersion 2 그대로).
- 대신 세 곳에서 본다:
  1. 실행 직전 집 사실 비교: 판단 때 읽은 목표 · 대안 집 price · status ↔ 지금 `GET /api/v1/properties` (실행기 `homeChangesOf`).
  2. precheck `propertyId`: 지금 가격 ≠ 판단 가격이면 `PRICE_CHANGED`. 응답에 가격 버전 `priceRevision`
     (`property_price_history` 마지막 id, DB 트리거가 base_price 변경마다 한 줄) 을 함께 준다.
  3. 구매 API `expectedPrice`: 결제 순간 잠근 가격과 다르면 409 `PRICE_CHANGED` (5단계 기능), 돈 · 소유 변화 없음.
- 재계획 원인 코드(기존 코드만): `PRICE_CHANGED` · `PROPERTY_UNAVAILABLE` · `PROPERTY_SOLD` · `PARCEL_SOLD` · `PARCEL_NOT_FOR_SALE` · `STALE_WORLD_STATE`.
  시간 초과 · 네트워크 오류는 가격 변경으로 보지 않는다 → 같은 멱등 키로 결과(소유권)부터 확인.

## 3. 가격 바꾸는 도구 (시험 전용)

`agents/ai-citizen/experiments/price-scenario.mjs set|restore`

- 컨테이너 이름이 `ai-citizen-*` 이고 포트가 모두 `127.0.0.1` 일 때만 동작 (그 밖은 거절 — 시험으로 확인).
- 서버가 읽는 실제 값 `property_parcels.base_price` 를 바꾼다 → 매물 목록 · precheck · 구매 API 가 모두 같은 값을 본다.
- 로그 한 줄: 시각 · 주체(`scenario-tool`) · parcel · 이유 · 이전/새 가격 · 판매 상태 · 가격 버전. `restore` 는 마지막 변경을 되돌린다.
- 관리자 코인 · 자산 넣기는 하지 않았다.

## 4. 실행기가 하는 일

- **멈춤 지점(barrier)**: 시험 때만 (`AI_CITIZEN_TEST_BARRIER` · `_DIR`, 격리 로컬 ACTIVE 일 때만 만들어짐).
  `before-precheck`(AI 판단 기록 뒤) · `before-execute`(precheck READY 뒤 · 결제 전). 파일 `paused-1.json` 을 쓰고 `release-1` 을 기다린다 (sleep 아님).
- **판단 무효**: 실행 직전 집 사실이 바뀌었거나 precheck 가 원인 코드를 주면 그 판단은 실행하지 않고
  `POST /decisions/{id}/result outcome=skipped · failureCode=원인` 을 남긴 뒤 같은 선택 안에서 다시 판단.
- **결제 순간 거절**: 구매가 409 원인 코드로 거절되면 같은 인자로 다시 시도하지 않고 다음 판단을 재계획으로 한다.
  거절 뒤 매물을 다시 읽어 바뀐 값(from → to) 을 남긴다.
- **연결**: 새 판단 `evidence.shadow.replan = { fromDecisionId, cause, changes[], before, after }`.
  `recovered_from`(되살린 이전 행동 키) 은 쓰지 않는다.
- **목표 변경**: 허락한 대안 집(B) 을 사면 `evidence.shadow.targetSwitch = { from/to PropertyId, from/to Price, from/to Shortfall, reasonSummary }`.
- **새 판단은 새 decisionId · 새 행동 키**. 구매 결과를 모르면 같은 키로 먼저 확인 (5단계 그대로).
- **AI · 규칙 · 시나리오 구분**: `executedPolicy` AI/RULE, fallback 기록, 가격 변경은 `scenario-tool` 로그.

### 대안 집 · 대출

- 대안 집은 `AI_CITIZEN_ALT_HOME_IDS` (실행기) · `app.agents.ai-citizen.active.alternative-property-ids` (서버) 로 허락한 집만.
  관찰용 대안(목록) 과 지금 살 수 있는 후보(buyCandidates) 는 따로 보여 준다.
- **대출은 지원하지 않는다**: home-plan-v1 도구에 대출이 없고 ACTIVE 서버 허가도 받지 않는다. 이번 단계에서 만들지 않았다.

### 한도 (5단계 + 6단계)

| 한도 | 값 |
|---|---|
| AI 행동 | 12 |
| 시간 | 90분 |
| 연속 실패 | 3 |
| 모델 호출 | 40 |
| 구매 | 1 (서버 MAX_PURCHASES) |
| 재계획 | 실험 전체 4 · 한 선택 안 2 |
| 결제 순간 거절 | 서버가 2번까지만 받음 (그 뒤 ACTIVE_PURCHASE_LIMIT) |
| 같은 상태 반복 | 버린 판단과 같은 상태(보유금 · 물고기 · 원장 version · 집 가격 · 상태)면 재계획 · 모델 호출 안 함 |

## 5. 사례 A — 판단 뒤 · precheck 전 가격 상승 (실제 qwen3:8b)

일회용 DB `ai-citizen-6a-pg` (127.0.0.1). 시작: 보유금 1,500 · A(GARDEN-HOME) 2,000 · B(BUKCHON-HOME) 2,200 · 사는 집 0 · 대출 0. 멈춤 지점 `before-precheck`.

| 시각(UTC) | 일 |
|---|---|
| 07:28:44 | 판단 10: AI `WORK fishing`, shortfall **500**, "목표 집까지 부족한 돈이 500이라서 낚시로 돈을 번다" → 멈춤 |
| 07:28:45.499 | 도구: GARDEN-HOME 2,000 → **2,600** (가격 버전 62 → 64), 이유 "6단계 사례 A: 첫 AI 판단 뒤 · precheck 전 목표 집값 상승" |
| 07:28:45 | 판단 10 무효: `skipped · PRICE_CHANGED` "(…403 price 2000→2600) — 실행하지 않고 최신 상태로 다시 판단" |
| 07:28:48 | 판단 11 (같은 correlationId): `replan.fromDecisionId 10 · cause PRICE_CHANGED · before.shortfall 500 → after.shortfall` **1100**, AI "보유금이 1500으로 목표 집까지 부족한 돈 1100을 번다" |
| 07:28:49 ~ 07:32:50 | 판단 11 실행: 낚시 10마리 (행동 기록 decision 11, attempts 1, replays 0), FISH_COLLECTION_REWARD +475 → 1,975 |
| 07:33:01 ~ 07:33:36 | 판단 13: AI `WORK sell` (부족 625) → FISH_SALE +935 → 2,910 |
| 07:33:44 | 판단 14: AI `BUY_PROPERTY` GARDEN-HOME 새 가격 **2,600** (키 ai-home-14, 201) → 310, 사는 집 0 → 1 → GOAL_DONE |

- 끝 통계: AI 행동 4 (무효 1 포함) · 모델 호출 4 · 구매 1 · 재계획 1.
- 재로그인: 목표 long.home DONE · 목표 집 MINE 2,600 · 새 AI WORK/BUY 판단은 409 `ACTIVE_GOAL_DONE`.
- 다른 시민(돼산) 판단에 shadow/AI 기록 0.
- 이 실행에서 `replan.changes` 의 from/to 가 null 로 저장된 것을 찾아 고쳤다 (서버 sanitize 가 숫자를 버림 → 숫자 · 코드 그대로 저장, 시험 추가).

## 6. 사례 B — 구매 판단 precheck 뒤 · 결제 전 가격 상승 (실제 qwen3:8b)

별도 일회용 DB · 별도 계정. 시작: 보유금 2,100 · A 2,000 · B 2,200 · 사는 집 0. 멈춤 지점 `before-execute`.

### 첫 실행 (B1, `ai-citizen-6b-pg`) — 버그 발견

- 오래된 구매는 막혔다: 판단 7 `BUY_PROPERTY` 2,000 → 409 `PRICE_CHANGED`, 보유금 2,100 → 2,100, 구매 업무 기록 0.
- 다음 판단 11 이 `replan ← 7` (부족 500) 로 이어졌다.
- 그러나 돈을 다 모아 다시 사려 할 때 서버가 `ACTIVE_PURCHASE_LIMIT` 로 막았다: 거절된(돈 안 나간) 구매 시도까지 "구매 1번" 으로 셌기 때문.
  실행기 재계획 수도 0 으로 셌다 (결제 순간 거절을 세지 않음).
- 고침: 서버는 `FAILED · STALE_WORLD_STATE` 인 구매 시도는 구매로 세지 않고 이런 거절은 2번까지만 받는다.
  결과를 모르는 시도(시간 초과 등)는 그대로 구매로 센다. 이미 집이 있으면 `ACTIVE_GOAL_DONE` 이 먼저 막으므로 두 번 결제는 없다.
  실행기는 결제 순간 거절도 재계획 1번으로 센다. 백엔드 · 실행기 시험 추가.

### 다시 실행 (B2, `ai-citizen-6b2-pg`) — 통과

| 시각(UTC) | 일 |
|---|---|
| 08:15:31 | 판단 10: AI `BUY_PROPERTY` GARDEN-HOME (2,000), shortfall 0, precheck READY → 멈춤 |
| 08:15:31.929 | 도구: GARDEN-HOME 2,000 → **2,600** (가격 버전 62 → 65) |
| 08:15:32 | 구매 `expectedPrice=2000` → **409 PRICE_CHANGED**. 보유금 2,100 → 2,100 (원장 변화 없음), 사는 집 0 → 0, PROPERTY_BUY 업무 기록 없음 |
| 08:15:35 | 판단 11: `replan.fromDecisionId 10 · PRICE_CHANGED · changes [{price 2000 → 2600}] · shortfall 0 → 500`, AI `WORK fishing` "목표 집까지 부족한 돈이 500이라서 낚시로 돈을 번다" |
| 08:15:35 ~ 08:18:12 | 낚시 8마리, +298 → 2,398 |
| 08:18:34 | 판단 12: AI `BUY_PROPERTY` **BUKCHON-HOME 2,200** (허락한 대안), `targetSwitch { A 2,600 부족 202 → B 2,200 부족 0, "목표 집을 살 수 있는 후보 집이 있으므로 집을 산다" }` → 키 ai-home-12, 201 → 198, 사는 집 0 → 1 → GOAL_DONE |

- 행동 기록: ai_buy_home FAILED (판단 10) · fishing DONE (11) · ai_buy_home DONE (12), 모두 attempts 1 · replays 0. 결제 1번.
- 끝 통계: AI 행동 3 · 모델 호출 3 · 구매 1 · 재계획 1.
- 재로그인: long.home DONE · 새 AI 판단 409 `ACTIVE_GOAL_DONE`. 돼산 shadow/AI 기록 0.
- 참고: 준비용 규칙 실행(AI OFF, 2분) 중 규칙 행동이 농장(FARMTOWER, 500) 을 샀다 — 주거용이 아니라 목표에 들어가지 않고, 시작 잔액은 그 뒤 2,100 으로 맞췄다.
- 실험 뒤 도구 `restore` 로 가격을 2,000 으로 되돌린 뒤 컨테이너를 지웠다 (사례 A 도 같음).

## 7. 자동 시험

- `agents/test/ai-citizen-home-price-replan.test.mjs` 14개: 사례 A · B, 원장 version 안 오름, precheck PRICE_CHANGED, 매진,
  대안 집 목표 변경, 반복 변경 한도, 같은 상태 반복 방지, 재계획 중 모델 오류(규칙 폴백), 구매 시간 초과(같은 키 확인),
  멈춤 지점은 격리 로컬에서만, 파일 멈춤 지점, 도구 안전장치, 5단계 정상 흐름 회귀.
- 백엔드 `AgentAiCitizenActiveApiTest` 10개 (재계획 기록 · 대안 집 · 가격 버전 · 거절된 구매 세기 포함).
- agents 전체 543/543, 백엔드 related 259/259, 프런트 related 9/9.

## 8. 다시 해 보기

1. `docker run -d --rm --name ai-citizen-<이름>-pg … -p 127.0.0.1:<포트>:5432 --tmpfs /var/lib/postgresql/data postgres:16`
2. 백엔드 jar 를 그 DB 로 켬 (worker · NPC relay · NPC 끔, `APP_AGENTS_AI_CITIZEN_ACTIVE_*` 로 신일 · 목표 · 대안 집).
3. 계정 만들기 → 보유금 · 집값 맞추기 → 규칙 실행 잠깐 → 퀘스트 끄기 · 잔액 맞추기.
4. 실행기: `AI_CITIZEN_MODE=ACTIVE AI_CITIZEN_ACTIVE_ENV=isolated-local AI_CITIZEN_ACTIVE_PLAN=home-purchase AI_CITIZEN_ALT_HOME_IDS=… AI_CITIZEN_TEST_BARRIER=<단계> AI_CITIZEN_TEST_BARRIER_DIR=<폴더>`
5. `paused-1.json` 이 생기면 `price-scenario.mjs set …` → `release-1` 파일 만들기.
6. 끝나면 `price-scenario.mjs restore`, 실행기 · 백엔드 · 컨테이너 끄기.

## 9. 남은 것

- 7단계(화면) 는 시작하지 않았다.
- 판단 사이 상관 id: 사례 A 는 같은 선택 안 재계획이라 같은 correlationId, 사례 B 는 다음 틱 판단이라 새 correlationId (연결은 `replan.fromDecisionId`).
- 판단 12 의 `shortfall` 칸은 목표 집 A 기준(202) 이다. 대안 집 기준 부족액은 `targetSwitch.toShortfall` 에 있다.
- 대출 · 세연 · 진우 연결 없음.
