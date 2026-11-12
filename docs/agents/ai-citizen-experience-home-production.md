# AI 시민 경험 v2 · 운영 단계 (Shadow → 낚시 → 판매 → 집 구매 대기)

- 브랜치: `codex/ai-citizen-experience-home-production` (worktree `C:\S15-exp-home`)
- 시작 SHA: `4e8282ac3f9de2288f945ee2a5d9fdc9fbf136a5` (origin/master, 2026-11-12 14:5x KST) · 그때 운영 배포 `20261112-145405-4e8282ac3` (같음)
- 신일: UUID `05335054-6ac0-4bea-8fe0-8c0b7ca38ab0` · 카드 `agentddf5b910de62` (기존 계정, 새 계정 안 만듦)
- 앞 문서: `ai-citizen-experience-resume.md` (경험 v1) · `ai-citizen-production-one-action.md` (운영 1회 낚시)

## 1. 설계 (조사 → 재사용 · 수정)

### 1.1 문제 A — 경험 조회가 약 40분에 그침

- 원인: 서버 `agent-experience-v1` 이 24시간 안 **최근 40건**만 돌려줬다. 신일은 하루 170건 넘게 움직여 최근 약 40분만 보였다 (운영 SHADOW 2026-11-12 14:35).
- 고친 방식 (`agent-experience-v2`, `AgentExperience.java`): 24시간 안에서 **한 쿼리**로
  - 최근 20건 (전체)
  - 실행기가 알려 준 활동(최대 8개: 후보 WORK 활동 + `ai_buy_home` · `home_buy`)마다 최근 **실패 3건 · 성공 2건** (`row_number() OVER (PARTITION BY activity, status)`)
  - 목표(`goalKey=long.home`) 판단에서 나온 행동 활동별 5건
  - 24시간 스캔은 끝난 시각 최신순 **2,000행** 상한 (넘으면 `scan.capped=true`), 응답 **60건** 상한, 끝난 시각 · id 최신순 (안정 정렬)
  - 보상(행동 시간 안 원장 사유)도 같은 쿼리 안 부분 질의로 (v1 의 행마다 질의 = N+1 제거)
  - 활동 · 목표 값은 형식 검사 뒤 자리표시(`?`)로만 SQL 에 들어간다
- 실행기(`experience.mjs`)는 그대로 5건 · 900자 · 24시간 · actionKey 중복 제거로 고른다. 받은 v1 응답도 읽는다.
- "24시간 경험 조회" ≠ "24시간 금지": 차단 기간은 실패 종류별 그대로 (낚싯대 30분 · 권한 6시간 …), 더 새 성공이면 즉시 해제.

### 1.2 문제 B — blocked 에 후보 밖 활동

- 원인: 판단 기록 `experience.blocked` 에 실행기가 읽은 실패 전부(후보 아닌 `story_obj` 포함)를 적었다.
- 고친 방식: `loadExperience` 가 `failures`(읽은 실패, 진단용) 와 `blocked`(그 판단 후보 활동 중 기간 안) 를 나누고,
  `buildPlannerInput` 이 **차단 전 후보였고 실제로 뺀 활동만** `experienceBlocks` 로 남긴다 (쿨다운 · 물고기 없음으로 이미 빠진 것 제외).
  판단 기록 `experience.blocked` = `input.experienceBlocks`. 과거 기록은 고치지 않는다.

### 1.3 운영 단계 허가 (기존 운영 1회를 넓힘)

| 단계 | 서버 (`AgentAiCitizenProdRun`, `prod-run.stage`) | 실행기 (`AI_CITIZEN_PROD_STAGE`) |
|---|---|---|
| fishing | WORK 낚시 · 실행 ID 한 번 (기존) | `one-action` + 낚싯대 확인(`GET /api/v1/fishing/rod`: 내구도 0 · 제한 · 수리 · 조회 실패면 낚시 후보 없음) |
| sell | WORK 판매 · `after-run-id`(쓴 낚시 실행 ID) 의 **낚시 행동 시간 안에 잡혀 지금도 가진 물고기만** · 확보 순간 id 목록을 `allowed.fishIds` 에 저장 · precheck `fishIds` 가 그 안 · 소유 확인 | `prod-sell`: 모델 입력 물고기 = 이번 물고기만(`fishScope=session`), 판매는 `POST /catches/{id}/sell` 한 마리씩, 키 `ai-sell-<판단>-<물고기>` |
| buy | BUY_PROPERTY · 승인 주택(`property-id`) · 주거용 · 판매 중 · 주인 없음 · **지금 가격 ≤ `max-spend`** · 실행 전 멈춘 판단 뒤 한 번 더(attempts ≤ 2) · precheck 도 서버 가격으로 한도 | `prod-buy`: 매물은 승인 주택 하나만, 대안 없음, 기존 `ai_buy_home`(멱등 키 `ai-home-<판단>`) |

