# 시연: 집값 상승 → 기존 판단 무효 → 최신 상태로 재판단 → 실제 실행 (격리)

- 브랜치 `codex/ai-citizen-runtime-consistency` (Draft !2144). 최종 시연 2026-11-12 19:21~19:34 KST (2회차). 1회차(18:49~18:59)는 목표 기록이 없어 다시 했다 — 아래 §8.
- **전부 격리**: 일회용 postgres(`ai-citizen-replan-pg`, 127.0.0.1:55436, tmpfs) + 이 브랜치 jar(:18083, ACTIVE 는 격리 설정으로만) + 실행기 복사본 + 로컬 qwen3:8b. 운영 신일 · 운영 DB 와 무관 (격리 계정 `shinilreplan`, 표시 이름 신일).
- 기존 6단계 도구 재사용: `agents/ai-citizen/experiments/price-scenario.mjs` (격리 컨테이너만 허용) · 실행기 시험 정지점 `before-precheck` · `home-purchase` 계획 · 재계획(`invalidate` · `replan.fromDecisionId`).

## 1. 한 줄 요약

보유금 1,500 · 목표 집 2,000 (부족 500) 으로 AI 가 낚시를 골랐는데, **실행 직전 집값이 2,600 으로 올라** 그 판단을 버리고, 최신 상태(부족 1,100)로 다시 판단해 **실제 낚시**를 했다.
그 뒤 구매 판단 하나는 이유 검증에 걸려 규칙 행동으로 넘어갔고, 다음 판단에서 새 가격 2,600 으로 집을 샀다. **저장된 목표 `long.home` 은 구매 전 ACTIVE → 구매 순간 DONE.**

## 2. 변경 전후 Snapshot 요약

| 시점 | 보유금 | 목표 집 (송파 별빛오피스텔 201호) | 부족액 | 사는 집 | 저장된 목표 long.home |
|---|---|---|---|---|---|
| 시작 (판단 1) | 1,500 | 2,000 AVAILABLE | **500** | 0 | ACTIVE · 0 (실행기가 올림) |
| 가격 변경 직후 (판단 2) | 1,500 | **2,600** AVAILABLE | **1,100** | 0 | ACTIVE |
| AI 낚시 뒤 | 3,841 | 2,600 | 0 | 0 | ACTIVE |
| 규칙 낚시 뒤 (판단 5 직전) | 4,683 | 2,600 | 0 | 0 | ACTIVE |
| 구매 뒤 | 2,083 | 주인 = 신일 · 구매가 2,600 | — | **1** | **DONE · 1** (구매와 같은 시각 19:33:51) |

## 3. 첫 판단 → 새 판단 연결

| 판단 | 시각 (KST) | 묶음 | 선택 · 이유 | 결과 |
|---|---|---|---|---|
| **1** | 19:23 | `e5a11a77…` | AI WORK 낚시 — "보유금이 1500으로 목표 집까지 부족한 돈 500" | 정지점에서 멈춤 → 도구가 2,000 → 2,600 (19:23:58) → **무효** `PRICE_CHANGED` · 행동 0 |
| **2** | 19:24:12 | `e5a11a77…` (같은 선택 안 재계획) | AI WORK 낚시 — "목표 집까지 부족한 돈은 1100으로 돈을 벌어야 한다" | `replan: fromDecisionId 1 · PRICE_CHANGED · 부족 500 → 1100` · precheck READY → **실제 낚시** |
| 3 | 19:29 | `2533487a…` | AI 추천 BUY 201호 — 이유 검증 `REASON_MISMATCH` ("부족액이 0 인데 '부족'이라고 씀") → **실행 안 함** | 규칙 낚시 (AI 추천 실행 0) |
| **5** | 19:33:51 | `dabe1f5c…` | AI BUY_PROPERTY 201호 2,600 — "목표 집을 살 수 있는 돈이 충분합니다." | precheck READY → 구매 201 · 목표 판정 DONE |

