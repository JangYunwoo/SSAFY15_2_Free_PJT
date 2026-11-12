# 시연: 집값 상승 → 기존 판단 무효 → 최신 상태로 재판단 → 실제 실행 (격리)

- 브랜치 `codex/ai-citizen-runtime-consistency` (Draft !2144) · 2026-11-12 18:49~18:59 KST
- **전부 격리**: 일회용 postgres(`ai-citizen-replan-pg`, 127.0.0.1:55436, tmpfs) + 이 브랜치 jar(:18083, ACTIVE 는 격리 설정으로만) + 실행기 복사본 + 로컬 qwen3:8b. 운영 신일 · 운영 DB 와 무관 (격리 계정 `shinilreplan`, 표시 이름 신일).
- 기존 6단계 도구 재사용: `agents/ai-citizen/experiments/price-scenario.mjs` (격리 컨테이너만 허용) · 실행기 시험 정지점 `before-precheck` · `home-purchase` 계획 · 재계획(`invalidate` · `replan.fromDecisionId`).

## 1. 한 줄 요약

보유금 1,500 · 목표 집 2,000 (부족 500) 으로 AI 가 낚시를 골랐는데, **실행 직전 집값이 2,600 으로 올라** 그 판단을 버리고, 최신 상태(부족 1,100)로 다시 판단해 **실제 낚시**를 했다. 그 뒤 돈이 모여 새 가격 2,600 으로 집을 샀다.

## 2. 변경 전후 Snapshot 요약

| 시점 | 보유금 | 목표 집 (송파 별빛오피스텔 201호) | 부족액 | 물고기 | 사는 집 |
|---|---|---|---|---|---|
| 시작 (판단 1) | 1,500 | 2,000 AVAILABLE (가격 버전 62) | **500** | 0 | 0 |
| 가격 변경 직후 (판단 2) | 1,500 | **2,600** AVAILABLE (가격 버전 63) | **1,100** | 0 | 0 |
| 낚시 뒤 (판단 4) | 2,697 | 2,600 | 0 | 15 | 0 |
| 구매 뒤 | 97 | 주인 = 신일 · 구매가 2,600 | — | 15 | **1** |

## 3. 첫 판단 → 새 판단 연결

| 판단 | 시각 (KST) | 묶음(correlation) | AI 선택 · 이유 | 결과 |
|---|---|---|---|---|
| **1** | 18:50:58 | `514c9755…` | WORK 낚시 — "보유금이 1500으로 목표 집까지 부족한 돈 500" | 정지점에서 멈춤 → 도구가 집값 2,000 → 2,600 (18:51:09) → **무효** `PRICE_CHANGED (201호 price 2000→2600) — 실행하지 않고 최신 상태로 다시 판단` · 행동 0 |
| **2** | 18:51:25 | `514c9755…` (같은 선택 안 재계획) | WORK 낚시 — "목표 집까지 부족한 돈은 1100으로 돈을 벌어야 한다" | `replan: fromDecisionId 1 · cause PRICE_CHANGED · shortfall 500 → 1100` · precheck READY → **실제 낚시** |
| 4 | 18:58:17 | `c7733ae6…` (다음 판단) | BUY_PROPERTY 201호 2,600 — "목표 집을 살 수 있는 돈이 충분합니다." | precheck READY (가격 2,600 · 가격 버전 63) → 구매 201 |

(판단 3 · 5 는 서버 규칙 생활 기록 — AI 아님)

**최신 부족액과 후보 (판단 2):** 부족 1,100 · 가능한 도구 = 돈 벌기 · 결과 보고 · 막힘 = 상태 확인(CHECK_REPEATED) · 이동(NO_PLACES) · 집 사기(NO_AFFORDABLE_HOME) · 다른 집 202 · 301 · 302 · 401호 각 5,000 (INSUFFICIENT_FUNDS).

## 4. 실제 실행 결과 (격리 서버 기록)

| | 값 |
|---|---|
| AI 행동 | fishing DONE (판단 2, 18:51:25~18:56:35) · ai_buy_home DONE (판단 4, 18:58:17) — 판단 1 의 행동 **0** |
| 원장 | `FISH_COLLECTION_REWARD` 15건 +1,197 · `PROPERTY_BUY` 1건 −2,600 → 1,500 → 2,697 → 97 |
| 가격 이력 | 5,000 → 2,000 (18:50:13 준비) → 2,600 (18:51:08 시나리오) |
| 소유 | 201호 주인 = 격리 신일 · 구매가 2,600 |
| 실행기 집계 | AI 행동 3 (무효 1 포함) · 모델 호출 4 · 구매 1 · 재계획 1 · `GOAL_DONE` |

## 5. 관리자 타임라인 캡처