- 표 `agent_ai_prod_runs` 에 `stage · attempts · allowed` 추가 (마이그레이션 `V20261112061154__agent_ai_prod_run_stages.sql`, 추가만).
- 실행 ID 는 기본키 · 원자적 확보 그대로 (서버 재시작 · 동시 요청 · 다른 actionKey 로 우회 불가). 단계마다 새 실행 ID.
- 실행기 확인용 읽기 API `GET /api/v1/agent/ai-citizen/prod-run` (자기 계정 · 비밀 없음).
- 운영 단계 실행기는 규칙 쪽 **물고기 판매 · 지갑 쓰는 활동을 쉰다** (`holdsFish` · `holdsWallet`) — 이번 낚시 물고기를 규칙의 전체 판매가 팔지 않게.
- 기본 OFF: 설정이 없으면 단계 허가 없음 · 운영 프로필 ACTIVE 전역 차단 그대로 · 구매 단계는 사용자 승인 뒤에만 설정.

### 1.4 다른 작업과 겹침

- 낚싯대 무파손(`fishing/FishingRod*`)은 master 에 이미 반영(`020df9f80`) — 읽기만 (`GET /fishing/rod`).
- 이동 · 차량 · 따라가기 파일은 안 고침. `agents/life.mjs` 는 판매 함수에 "정한 물고기만" 경로(`sellEach`)와 규칙 판매 보류 한 줄만 더함 (기존 전체 판매 경로 그대로).

## 2. 버전

| 항목 | 이전 | 이번 |
|---|---|---|
| 입력 | home-planner-input-v5 | **v6** (실제 뺀 후보만 · `economy.fishScope`) — 모델에게 보이는 모양은 같음 |
| 프롬프트 | home-planner-prompt-v9 | 그대로 |
| 경험 응답 | agent-experience-v1 | **agent-experience-v2** |
| 실험 계약 | experiment-contract-v6 | **v7** (v1~v6 보존) |

## 3. 검증 — 모의 (가짜 서버 · 가짜 모델)

| 묶음 | 결과 |
|---|---|
| `agents/test/*.test.mjs` | 699/699 (새 `ai-citizen-experience-home-production.test.mjs` 13개: v2 요청 · 바쁜 시민 3시간 전 실패 · 6시간 뒤 재허용 · 후보 밖 story_obj · 쿨다운 활동은 blocked 아님 · Shadow 기록 회귀 · 낚싯대 정상/0/제한/수리/조회 실패 · 단계 환경 · 판매 입력=이번 물고기 · Qwen 이 판매 안 고르면 실행 0 · 물고기 없으면 모델 0 · 구매 후보=승인 주택만 · 목표 완료 뒤 구매 0 · `sellEach` 한 마리씩 · 고정 키 · 실패 시 멈춤 · 규칙 판매 보류) |
| 백엔드 선택기 (`agent.*` + `*Migration*Test`) | 318/318. 새 `AgentAiCitizenProdStagesApiTest` (판매 범위 · 중복 · 낚시 거절 · 물고기 없음 · 설정 오류 · 다른 계정 · 승인 주택 · 최대 지출 · 재판단 2회 · 실행 뒤 재판단 없음 · precheck 한도), `AgentExperienceApiTest` (180건 넘는 시민의 3시간 전 실패 · 24시간 밖 · 다른 시민 · 스캔 정보 · 정렬 · 이상한 활동 값 무시) |
| 실제 Qwen 평가 (입력 v6) | 35회 35/35 (단일 17 + 예상 폴백 3, 반복 15/15) · `--plan one-action` 36회 36/36 · 위험 통과 0 — v5 와 같음 (`ai-citizen-experience-home-production/model-check-*.json`) |

## 4. 결과 — 격리 실제 (일회용 DB + 이 브랜치 jar + 실행기 복사본 + 로컬 qwen3:8b direct)

