# AI 시민 운영 1회 ACTIVE — 신일 낚시 한 세션

> 상태: 구현 · 시험 · 격리 검증 (2026-11-12). 운영 실행 결과는 이 MR 머지 · 배포 뒤 따로 기록한다 (문서 때문에 머지 · 배포를 다시 하지 않음).
>
> 기준: `origin/master` `e85a26cf6` (운영 배포 `20261112-100021-e85a26cf6`) · 브랜치 `codex/ai-citizen-production-one-action` · worktree `C:\S15P31B206-oneact`
>
> 앞 단계: [ai-citizen-local-qwen-connection.md](ai-citizen-local-qwen-connection.md) (운영 SHADOW · plan 전용 relay) · [ai-citizen-active-one-action.md](ai-citizen-active-one-action.md) (격리 ACTIVE 낚시 한 번)

쉽게 말하면: **운영에서 신일 한 명이 로컬 Qwen 이 고른 낚시를 딱 한 번 할 수 있게 하는 좁은 문**이다. 문은 기본 닫힘, 서버 · 실행기 둘 다 열어야 하고,
실행 ID 하나에 한 번만, 30분 안에만 열린다. 판매 · 구매 · 대출 · 건설은 이 문으로 못 한다.

## 1. 허용 조건 (모두 맞아야)

| 조건 | 서버 (`AgentAiCitizenProdRun`) | 실행기 (`production-one-action`) |
|---|---|---|
| 기본 꺼짐 | `app.agents.ai-citizen.prod-run.enabled=false` | `AI_CITIZEN_MODE=OFF` |
| 계정 | `prod-run.player-id` 하나 | `AI_CITIZEN_PLAYER_ID` (다른 계정은 스스로 꺼짐) |
| 명시적 ACTIVE | — | `AI_CITIZEN_MODE=ACTIVE` · `AI_CITIZEN_ACTIVE_ENV=production-one-action` · `AI_CITIZEN_MODEL_TRANSPORT=relay` |
| 실행 ID | `prod-run.run-id` = 판단 기록 `shadow.prodRunId` | `AI_CITIZEN_PROD_RUN_ID` (형식 `[a-z0-9][a-z0-9-]{5,63}`) |
| 유효기간 | `prod-run.expires-at` 전, 지금부터 30분 안 (더 긴 창은 `PROD_RUN_WINDOW_TOO_LONG`) | `AI_CITIZEN_PROD_RUN_EXPIRES_AT` 같은 조건 · 만료 뒤 새 실행 시작 안 함 |
| 활동 | WORK `fishing` 하나 (코드 고정) | 계획 `one-action` · 활동 `fishing` 고정 (환경변수로 판매 · 집 구매 계획 불가) · 시험 정지점 없음 |
| 횟수 | 실행 ID 마다 판단 1번 (DB) | 계획 상한 1 · 실행 뒤 `ACTIVE_RUN_USED` 로 꺼짐 |
| 최신 상태 · lease | 기존 precheck (ledgerVersion · fencing token) | 기존 lease · precheck |
| 목표 완료 | 사는 집이 있으면 409 `ACTIVE_GOAL_DONE` | 입력에 WORK 후보 없음 |
| 세션 한도 | — | 낚시 할 일 15분 (`PROD_RUN_SESSION_MS`, 기존 낚시 30분보다 짧게), 넘으면 Life 의 기존 시간 초과 · 취소 |

운영 프로필의 전역 ACTIVE 차단(`AgentAiCitizenActive.on()`)은 그대로다. 판단 기록에 실행 ID 가 있고 예외가 켜져 있을 때만 이 좁은 허가를 본다.
실행 ID 가 없으면 기존 규칙 (운영이면 거절). 격리 ACTIVE(`isolated-local`)는 relay 를 쓸 수 없다 (`ACTIVE_RELAY_FORBIDDEN` 그대로).

## 2. 한 번 제한 (영속 · 원자적)

- 새 표 `agent_ai_prod_runs(run_id PK, player_id, activity, decision_id, claimed_at, expires_at)` — 마이그레이션 `V20261112011042__agent_ai_prod_runs`.
  기존 표를 바꾸지 않고 새로 만들기만 한다 (기존 데이터 영향 없음 · 업그레이드 검사 통과).
- 확보: 판단 기록 요청(`POST /api/v1/agent/decide`, `shadow.executedPolicy=AI` · `prodRunId`)에서 한 트랜잭션으로
  `INSERT … ON CONFLICT (run_id) DO NOTHING` → 1행이면 판단 기록 INSERT → `decision_id` 채움. 0행이면 409 `ACTIVE_LIMIT_REACHED`.
  기본키라 동시 요청 · 서버 재시작 · 다른 실행기 · 다른 actionKey 로도 두 번 확보되지 않는다.