`ai-citizen-replan-demo/admin-timeline.png` (전체 화면 `admin-timeline-full.png`) — 격리 서버의 관리자 화면 → 에이전트 목록 → 신일 → "AI 판단 타임라인".
#1 "실행 직전 확인: 집값이 판단 때와 달라짐 (PRICE_CHANGED) → 판단 무효 · 이 판단 다음: 판단 #2 로 다시 판단함",
#2 재계획 상자 "201호 집값 2,000 → 2,600 · 목표 집값 2,000 → 2,600 · 부족액 500 → 1,100" + 실제 결과 (도감 보상 +1,197 · 15마리),
#4 구매 (원장 −2,600 · 사는 집 0 → 1 · 멱등 키 ai-home-4).
화면 위 "저장된 목표 상태: 기록 없음" 은 이 격리 DB 에 목표 행을 만들지 않았기 때문 (사는 집 1 · 목표 집 소유는 그대로 보임).

## 6. 재현 명령 · 시연 순서

```bash
# 0) 준비: 일회용 DB · jar (worker · NPC relay 끔)
docker run -d --rm --name ai-citizen-replan-pg --tmpfs /var/lib/postgresql/data -e POSTGRES_USER=seoulisland -e POSTGRES_PASSWORD=<임시> \
  -e POSTGRES_DB=seoulisland -p 127.0.0.1:55436:5432 postgres:16
java -jar app.jar --server.port=18083 --app.worker.autostart=false --app.npc.relay-autostart=false   # DB_URL · DB_PASSWORD 환경변수
# 1) 격리 계정 (카드 등록 + 가입) · 관리자 역할 · 퀘스트 끄기 · 보유금 1,500 · 목표 집 2,000
node agents/ai-citizen/experiments/price-scenario.mjs set --container ai-citizen-replan-pg --parcel SONGPA-OFT1-201 --price 2000 --reason "준비" --log price.log
# 2) 서버를 격리 ACTIVE 로 다시 켬
java -jar app.jar … --app.agents.ai-citizen.active.enabled=true --app.agents.ai-citizen.active.player-id=<격리 신일> \
  --app.agents.ai-citizen.active.activities=fishing,sell --app.agents.ai-citizen.active.actions=WORK,BUY_PROPERTY,REPORT_RESULT \
  --app.agents.ai-citizen.active.target-property-id=<201호 id> --app.agents.ai-citizen.active.max-runs=20
# 3) 실행기 (복사본, 신일만)
AI_CITIZEN_MODE=ACTIVE AI_CITIZEN_ACTIVE_ENV=isolated-local AI_CITIZEN_ACTIVE_PLAN=home-purchase AI_CITIZEN_MODEL_TRANSPORT=direct \
AI_CITIZEN_PLAYER_ID=<격리 신일> AI_CITIZEN_TARGET_HOME_ID=<201호 id> AI_CITIZEN_TEST_BARRIER=before-precheck AI_CITIZEN_TEST_BARRIER_DIR=barrier \
AGENT_BASE=http://127.0.0.1:18083 AGENT_ONLY=<격리 로그인> node runner.mjs
# 4) barrier/paused-1.json 이 생기면 (첫 판단 · 부족 500)
node agents/ai-citizen/experiments/price-scenario.mjs set --container ai-citizen-replan-pg --parcel SONGPA-OFT1-201 --price 2600 --reason "시연" --log price.log
touch barrier/release-1
# 5) 관리자 화면: BACKEND_PORT=18083 npx vite --port 5179 → /admin/#agent-list → 신일 → AI 판단 타임라인
```

발표 순서 (약 3분):
1. 시작 상태 — 보유금 1,500, 목표 집 2,000, 부족 500 (§2 첫 줄)
2. AI 첫 판단: 낚시 (타임라인 #1)
3. 실행 직전 집값 2,600 으로 오름 → 실행하지 않고 판단 버림 (#1 서버 검증 줄)
4. 최신 상태로 새 판단: 부족 1,100, 다시 낚시 (#2 재계획 상자) — 같은 행동을 골랐지만 이유 숫자가 최신 값
5. 실제 낚시 15마리 · +1,197 (#2 결과) → 다음 판단에서 새 가격 2,600 으로 구매 (#4)

## 7. 실제 검증 · fixture 범위

| 실제 (격리 서버 · 실제 qwen3:8b · 실제 실행기) | 시험 장치 · fixture |
|---|---|
| AI 판단 4번(모델 호출 4) · 재계획 판정 · precheck · 낚시 · 구매 API · 원장 · 소유 · 관리자 화면 | 일회용 DB · 퀘스트 끄기 · 보유금 1,500 맞추기 · 목표 집 2,000 맞추기(도구 준비 기록) · 정지점(정해진 순간 멈춤) · 가격 2,600 (도구, 운영 관리자 가격 기능 아님) |

- 낚시 결과 · 도감 보상 금액 · 구매 시점은 조작하지 않았다 (보상이 커서 다음 판단에 바로 살 수 있게 됐다).
- 재계획 뒤 같은 행동(낚시)을 고른 것은 성공 조건이 아니다 — 확인한 것은 "옛 판단을 실행하지 않음 · 새 판단이 최신 사실(1,100)을 씀 · 연결 기록".
- 재계획 자동 시험(`ai-citizen-home-price-replan.test.mjs` 14개, 6단계)은 그대로 통과.

## 8. 정리

격리 실행기 · 서버 · vite · DB 컨테이너 · 이 작업의 node_modules 연결을 지웠다. 운영 · 공용 Ollama · 다른 프로세스는 건드리지 않았다.
