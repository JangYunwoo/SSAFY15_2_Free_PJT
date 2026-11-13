# AI 시민 실행 일관성 수정 (운영 구매 검증에서 발견한 세 문제)

- 브랜치: `codex/ai-citizen-runtime-consistency` (worktree `C:\S15-consistency`) · 시작 `73cf3d287` (origin/master)
- 근거: `ai-citizen-experience-home-production.md` 11 · 12절 (결과 문서 Draft !2131, 보존 · 머지 안 함)
- 범위: 코드 수정 · 격리 검증 · Draft MR. 머지 · 배포 · 운영 조회 · 운영 AI 실행 · 신일 자산 변경 없음.

## 1. 문제 A — 대기열 규칙 행동이 지갑 보류를 우회

**원인.** 실험 중 지갑 보류(`ActiveController.holdsWallet`)는 두 곳에만 있었다: 생활 루프의 **즉시 선택**(`Life.next`, `WALLET_PICKS` → 산책)과
큰 결정 루프(`goals.hold`) · 차 거래(`runner.mjs`). 대기열(`Agenda`)에 미리 들어온 할 일은 `Life.next` 의 그 검사를 지나지 않고 바로 `execute` 로 갔다.
운영에서 스토리 오케스트레이터가 넣은 `farming — 스토리 준비: 작물 기르기`(자원 `wallet`)가 씨앗을 샀다 (`FARM_SEED_BUY` −160).

**수정 (두 겹).**

| 위치 | 내용 |
|---|---|
| `agents/core/wallet-guard.mjs` (새) | **실제 지출 요청 직전 공통 검사.** 실행기의 모든 지출 경로(생활 · 대기열 · 큰 결정 · 차 거래 · 상점 · 카지노 · 집)가 같은 `api`(idempotentApi) 를 쓰므로 그 앞에서 지출 요청만 본다. 보류 중 · 지출 · AI 범위 밖 → 네트워크 없이 `423 WALLET_HELD`. 지출 목록은 서버 debit 위치로 고름 (씨앗 · 텃밭 분양 · 카지노 칩/베팅/슬롯 · 차/집/필지/가구/옷/상점 구매 · 집 짓기 · 집 옮기기 · 대출 · 낚싯배, 끝이 `/purchase` `/purchases` `/buy`) |
| AI 범위 | `Life.execute` 가 `task.source === 'ai'` 할 일을 `AsyncLocalStorage`(`runAsAi`) 안에서 실행 → 그 안 요청은 통과 (자기 지갑 잠금으로 승인된 AI 구매를 막지 않음). 같은 시각 다른 비동기 경로(큰 결정 루프)는 범위 밖이라 막힌다 |
| 이미 시작한 거래 | 결과를 모르는 같은 요청(멱등 키 기억에 남은 지문)은 통과 — 같은 키로 결과 확인 · 완료를 막지 않는다 |
| `Life.execute` 앞 | 대기열 할 일이 지갑 할 일(자원 `wallet` 또는 `WALLET_PICKS`)이고 보류 중이면 실행하지 않고 **60초 뒤로** 다시 줄 세움, **30분** 넘게 보류되면 버림 (풀린 뒤 무조건 다시 하지 않고, 계획이 최신 상태로 다시 정한다). 풀린 뒤 실행하면 모듈이 서버를 다시 읽는다 |
| `Agenda.requeue` | `notBefore` 를 줄 수 있게 (기존 호출은 예전처럼 0 — 동작 그대로) |
| `runner.mjs` | 공용 `api` 를 `walletGuardApi` 로 감쌈. `held` = 그 실행기 신일의 `holdsWallet` — 다른 시민 · 운영 전체 구매는 막지 않는다 |

보류가 아니면(실험 밖 일반 생활) 모든 요청 · 할 일이 예전과 같다. 수입(판매 · 수확 · 보상) · 조회 · 정리(퇴장 · 좌석 떠나기)는 지출 목록에 없다.

발견(고치지 않음): 기존 `Life.execute` 의 "지갑 잠금 중이면 30초 뒤" 재줄세우기는 `Agenda.requeue` 가 `notBefore` 를 0 으로 덮어 실제로는 바로였다. 기존 동작이라 그대로 두었다.

## 2. 문제 B — 팔린 집이 판매 중으로 보임

**조사 결과 (정정).** 결과 문서 12절의 "Planner 입력의 판매 상태가 부정확" 은 **틀린 추정**이었다. 집을 사도 `property_parcels.sale_status` 는 바뀌지 않지만,
실행기 Planner 가 쓰는 매물 목록 `GET /api/v1/properties`(`PropertyEconomyService.parcelView`)는 이미 풀리지 않은 `property_instances` 소유로
`SOLD`/`MINE` 을 보여 주고, 구매 API(`PARCEL_SOLD`) · precheck(`PROPERTY_SOLD`)도 소유로 막았다. 3401호 "AVAILABLE" 은 내가 DB 의 `sale_status` 칸을 직접 읽어 본 값이었다.

