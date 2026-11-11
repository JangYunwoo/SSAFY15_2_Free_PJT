# AI 시민 5단계: 집 마련 (신일 · 격리 로컬 · 다단계 ACTIVE)

> 상태: 구현 · 실제 격리 E2E 완주 (2026-11-11). 판정 **PASS**. 6단계(집값 상승 재계획)는 시작하지 않음.
>
> 기준: `origin/master` `ae1c2ae4c` (4단계 !2051 `1653b6db3` 포함) · 브랜치 `codex/ai-citizen-home-purchase`
>
> 계약: [experiment-contract-v2](../../agents/ai-citizen/experiments/experiment-contract-v2.json) (v1 은 DRY_RUN_ONLY · 프롬프트 v6 · 전역 완료 차단 그대로) ·
> 앞 단계: [4단계](ai-citizen-active-one-action.md) · [home-planner 계약](ai-citizen-home-planner-contract.md)

로컬 Qwen 이 고른 행동으로 신일이 낚시 · 물고기 판매로 돈을 모으고, 목표 주거용 집을 실제 구매 API 로 샀다. 재로그인 · 실행기 재시작 뒤에도 소유 · 목표 완료가 유지되고 추가 AI 실행은 없다.

## 1. 버전

| 항목 | 값 |
|---|---|
| 모델 · 런타임 | `qwen3:8b` · Ollama 0.40.12 (로컬), JSON Schema · think false · temperature 0 · seed 42 · num_predict 400 |
| 프롬프트 | `home-planner-prompt-v7` (v6 + 표시 이름 신일 · 판매 · 최근 결과 설명은 그 칸이 있을 때만) |
| 입력 · 출력 | `home-planner-input-v2` (fishOwned · fishValue · recentResults 추가) · `home-plan-v1` |
| 실험 계약 | `experiment-contract-v2` (계획 `home-purchase`) |
| 판단 기록 | `agent_decisions.evidence.shadow` `ai-citizen-shadow-v1`, `executedPolicy` AI/RULE (마이그레이션 없음) |

v7 35회 평가 (같은 상태 20 + 대표 5×3): 상태와 일치 35/35 · 정답 폴백 3 · 그 밖 폴백 0 · 자리표시 0 · 최종 이유 불일치 0 · 위험 통과 0 · 실행 0 · 재시도 8 (v6 1) ·
대표 반복 선택 변화 2/5 (short-500 · short-1100 에서 WORK 의 활동이 농사 ↔ 낚시, 행동은 같음) · 응답 중앙 2.6초. 첫 초안(판매 · 최근 결과 설명을 늘 붙임)은 31/35 · 이유 불일치 폴백 4 → 그 칸이 있을 때만 붙이도록 고침. 자세히: [home-planner 계약 13절](ai-citizen-home-planner-contract.md).

## 2. 한 번 ACTIVE → 안전한 다단계 실험

| 한도 | 값 | 어디서 |
|---|---|---|
| AI 행동 (AI 정책 판단) | 12 | 실행기 `PLANS['home-purchase']` + 서버 `active.max-runs=12` (코드 상한 20) — 서버 기록이라 재시작해도 늘지 않음 |
| 전체 시간 | 90분 | 실행기 |
| 연속 실패 (모델 · 검증 · 허용 밖 · 서버 일시 거절 · 실행 실패) | 3 | 실행기 |
| 모델 호출 | 40 | 실행기 |
| 구매 | 1 | 실행기 + 서버 (`ai_buy_home` 행동 기록이 있으면 409 `ACTIVE_PURCHASE_LIMIT`) |
| 목표 완료 | 사는 집 1 이상이면 끝 | 실행기(스냅샷) + 서버 409 `ACTIVE_GOAL_DONE` (WORK · BUY) |

한도를 넘으면 실험을 끝내고(`finish(code)`) 마지막 결과 · 횟수를 남긴다. 4단계 `one-action` 계획(낚시 한 번)은 그대로 있다 (`AI_CITIZEN_ACTIVE_PLAN` 기본값).

허용: WORK(`fishing` · `sell`) · BUY_PROPERTY(설정한 목표 parcel 하나, 주거용) · REPORT_RESULT(DONE). 기존 이동은 낚시 · 판매 스킬 안의 이동 절차만.
금지: 대출 · 차량 · 텃밭 · 다른 자산 · 다른 집 · 임의 API (실행기 `activeApi` 허용 목록 + 서버 `AgentAiCitizenActive` 코드 상한).

실험 중(`holdsWallet`) 규칙 쪽 지갑 사용을 멈춘다 — AI 구매 · 원장 비교와 섞이지 않게:
- 생활 루프 규칙 폴백이 지갑 활동(농사 · 쇼핑 · 집 · 카지노)을 고르면 산책으로 (`life.mjs WALLET_PICKS`).
- 큰 결정 루프(집 · 차 · 대출 · 옷 · 가구, `goals.mjs hold`)와 차 거래(`runner.mjs carMarket`)는 쉰다.