**최신 부족액과 후보 (판단 2):** 부족 1,100 · 가능한 도구 = 돈 벌기 · 결과 보고 · 막힘 = 상태 확인(CHECK_REPEATED) · 이동(NO_PLACES) · 집 사기(NO_AFFORDABLE_HOME) · 다른 집 202 · 301 · 302 · 401호 각 5,000 (INSUFFICIENT_FUNDS).

## 4. 실제 실행 결과 (격리 서버 기록 `isolated-db-evidence.json`)

| | 값 |
|---|---|
| AI 행동 | fishing DONE (판단 2, 9마리) · ai_buy_home DONE (판단 5) — 판단 1 · 3 의 AI 행동 **0** |
| 원장 | `FISH_COLLECTION_REWARD` 18건 +2,806 (AI 낚시 + 규칙 낚시) · `GAME_REWARD` +377 (규칙 생활) · `PROPERTY_BUY` −2,600 |
| 소유 | 201호 주인 = 격리 신일 · 구매가 2,600 |
| 목표 | `long.home` DONE · progress 1 · 갱신 19:33:51 (구매 직후 실행기가 기존 `GET /api/v1/agent/goals` 를 한 번 불러 서버가 원장으로 판정 · 저장) |
| 실행기 집계 | AI 행동 3 (무효 1 포함) · 모델 호출 5 · 구매 1 · 재계획 1 · `GOAL_DONE` |

## 5. 관리자 타임라인 캡처

`ai-citizen-replan-demo/admin-timeline.png` (전체 `admin-timeline-full.png`) — 격리 관리자 → 에이전트 목록 → 신일 → "AI 판단 타임라인".
위: "저장된 목표 상태 **완료** · 현재 주거용 집 소유 1채 · 목표 완료 · 지금도 사는 집 있음" (저장된 목표와 현재 소유를 따로 보여 줌).
#1 실행 직전 확인 → 판단 무효 → #2 로 다시 판단 / #2 재계획 상자 (2,000 → 2,600 · 부족 500 → 1,100) + 실제 결과 / #3 "AI 대신 규칙 실행 · 폴백 원인 REASON_MISMATCH" / #5 구매 (원장 −2,600 · 사는 집 0 → 1 · 멱등 키 ai-home-5).

## 6. 재현 명령 · 시연 순서

```bash
# 0) 일회용 DB · jar (worker · NPC relay 끔)
docker run -d --rm --name ai-citizen-replan-pg --tmpfs /var/lib/postgresql/data -e POSTGRES_USER=seoulisland -e POSTGRES_PASSWORD=<임시> \
  -e POSTGRES_DB=seoulisland -p 127.0.0.1:55436:5432 postgres:16
java -jar app.jar --server.port=18083 --app.worker.autostart=false --app.npc.relay-autostart=false   # DB_URL · DB_PASSWORD
# 1) 격리 계정: 카드(HOME_OWNER, kangsinil.card.json 복사본 + 시작 위치) 등록 + 가입 · 관리자 역할 · 퀘스트 끄기 · 보유금 1,500
#    목표 기록은 손으로 넣지 않는다 — 실행기가 켜질 때 카드의 HOME_OWNER 로 long.home 을 올린다 (실험 보류 중에도, !2144 수정)
node agents/ai-citizen/experiments/price-scenario.mjs set --container ai-citizen-replan-pg --parcel SONGPA-OFT1-201 --price 2000 --reason "준비" --log price.log
# 2) 서버를 격리 ACTIVE 로 다시 켬
java -jar app.jar … --app.agents.ai-citizen.active.enabled=true --app.agents.ai-citizen.active.player-id=<격리 신일> \
  --app.agents.ai-citizen.active.activities=fishing,sell --app.agents.ai-citizen.active.actions=WORK,BUY_PROPERTY,REPORT_RESULT \
  --app.agents.ai-citizen.active.target-property-id=<201호 id> --app.agents.ai-citizen.active.max-runs=20
# 3) 실행기 (복사본, 신일만)
AI_CITIZEN_MODE=ACTIVE AI_CITIZEN_ACTIVE_ENV=isolated-local AI_CITIZEN_ACTIVE_PLAN=home-purchase AI_CITIZEN_MODEL_TRANSPORT=direct \
AI_CITIZEN_PLAYER_ID=<격리 신일> AI_CITIZEN_TARGET_HOME_ID=<201호 id> AI_CITIZEN_TEST_BARRIER=before-precheck AI_CITIZEN_TEST_BARRIER_DIR=barrier \
AGENT_BASE=http://127.0.0.1:18083 AGENT_ONLY=<격리 로그인> node runner.mjs
# 4) barrier/paused-1.json 이 생기면 (첫 판단 · 부족 500) → 집값 2,600 → 풀기
node agents/ai-citizen/experiments/price-scenario.mjs set --container ai-citizen-replan-pg --parcel SONGPA-OFT1-201 --price 2600 --reason "시연" --log price.log
touch barrier/release-1
# 5) 관리자 화면: BACKEND_PORT=18083 npx vite --port 5179 → /admin/#agent-list → 신일 → AI 판단 타임라인
```