**실제로 고친 부분.** AI 하네스의 매물 사실 두 곳이 `status` 칸에 저장된 `sale_status` 를 그대로 넣어 "판매 중 + 주인 있음" 을 함께 기록했다:
- `AgentWorldSnapshot.parcelFacts` (precheck 의 `property`)
- `AgentAiCitizenProdRun.property` (운영 구매 단계 허가 · `GET /api/v1/agent/ai-citizen/prod-run`)

→ 새 `AgentParcelStatus.of(saleStatus, owner, player)` (목록 `parcelView` 와 같은 규칙: 주인 있음 → SOLD/MINE, 없음 → AVAILABLE 만 판매 중)로 `status` 를 **실제 상태**로,
저장된 칸은 `saleStatus` 로 따로 남긴다. 판정(`PROPERTY_SOLD` · 허가 거절)은 원래 소유를 먼저 봐서 결과가 바뀌지 않는다 — 기록 · 화면에 보이는 값이 맞아진다.

소비자 영향: precheck 응답의 `property.status` 값이 팔린 집에서 `AVAILABLE` → `SOLD` 로 바뀜 (실행기 `active.mjs` 는 기록용 `check.saleStatus` 로만 씀). 새 칸 `saleStatus` 추가.
매물 목록 · 구매 API · 다른 부동산 화면은 안 바뀜. 운영 매물 · 소유 기록 · `sale_status` 는 고치지 않는다.
참고(안 고침): `AgentBoard` · `AgentPopulationController` 의 "가장 싼 판매 중 집" 통계는 `sale_status` 만 본다 (팔린 집이 섞일 수 있음 — 표시용 통계).

## 3. 문제 C — 경험 조회 통계가 판단 기록에 없음

**원인.** 실행기가 `scanRows · scanCapped` 를 기록에 넣었지만 서버 정리기(`AgentShadowRecord.experience`)가 모르는 칸이라 버렸다. 또 `scan.rows` 는 고른 항목이 있을 때만 계산돼 0건이면 알 수 없었다.

**수정 — 칸과 뜻.**

| 칸 (판단 기록 `evidence.shadow.experience`) | 뜻 |
|---|---|
| `windowHours` | 요청한 조회 기간 (시간) |
| `serverFinished` | 그 기간 안 **끝난(DONE · FAILED) 행동 수** — 서버가 2,000 까지 센 값 (DB 내부 스캔 행 수가 아님) |
| `serverReturned` | 서버가 돌려준 경험 후보 수 |
| `fetched` | 실행기가 받아 쓴 수 (중복 actionKey · 진행 중 · 기간 밖 · 다른 계정 제외) |
| `relevant` | 관련성 필터(점수 > 0) · 같은 실패 묶기 뒤 후보 수 |
| `provided` · `chars` | 최종 모델 입력 건수 · 글자 수 (기존) |
| `capped` · `limitReached` | 2,000 상한 도달 · 응답 건수 상한 도달 |

- 서버 응답 `GET /api/v1/agent/experiences` 에 `stats { windowHours, windowFrom, windowTo, finishedInWindow, finishedCap, capped, returned, limit, limitReached }` 추가 (끝난 행동 수는 따로 `count(*) … LIMIT 2000`, 0건이어도 정확). 예전 `scan` 칸은 호환으로 유지.
- 통계가 없으면(예전 기록 · 예전 서버 · 조회 실패) **null = 기록 없음** (0 으로 채우지 않음). 조회 실패 · 다른 계정 응답은 실행기 값도 null.
- 실패 · 폴백 판단(모델 실패 · NO_VALID_ACTION)에도 같은 칸이 붙는다 (기록은 판단 뒤에 만들고, 기록 실패가 행동을 다시 실행하지 않음 — 기존).
- 기록 버전 `ai-citizen-experience-v1` 그대로 (칸 추가만). 입력 · 프롬프트 · 후보 정책 변화 없음 → 모델 회귀 평가 다시 안 함.

## 4. 변경 파일

`agents/core/wallet-guard.mjs`(새) · `agents/life.mjs` · `agents/scheduler.mjs` · `agents/runner.mjs` · `agents/ai-citizen/experience.mjs` ·
`agents/ai-citizen/experiments/runtime-consistency-isolated.mjs`(새, 격리 재현) ·
`backend/…/agent/AgentParcelStatus.java`(새) · `AgentWorldSnapshot.java` · `AgentAiCitizenProdRun.java` · `AgentExperience.java` · `AgentShadowRecord.java` ·
테스트 `agents/test/ai-citizen-runtime-consistency.test.mjs`(새) · `ai-citizen-experience.test.mjs` · `AgentRuntimeConsistencyApiTest.java`(새) · `AgentShadowRecordExperienceTest.java`.
DB 마이그레이션 없음. 다른 터미널 기능(낚싯대 · 이동 · 차량 · 따라가기) 파일 안 고침.

## 5. 테스트