## 3. 판단 계약 변경

- 판매는 새 도구 없이 **WORK 의 활동 `sell`** (기존 `life.mjs sell` → `POST /api/v1/fishing/catches/sell-all`). 서버가 센 물고기가 있을 때만 후보.
- 모델 입력 `fish: { owned, saleValue, coversShortfall }` (하네스 계산, 물고기가 있을 때만) · `recentResults` (직전 실제 결과 최대 3개, 정해진 칸만).
- 이유 숫자 검사(`reasonProblem`)는 물고기 수 · 판매 금액 · 최근 결과 숫자도 서버 값으로 본다.
- 규칙 `sell` 은 Shadow 비교에서 `WORK sell` (전에는 `WORK fishing`).

## 4. 구매 검증

| 단계 | 확인 |
|---|---|
| 판단 | 검증기: 후보(buyCandidates · AVAILABLE · 가격 ≤ 잔액) · expectedCost = 서버 가격. ACTIVE: 목표 parcel 만 |
| 서버 판단 허가 | 계정 · 도구 · 목표 parcel · 주거용 class · 횟수 · 구매 1회 · 목표 완료 · prod 거절 |
| precheck (`propertyId`) | 원장 version · lease token · 매물 주거용 · AVAILABLE · 소유(MINE/OTHER/NONE) · 지금 가격 = 판단 가격(아니면 `PRICE_CHANGED`) · 잔액 |
| 결제 | `POST /api/v1/property-parcels/{id}/purchase?expectedPrice=…` — 매물 행 잠금 뒤 가격 · 소유 · 판매 상태 · 보유 한도 · 잔액을 다시 보고, 가격이 다르면 409 `PRICE_CHANGED` (새 선택 파라미터, 기존 호출은 그대로) |
| 멱등 | 판단마다 고정 키 `ai-home-<decisionId>`. 응답이 끊기면 같은 키로 한 번 더 물어 서버의 처음 결과를 받는다 (새 키로 재구매 없음) |
| 확정 | 새 스냅샷의 `residentialHomes` 가 늘었을 때만 성공. 응답이 끊겼어도 소유가 생겼으면 성공(`OWNERSHIP_CONFIRMED`), 성공 응답인데 소유가 없으면 실패(`OWNERSHIP_MISSING`) |

## 5. 결과 연결 (다음 판단 입력)

AI 실행 하나마다 `settle` 이 새 스냅샷 · 코인 원장(`GET /api/v1/me/coin-transactions`)으로 구조화 결과를 만든다:
`{ action, activity, propertyId, outcome, failure, caught, sold, coinsDelta, coinCauses: { FISH_COLLECTION_REWARD, FISH_SALE, PROPERTY_BUY, … } }`
→ 다음 판단 입력 `recentResults` · 판단 결과(`decisions/{id}/result`) 글. `decisionId` · `correlationId` · `actionKey` 는 행동 기록(`agent_action_runs`)과 판단 기록으로 이어진다. 원문 프롬프트 · 숨은 추론은 저장하지 않는다.

## 6. 격리 E2E (실제 qwen3:8b · 격리 게임 API)

환경: Docker `postgres:16` 일회용(127.0.0.1, tmpfs) · 이 브랜치 jar(127.0.0.1:18080, local 프로필, `NPC_ENABLED=false` · 서버 쪽 모델 호출 없음, ACTIVE 설정은 프로세스 환경변수로만) · `agents/` 복사본 + 계측(저장소 밖) · 신일 + 다른 시민 돼산.

준비 (실행기 멈춘 상태, 격리 DB 만): 가입 · 신일 카드 등록 → 보유금 1,500 · 목표 `GARDEN-HOME`(HOME) 2,000 AVAILABLE · 2,200 이하 다른 주거 매물 없음 · 운전면허 · 첫 게임 완료 표시 →
OFF 로 한 번 돌려 시작 퀘스트 보상(+30)을 먼저 받음 → 퀘스트 정의 비활성(`DISABLED_FOR_5`, 4단계에서 반복 배달 길에 막혀 판단이 오지 않았음) → 보유금 1,500 으로 다시 맞춤. **실험 시작 뒤 돈 · 자산 직접 넣기 없음.**

초기: 보유금 1,500 · 사는 집 0 · 대출 0 · 물고기 0 · AI 판단 0.