발표 순서 (약 3분):
1. 시작 — 보유금 1,500, 목표 집 2,000, 부족 500, 목표 "진행 중"
2. AI 첫 판단: 낚시 (#1)
3. 실행 직전 집값 2,600 → 실행하지 않고 판단 버림 (#1 서버 검증 줄)
4. 최신 상태로 새 판단: 부족 1,100, 낚시 (#2 재계획 상자) — 같은 행동이어도 이유 숫자가 최신 값
5. 실제 낚시 → 구매 판단이 한 번 이유 검증에 걸려 규칙으로 (#3, 안전장치) → 다음 판단에서 2,600 구매 (#5) → 목표 "완료"

## 7. 실제 검증 · fixture 범위

| 실제 (격리 서버 · 실제 qwen3:8b · 실제 실행기) | 시험 장치 · fixture |
|---|---|
| AI 판단 4 (모델 호출 5) · 재계획 판정 · 이유 검증 폴백 · precheck · 낚시 · 구매 API · 원장 · 소유 · 목표 올리기/판정 · 관리자 화면 | 일회용 DB · 퀘스트 끄기 · 보유금 1,500 · 목표 집 2,000 (도구 준비 기록) · 정지점 · 가격 2,600 (도구, 운영 관리자 가격 기능 아님) |

- 낚시 결과 · 보상 금액 · 폴백 · 구매 시점은 조작하지 않았다. 목표 기록 · 완료도 손으로 넣지 않았다.
- 재계획 뒤 같은 행동(낚시)을 고른 것은 성공 조건이 아니다 — 확인한 것은 "옛 판단 실행 0 · 새 판단이 최신 사실(1,100) · 연결 기록".
- 자동 시험: 재계획 `ai-citizen-home-price-replan.test.mjs` 14개 (6단계) 그대로 · 목표 올리기/판정 시험 (`ai-citizen-runtime-consistency.test.mjs` 2개, `AgentRuntimeConsistencyApiTest.homeGoalCompletesAfterPurchase`).

## 8. 1회차와 고친 것

1회차(18:49~18:59)는 같은 흐름이 PASS 였지만 화면에 "저장된 목표 상태: 기록 없음" 이었다.
원인: 실험 보류(`holdsWallet`) 중에는 큰 결정 루프 `Goals.check()` 가 맨 앞에서 끝나, 돈을 쓰지 않는 목표 나무 올리기 · 서버 판정(`planner.sync`)까지 건너뛰었다. 실험을 처음부터 보류 상태로 켜면 목표가 아예 생기지 않았다.
고침: 보류 중에도 목표 올리기 · 판정은 하고 큰 결정(판단 · 지출)만 쉰다. 그리고 AI 구매로 사는 집이 생기면 실행기가 기존 `GET /api/v1/agent/goals` 를 한 번 불러 서버가 바로 DONE 을 저장한다 (예전에는 15분 주기 또는 재시작 뒤).
운영 신일은 OFF 생활 중에 목표가 이미 있었고 재로그인 때 DONE 이 됐다 — 이 수정과 상관없이 운영 상태는 바꾸지 않았다.

## 9. 정리

격리 실행기 · 서버 · vite · DB 컨테이너 · node_modules 연결을 지웠다. 운영 · 공용 Ollama · 다른 프로세스는 건드리지 않았다.