| 묶음 | 결과 |
|---|---|
| agents 전체 | 723/724 — 실패 1 은 casino "예전 호출 … 7일에 한 번" (기준 `73cf3d287` 에서도 3번 중 1번 실패, 시간 의존 · 무관) |
| 새 실행기 시험 13개 | A: 지출 목록 · 보류 423 · AI 범위 통과(같은 시각 다른 경로는 막힘) · 시작한 거래 같은 키 · 다른 시민 무관 · 대기열 60초 보류 · 30분 버림 · 풀린 뒤 실행 · 비지갑 · 일반 생활 · requeue 호환 / B: SOLD · MINE · 판매 안 함 · 상태 모름 후보 아님 / C: 통계 계산 · null · 계정 분리 |
| 백엔드 선택기 (`agent.*`) | 283 중 1 실패(`AgentShadowRecordExperienceTest` 키 목록 — 새 통계 칸 반영해 고침) → 다시 2/2 · 새 `AgentRuntimeConsistencyApiTest` 5/5 (상태 규칙 · 후보 본 뒤 남이 삼 → 목록 SOLD · precheck PROPERTY_SOLD · 허가 상태 SOLD · 구매 PARCEL_SOLD 무결제 · expectedPrice PRICE_CHANGED · 판매 중 아님 · 통계 · 기록 null) |

## 6. 격리 검증 (일회용 postgres :55435 + 이 브랜치 jar :18082, `isolated.json`)

| | 결과 |
|---|---|
| A | 보류 중 대기열 `farming`(스토리 준비) 실행 0 · 줄에 남음 · 씨앗 요청 423 `WALLET_HELD` · **서버로 나간 지출 요청 0** · DB `FARM_SEED_BUY` 0 / 같은 보류 중 AI 범위 집 구매 201 |
| B | 202호(2회차 302호): 처음 precheck READY → 다른 주민 구매 201 → 목록 `SOLD` · precheck `BLOCKED PROPERTY_SOLD` (status SOLD · saleStatus AVAILABLE · owner OTHER) · Planner 구매 후보 아님 · 늦은 구매 409 `PARCEL_SOLD` |
| C | 실제 qwen3:8b 한 번 (Shadow, 다른 격리 시민): 판단 1 기록 `windowHours 24 · serverFinished 5 · serverReturned 5 · fetched 5 · relevant 4 · provided 4 · chars 444 · capped false` — DB 에 저장 확인. API `stats` 같은 값 |

C 는 처음에 신일 계정으로 했다가, A 의 AI 범위 구매로 이미 집이 생겨(목표 완료) Shadow 가 판단을 하지 않아 다른 격리 시민으로 다시 했다 (목표 완료 시 판단 안 함 = 정상 동작).
격리 서버 · DB 는 끝나고 지움.

## 7. 남은 한계

- 지출 목록은 서버 debit 위치를 보고 만든 목록이다. 새 지출 API 가 생기면 목록(또는 `/purchase` 같은 이름)에 맞아야 막힌다.
- AI 범위는 "AI 할 일 실행 중 같은 비동기 흐름" 이다. AI 할 일이 일부러 띄운 별도 타이머 작업도 범위 안으로 본다.
- 보류된 대기열 할 일은 30분 뒤 버린다 — 스토리 준비가 다시 필요하면 오케스트레이터가 다시 넣는다.
- 운영에서는 검증하지 않았다 (이번 범위 밖).

## 8. 판정

**PASS (모의 · 격리)** — 세 문제 모두 결정적 시험 · 격리 재현으로 확인. 운영 미검증 · 배포 안 함.

## 9. 추가 확인 (지출 보류 한계 두 개) — 2026-11-12

| 한계 | 확인 | 처리 |
|---|---|---|
| AI 작업 중이라는 이유만으로 다른 규칙 지출이 통과? | 다른 비동기 경로(큰 결정 · 차 거래)는 AI 범위 밖이라 원래 막힘. 단 **AI 할 일 안에서 시작된 작업이 할 일이 끝난 뒤 남아** 지출하면 범위 표시가 남아 통과할 수 있었다 (실제 우회 가능) | AI 범위를 **지금 실행 중인 그 AI 할 일(task)** 에 묶음 (`walletGuardApi({ aiTask })`, `runAsAi({ task })`). 끝난 할 일 · 다른 할 일의 범위로는 지출 못 함 + 회귀 시험 |
| "지갑 잠김 시 30초 뒤 재시도" 가 즉시 반복? | `Agenda.requeue` 가 notBefore 를 0 으로 덮어, 실제로는 쉬는 3~8초마다 다시 시도 (네트워크 요청 없는 로컬 반복 — 폭주는 아님) | 실제 30초 뒤로 (`requeue(task, null, { notBefore })`) + 회귀 시험 (29초까지 안 꺼냄 · 그 사이 요청 0) |

agents 726/726. 집값 상승 재계획 격리 시연: `ai-citizen-replan-demo.md` (PASS).