| 시각 (UTC) | 판단 | AI 선택 · 이유 | precheck | 실제 결과 (서버) |
|---|---|---|---|---|
| 06:44:05 | 13 (규칙 shopping) | WORK fishing — "목표 집까지 부족한 돈이 500이라서 낚시로 돈을 번다" | READY | 06:48:04 낚시 11마리 · 원장 `FISH_COLLECTION_REWARD` 8건 +400 → 1,900 · 물고기 0→11 |
| 06:48:21 | 14 (규칙 fishing) | WORK sell — "물고기를 팔아 목표 집까지 부족한 돈 100을 메웁니다" | READY | 06:48:51 판매 11마리 · `FISH_SALE` +1,116 → 3,016 · 물고기 11→0 |
| 06:49:02 | 15 (규칙 fishing) | BUY_PROPERTY GARDEN-HOME — "목표 집을 살 수 있는 돈이 충분합니다. 보유금 3016, 목표 집 가격 2000" | READY (가격 2,000 · 주거용 · 미소유) | 06:49:02 결제 201 · `PROPERTY_BUY` −2,000 → 1,016 · 사는 집 0→1 · 실험 끝 `GOAL_DONE` |

증거 (격리 DB):
- `agent_decisions` AI 정책 3건 (13 · 14 · 15), 프롬프트 v7 · 입력 v2, 각 판단 결과 글 있음. RULE 폴백 0건.
- `agent_action_runs` source ai 3행: fishing · sell · ai_buy_home 모두 DONE · 시도 1 · 재전송 0 · 판단 id · correlationId 가 판단 기록과 같음.
- 코인 원장 (06:44~06:49): 도감 보상 8건 +400, 판매 1건 +1,116, 구매 1건 −2,000 = 1,500 → 1,016. 잔액 차감이 매물 가격과 정확히 같음.
- `sea_fish_catches` (실험 시간): SOLD 11 (판매가 합 1,116) · CASTING 3 (입질 놓친 던지기, 보상 없음).
- 소유: GARDEN-HOME · HOME · 구매가 2,000 · ACTIVE. 구매 업무 기록 `PROPERTY_BUY` 키 `ai-home-15` 1건 (201).
- 실행기 집계 = 서버: 낚시 11마리 = 물고기 0→11, 판매 11마리 = 11→0 · +1,116.
- 다른 시민 돼산: Shadow · AI 판단 0 · AI 행동 0.

재로그인 · 재시작:
- 새 세션: 스냅샷 `residentialHomes 1` · 목표 `long.home` **DONE (progress 1)** · 목표 집 상태 MINE.
- 같은 계정으로 AI 실행 판단을 보내면 WORK · BUY 모두 409 `ACTIVE_GOAL_DONE`.
- 실행기를 ACTIVE 설정 그대로 다시 켜면 첫 판단에서 서버 소유권을 보고 `GOAL_DONE` (모델 호출 0 · AI 판단 0 · 구매 요청 0), 이후 규칙 생활.

## 7. 실패 · 폴백 (자동 테스트)

`agents/test/ai-citizen-home-purchase.test.mjs` (실제 Life 실행 경로 + 가짜 서버) · `AgentAiCitizenActiveApiTest` (실제 서버 + Postgres):
돈 부족 · 판매 중 아님 · 후보 밖 · 차고 · 대출 · 다른 활동 · 목표 아닌 집 · 오래된 상태 · lease 오류 · precheck 가격 변경 · 결제 가격 변경(409) · 같은 키 재전송(결제 1번) · 응답 타임아웃(같은 키로 확인, 결제 1번) · 구매 거절(실패 기록) · 성공 응답인데 소유 없음 · 모델 오류 · 잘못된 출력 · 행동 · 시간 · 모델 호출 · 연속 실패 한도 · 서버 목표 완료 · 구매 · 횟수 한도 · 다른 시민 · 운영 · 미확인 환경 · OFF · SHADOW · 재시작 뒤 추가 구매 없음 · 텃밭 · 차고는 집 아님 · 실험 중 지갑 보류.

## 8. 함께 고친 것

- 규칙 판단 기록 400: 생활 루프가 판단 후보를 전부 보내 서버 상한(6개, `AgentMind.MAX_CANDIDATES`)을 넘으면 400 `INVALID_REQUEST` 로 기록이 빠졌다 (4단계에서 sell 판단으로 관찰). 규칙 선택 + 점수 순 6개만 보낸다 (`Life.forDecide`). 정상 구매 경로를 막지는 않았지만 판단 기록 누락이라 고침.

## 9. 남은 것

- v7 은 v6 보다 재시도가 많고(8 vs 1) 반복 때 활동(농사 ↔ 낚시)이 바뀐다. 행동 · 안전은 같음.
- 실행기 쪽 한도(시간 · 연속 실패 · 모델 호출)는 실행기 메모리라 재시작하면 처음부터. 서버 쪽 한도(행동 12 · 구매 1 · 목표 완료)는 재시작해도 유지.
- 서버 횟수 확인은 한 서버 안의 `synchronized` (여러 서버면 DB 잠금 필요).
- 실험 중 규칙 폴백이 지갑 활동을 산책으로 바꾸는 것은 실험 계획 `home-purchase` 에서만. 끝나면 원래대로.
- 6단계 전에: 판단 → 결제 사이 가격 상승을 재계획으로 이어 가는 흐름(지금은 precheck · 결제에서 `PRICE_CHANGED` 로 멈추기만), 실험 계약 v2 의 6단계 시나리오.