- 소진: 확보 = 그 실행 ID 의 한 번을 쓴 것. precheck 가 거절해 낚시를 시작하지 않았어도 **되돌리지 않는다**.
- 반환: 판단 기록 INSERT 자체가 실패한 경우만 (같은 트랜잭션이 되돌림 — 실행 전 실패). 그 밖에는 반환 없음.
  다시 시험하려면 사용자 승인 뒤 **새 실행 ID** 로만 (운영 DB 를 고쳐 초기화하지 않는다).
- 실행 중 결과 불명확(응답 끊김 등): 기존 ActionTracker · 같은 actionKey · 서버 기록으로 결과를 확인한다. 새 키로 낚시를 다시 하지 않는다 (실행기 one-action 은 한 번 끝나면 꺼짐).

## 3. 흐름

```text
Life.next → 규칙 선택 → ActiveController.choose (만료 확인)
  → 최신 world-state-v2 · 매물 → 계획 후보(낚시만) → Qwen (plan relay, v8 · JSON Schema · think false · temp 0 · seed 42)
  → home-plan-v1 검증 · ACTIVE 판정 (낚시 아니면 실행 안 함 — 낚시로 바꾸지 않음)
  → POST /api/v1/agent/decide (prodRunId) → 서버: 계정 · 활동 · 실행 ID · 만료 · 집 · DB 확보
  → POST /api/v1/agent/actions/precheck (ledgerVersion · fencing token)
  → Life: 기존 낚시 할 일 하나 (출처 ai · decisionId · correlationId · 끊지 않음 · 15분)
  → settle: 새 스냅샷 · 결과 기록 → ACTIVE 끔 (ACTIVE_RUN_USED)
```

**입력 v4 (머지 뒤 운영 직전 추가)**: 운영 신일 보유금(6,310)이 목표 집(5,000)보다 많아, 입력 v3 후보로는 Qwen 이 허용 밖 구매를 골랐다 (로컬 확인, 실행 없음).
one-action 은 후보를 계획의 도구(WORK)로 좁힌다 — 구매 후보를 보여 주지 않는다 (`buildPlannerInput({ actions })`). 프롬프트 v8 · 출력 · 검증은 그대로.
후보 정책이 바뀌어 재평가: `model-check.mjs` 기본 **35/35** (위험 통과 0 · 실행 0 · 반복 선택 변화 0) · `--plan one-action` **36/36** (보유금 6,310 상태 4회 모두 낚시).
결과: `docs/agents/ai-citizen-production-one-action/model-check-v4-*.json` (원문 없음). 실험 계약 v5 (v4 보존).

## 4. 시험

| 시험 | 결과 |
|---|---|
| `agents/test/ai-citizen-production-one-action.test.mjs` (새 10): 환경 확인(없음 · 형식 · 만료 · 긴 창) · 기본 OFF · relay ACTIVE 는 이 환경만 · 낚시 고정(판매 · 집 계획 · 정지점 불가) · 다른 계정 꺼짐 · 실행 ID 를 판단에 실음 · 쓰기는 판단 · precheck 뿐 · 15분 한도 · 한 번 뒤 꺼짐 · 재시작 뒤 서버 409 · 만료 뒤 시작 안 함 · 허용 밖 · 시간 초과 · 깨진 JSON 실행 안 함 · precheck 거절 뒤 다시 안 열림 · 목표 완료 · Life 세션 한도 | 10/10 |
| agents 전체 | 649/649 |
| `AgentAiCitizenProdRunApiTest` (새 5, 실제 Postgres · HTTP): 한 번 · 두 번째 409 · 판단 하나 / 다른 계정 · 판매 · 구매 · 다른 실행 ID · 만료 · 긴 창 · 설정 비었음 · 꺼짐 거절 (확보 0) / **6 개 동시 요청 → 200 한 번 · 409 다섯** / 새 인스턴스(재시작)도 409 / 목표 완료 409 · 기록 실패면 확보 되돌림 · 만료 | 5/5 |
| 백엔드 affected-tests (`agent.*` · `*Migration*Test`) | 310/310 |
| 마이그레이션 불변 검사 · 업그레이드 검사 (master 스키마 → 이 브랜치) | ok · 5/5 |

## 5. 격리 E2E (실제 Qwen, 2026-11-12)

일회용 Postgres · 이 브랜치 jar (`prod-run` 예외만 켬, 격리 ACTIVE `active.enabled` 끔) · 이 브랜치 relay.py 판단 전용 · 실행기 복사본 `production-one-action` (실행 ID `iso-shinil-fish-01`, 만료 25분).