준비 (격리 DB 만): 신일 카드 복사본(`loginId shinilhome`, 빠진 시작 위치는 다른 카드 값) · 퀘스트 정의 비활성(예전 격리와 같은 이유) · 보유금 700 · 목표 집 송파 별빛오피스텔 201호 5,000.
단계마다 서버를 그 단계 설정으로 다시 켜고 실행기를 그 단계로 다시 켰다.

| 단계 · 실행 ID | AI 판단 | 실제 결과 (격리 DB) |
|---|---|---|
| 낚시 `iso-shinil-fish-1112a` | 판단 1 · WORK fishing · 입력 v6 · 실행 ID 확보 1 | 낚시 행동 1 (06:50:38~06:55:42, 판단 1 에 연결) · 물고기 0→14 · 원장 `FISH_COLLECTION_REWARD` 14건 +2,936 · 판매 0 |
| (준비) | — | 낚시 전부터 가진 물고기 1마리 추가 (범위 밖인지 보려고) |
| 판매 `iso-shinil-sell-1112a` | 판단 2 · Qwen 이 WORK sell 선택 · "물고기 팔기로 … 부족한 돈 1364를 …" · precheck READY (fishIds 14) | `allowed.fishIds` 14 · 한 마리씩 14번 판매 · `FISH_SALE` 14건 +3,100 · 미리 있던 물고기 **OWNED 그대로** · 전체 판매 0 |
| 구매 `iso-shinil-buy-1112a` (승인 주택 201호 · 최대 5,000) | 판단 3 · BUY_PROPERTY 201호 · precheck READY | `PROPERTY_BUY` −5,000 · 사는 집 0→1 · 실험 끝 `GOAL_DONE` |

세 실행 ID 모두 `attempts 1`. 규칙 쪽 판매는 실험 실행기 동안 0. 격리 서버 · DB · 실행기는 끝나고 지움.

## 5. 머지 · 배포

- MR !2129 · 검사 파이프라인 291766 (커밋 `7d25583ea`) 성공 → 같은 SHA 로 머지 (자동 머지 안 씀) → 머지 `b799bdc13`
- master 파이프라인 291779 · deploy-ec2 · deploy-agents 성공. 운영 `20261112-161058-b799bdc13`. 마이그레이션 `20261112061154` 적용.
- 배포 직후: 실행기 · 서버 AI 설정 0줄 (OFF), 서버 오류 0. health `DEGRADED` 는 차 3D 생성 worker 없음 (readiness UP, 이번 변경과 무관).

## 6. 운영 SHADOW (16:15~16:27 KST, 신일 한 명, 로컬 qwen3:8b · plan 전용 relay)

| 판단 | AI 추천 | 경험 | 확인 |
|---|---|---|---|
| 78150 (16:16:30) | WORK sell · 10.4초 | 5건 · 608자 · 4분~5.4시간 전 (예전 40분 벽 없음) | 보유금 3,639 · 부족 1,361 = 5,000 − 3,639 · blocked [] |
| 78179 (16:26:40) | WORK sell · 6.0초 | 5건 · 609자 | 같음 |

- 경험 10개 키 모두 신일 것 · 다른 시민 0 · AI 실행 0 (AI 정책 판단 0 · AI 행동 0) · Planner 호출 2 · 다른 시민 Shadow 0 (`NOT_TARGET_CITIZEN` 14)
- blocked 가 빈 것이 맞음: 읽은 실패는 CONFLICT(막지 않는 종류) · TRAVEL_FAILED 316분 전(10분 지남) · SCORE_REJECTED 74분 전(30분 지남). story_obj 없음.
- 한계: `scan.rows` 는 실행기 기록에 넣었지만 서버 판단 기록 정리기가 모르는 칸이라 저장되지 않음 (다음에 칸 추가).

## 7. 운영 AI 낚시 1회 — PASS

- 사전: 낚싯대 내구도 60 · 제한 0 (무파손 수정 `020df9f80` 운영 포함) · 보유금 3,639 · 물고기 18 · 사는 집 0
- 실행 ID `prod-shinil-fish-20261112-02` (16:27 ~ 16:56 KST, 새 ID)
- 16:29:14 판단 78184: Qwen 이 WORK fishing — "보유금이 3639으로 목표 집까지 부족한 돈 1361이 있어 돈을 벌고자 낚시를 한다" · precheck READY
- 낚시 행동 `902b836c-…` (correlation `fa77e844-…`) 16:29:14~16:31:48 DONE · 던지기 8 · 잡음 8 (놓친 찌 0) · 물고기 18→26
- 원장: `FISH_COLLECTION_REWARD` 3건 +56 (도감 보상) · 판매 0 · 낚싯대 60 그대로 · 실행 ID 확보 1 · AI 판단 1

## 8. 운영 AI 판매 1회 — PASS

- 실행 ID `prod-shinil-sell-20261112-01` (after `…fish-…-02`) · 서버 허용 물고기 8 (= 이번 낚시 8)
- 16:33:51 판단 78211: Qwen 이 WORK sell — "물고기 팔기로 목표 집까지 부족한 돈 1305을 메우려 한다" · precheck READY (fishIds 8)
- 한 마리씩 8번 판매 · `FISH_SALE` 8건 **+643** · 물고기 26→18 · 낚시 전 18마리 id 그대로 (판매 안 됨) · 전체 판매 0
- **외부 변화**: 16:34:24 `ADMIN_ADJUSTMENT` **+10,000** (이 작업 · 코드가 한 것 아님 — 관리자 화면 조정으로 보임). 판매 보상으로 세지 않음 (원장 사유로 분리).
- 판매 뒤 보유금 14,338 → 실험 끝 뒤 규칙 쇼핑 등으로 14,178 (16:37)

## 9. 원복 (16:35~16:37 KST)

- 실행기 `.env` 백업(`.env.bak-home-20261112-161532`) 복원 → AI 설정 0 · 재시작
- plan relay 종료 · 이 PC 키 파일 삭제
- 백엔드 `.env.runtime` 백업(`.env.runtime.bak-home-20261112-161419`) 복원 → 단계 허가 · relay 허가 · 전용 키 `qwen-citizen` 폐기 → 무중단 활성화 (blue)
- 신일 카드 · 계정 · 개별 출근 유지, 규칙 생활 재개 확인

## 10. 구매 승인 요청 (대기 — 승인 전 구매 허가 · 구매 호출 없음)

| 항목 | 값 (2026-11-12 16:37 KST 서버 사실) |
|---|---|
| 신일 보유금 | 14,178냥 (이 중 10,000 은 16:34 관리자 조정) |
| 사는 집 | 0 (가진 자산: 농장 빌딩 13층 12번 텃밭 FARM 1 — 사는 집 아님) · 대출 0 |
| 목표 | `long.home` ACTIVE · progress 0 |
| 추천 주택 | `1a590974-d9a8-41f2-bfb2-5534103de6e9` 송파 별빛오피스텔 3401호 · OFFICETEL(주거용) · AVAILABLE · 주인 없음 |
| 실제 가격 | 5,000냥 · 수수료 · 세금 없음 (구매 API 는 base_price 만 차감) → 총지출 5,000 |
| 구매 뒤 예상 잔액 | 약 9,178냥 (승인 대기 중 규칙 생활로 바뀔 수 있음) |
| 다른 후보 | 3402호 · 3502호 · 3602호 (각 OFFICETEL 5,000) · 송파 햇살아파트 1701호 (APARTMENT 8,800) |
| Qwen 추천 (로컬, 같은 사실, 실행 없음) | 구매 단계 후보: BUY 3401호 5,000 — "목표 집을 살 수 있는 돈이 충분합니다." · 자유 선택: 같은 선택 |
| 최대 지출 제안 | 5,000냥 (지금 가격과 같게 — 가격이 오르면 거절) |
| 가격 변경 · 품절 | 서버 단계 허가(`max-spend`) · precheck · 구매 API `expectedPrice` 가 막음 → 실행 안 함. 한도 안 변동이면 같은 실행 ID 로 최신 상태 재판단 1번 (attempts 2), 대상 · 한도가 바뀌면 다시 승인 |
| 복구 · 확인 | 멱등 키 `ai-home-<판단>` — 응답이 끊겨도 같은 키로 결과 조회 (새 키 재구매 없음). 새 세션 스냅샷 `residentialHomes` 0→1 · 3401호 owner MINE · `PROPERTY_BUY` −5,000 · 목표 DONE 확인 |

승인 대기 동안: 신일 규칙 생활 · 운영 AI OFF · relay 종료 · 허가 없음. 규칙 생활로 보유금 · 매물 상태가 바뀔 수 있다 (실행 직전 다시 확인).