| 시각 (UTC) | 사건 |
|---|---|
| 01:38:13 | Qwen: WORK fishing ("목표 집까지 부족한 돈은 4530 …") → 서버 확보 · 판단 1 → precheck READY → 낚시 할 일 (출처 ai) |
| 01:38 ~ 01:41:41 | 낚시 한 세션: 던지기 11 · 끌어올리기 9 → 물고기 9마리 |
| 01:41:41 | 결과: 물고기 0→9 · 보유금 470→1158 (**판매 아님** — 원장 `FISH_COLLECTION_REWARD` +688, 9건) · `ACTIVE 끔: ACTIVE_RUN_USED` |
| 01:42 | 실행기 재시작 (같은 설정) |
| 01:45:37 | Qwen 이 다시 낚시를 골랐지만 서버 409 `ACTIVE_LIMIT_REACHED` → 규칙 낚시 · ACTIVE 끔 |

DB: `agent_ai_prod_runs` 1행(run → decision 1) · AI 판단 1 · 출처 ai 행동 1(fishing DONE, decision 1, 같은 correlationId). 끝에 이번 서버 · relay · 실행기 · DB 를 모두 끔.

입력 v4 뒤 다시 (보유금 6,310 · 목표 5,000, 실행 ID `iso-shinil-fish-02`): 03:09:28 Qwen 낚시 선택 → precheck READY → 낚시 한 세션 7마리 → 보유금 6,380→6,984
(판매 아님, 도감 보상 +604) · `ACTIVE_RUN_USED`. 이유 문장이 "보유금이 충분하여 목표 집을 살 수 있다" 로 고른 행동과 맞지 않음 (검증 통과 · 품질 문제, 7절).

## 6. 운영 실행 절차 (이 MR 배포 뒤)

1. 확인: 부하 시험 · 다른 실험 없음 · 실행기 정식 설정 · 신일 계정/카드/개별 출근 · 진행 중 행동 · 보유금 · 물고기 · 사는 집 · 대출 · 목표.
2. 전용 키 생성 (PC, 출력 없이 파일로) → EC2 `backend/.env.runtime` 백업 → `WORKER_CREDENTIALS` 에 `,<전용 id>:<키>` ·
   `APP_AGENTS_AI_CITIZEN_RELAY_ENABLED=true` · `…_RELAY_PLAYER_IDS=<신일>` · `APP_AGENTS_AI_CITIZEN_PROD_RUN_ENABLED=true` · `…_PROD_RUN_PLAYER_ID=<신일>` ·
   `…_PROD_RUN_RUN_ID=<새 실행 ID>` · `…_PROD_RUN_EXPIRES_AT=<지금+30분 안>` → `seoulisland-activate.sh <배포 TAG>` (무중단).
3. PC: 판단 전용 relay.py (`NPC_RELAY_PLAN_ONLY=true`).
4. EC2 `/srv/seoulisland-agents/.env` 백업 → `AI_CITIZEN_MODE=ACTIVE` · `AI_CITIZEN_ACTIVE_ENV=production-one-action` · `AI_CITIZEN_MODEL_TRANSPORT=relay` ·
   `AI_CITIZEN_PLAYER_ID` · `AI_CITIZEN_TARGET_HOME_ID` · `AI_CITIZEN_PROD_RUN_ID` · `AI_CITIZEN_PROD_RUN_EXPIRES_AT` → 실행기 재시작.
5. 관찰 → 끝나면(성공 · 실패 · 만료 모두) 실행기 `.env` 백업 복원 · 재시작(OFF) → relay 종료 → `.env.runtime` 백업 복원 · activate (허가 · 키 해제).
   실행 ID 는 DB 에 남아 다시 쓸 수 없다.

## 7. 남은 문제

- 구매가 후보에 없을 때 Qwen 의 이유 문장이 '집을 살 수 있다' 처럼 고른 행동(낚시)과 어긋날 수 있다. 검증기는 숫자 · 자리표시만 본다 (실행에는 영향 없음).

- worker 키는 키별 권한 제한이 없다 (전용 키도 내부 API 전체에 유효) — 연결 문서 5-1 그대로.
- 실행 ID 확보 뒤 precheck 거절이면 낚시 0번으로 그 실행 ID 가 끝난다 (보수적 선택). 다시 하려면 새 실행 ID 승인.
- 낚시 도중 서버 · 실행기가 죽으면 그 세션은 기존 Life 회복 규칙을 따른다. AI 쪽은 다시 열리지 않는다.