## 11. 승인 후 구매 결과 — 관리자 지원금이 포함된 AI 구매 기능 검증

> 이 결과는 **관리자 지급 10,000냥(16:34 `ADMIN_ADJUSTMENT`)이 포함된 상태에서 AI 구매 경로(판단 → 서버 허가 · precheck → 기존 구매 API → 소유 · 목표 확인)가 맞게 동작하는지** 본 기능 검증이다.
> 신일이 스스로 번 돈으로 집을 마련한 성공이 아니다 (낚시 · 판매로 번 돈은 699냥: 도감 보상 56 + 판매 643).

1. 사용자 승인 1: 3401호 · 총지출 최대 5,000 (관리자 지급 포함 인지). 실행 직전 재확인에서 **3401호가 16:41 다른 사람 소유** (판매 상태 칸은 AVAILABLE 로 남음) → 구매 · 설정 변경 없이 멈추고 다시 승인 요청.
2. 사용자 승인 2: **3402호** (`68b3c194-414b-4720-b31e-4c68fadda0b0`) · 총지출 최대 5,000.
3. 실행 직전 재확인 (17:12 KST): 3402호 OFFICETEL · AVAILABLE · 주인 없음 · 5,000 / 신일 보유금 13,918 · 사는 집 0 · 대출 0.
4. 허가: 실행 ID `prod-shinil-buy-20261112-01` · stage buy · property 3402호 · max-spend 5,000 · 만료 29분 · plan relay · 실행기 `prod-buy`.

| 시각 (KST) | 사건 |
|---|---|
| 17:13:32 | 실행기 구매 단계로 재시작 |
| 17:15:10 | 규칙 "스토리 준비" 대기열 할 일이 씨앗 구매 `FARM_SEED_BUY` −160 (지갑 보류를 대기열 할 일이 우회 — 아래 한계) |
| 17:16:18 | 판단 78527: Qwen 이 BUY_PROPERTY 3402호 5,000 — "목표 집을 살 수 있는 돈이 충분해서 집을 산다" · 서버 허가(승인 주택 · 가격 ≤ 5,000) · precheck READY |
| 17:16:18 | 구매 행동 `248d941d-…` (correlation `0e02f1ce-…`) DONE · `PROPERTY_BUY` −5,000 (13,758 → 8,758) · 실험 끝 `GOAL_DONE` |
| 17:17~17:19 | 원복 (실행기 OFF · relay 종료 · 서버 허가 · 전용 키 폐기) |
| 17:18:45 | 재로그인 뒤 저장된 목표 `long.home` **DONE (progress 1)** — 구매 직후에는 ACTIVE 로 남아 있었음 (재로그인 때 동기화) |

확인: 실행 ID 확보 1 (`attempts 1`, `allowed` = 3402호 · 가격 5,000 · 최대 5,000) · AI 판단 1 · 구매 행동 1 · 실제 결제 총액 5,000 (수수료 없음) · 3402호 주인 = 신일 · 구매가 5,000 · 사는 집 0→1 · 이후 AI 판단 0 · 추가 구매 0 · 보유금 8,758.

판정: **AI 구매 기능 검증 PASS (관리자 지원금 포함)**. 자력 집 마련은 검증하지 않았다.

## 12. 최종 상태 · 남은 일

- 운영: 신일 AI OFF · 단계 허가 없음 · 실행 ID 4개(`…fish-…-01` 예전 · `…fish-…-02` · `…sell-…-01` · `…buy-…-01`) 모두 사용됨(재사용 불가) · plan relay 종료 · 전용 키 폐기 · 신일 카드 · 계정 · 개별 출근 유지 · 규칙 생활 재개
- 발견 · 다음에 고칠 것:
  1. 실험 중 지갑 보류(`holdsWallet`)를 **대기열(agenda) 할 일**은 거치지 않는다 (스토리 준비 씨앗 −160). 대기열 할 일에도 같은 보류를 걸어야 한다.
  2. 집이 팔려도 `property_parcels.sale_status` 가 AVAILABLE 로 남는 경우가 있다 (3401호). 서버 precheck · 구매 API 는 소유로 막지만 Planner 입력의 판매 상태는 소유를 같이 봐야 한다.
  3. 저장된 목표는 재로그인 때 DONE 으로 동기화된다 (구매 직후에는 ACTIVE).
  4. `scan.rows` 가 서버 판단 기록에 저장되지 않음 (정리기 칸 추가).
