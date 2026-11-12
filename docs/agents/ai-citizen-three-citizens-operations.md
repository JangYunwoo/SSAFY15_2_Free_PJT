# 세 시민(신일 · 세연 · 진우) 운영 연결 준비 · 호출 관리 · 장애 복구

- 브랜치 `codex/ai-citizen-three-citizens-operations` (worktree `C:\S15-three-ops`)
- **기준 커밋 `4e9c95c12` = Draft !2144(`codex/ai-citizen-runtime-consistency`) 최신.** !2144 는 머지 전 → 이 MR 은 !2144 위에 쌓은(stacked) Draft. !2144 가 먼저 들어가야 한다.
- 범위: 설계 · 구현 · 격리 검증 · Draft MR. 운영 조회 · 설정 변경 · 시민 등록 · AI 실행 · 머지 · 배포 없음.

## 1. 기존 구조 (재사용)

| 항목 | 있는 것 | 이번에 |
|---|---|---|
| 시민 카드 · UUID | `agents/prototype/ai-citizen/{kangsinil,seyeon,jinwoo}.card.json` (8단계, 성격 summary · quirk · goalTypes HOME_OWNER). 운영 카드는 관리자 가져오기로 등록, UUID 는 가입 때 생김 | 재사용. 이름별 분기 없음 |
| 모드 OFF/SHADOW/ACTIVE | `resolveShadowMode`: 기본 OFF · 허락한 UUID 만 (`AI_CITIZEN_PLAYER_ID` + `AI_CITIZEN_CITIZENS`) | relay(운영 연결) SHADOW 에서 추가 시민 허용 (아래 4절). ACTIVE 는 그대로 |
| plan 전용 relay · 인증 | 서버 `AgentAiCitizenPlannerRelay` → NPC 릴레이 plan 작업 → `NPC_RELAY_PLAN_ONLY` relay.py. `relay.player-ids` 로 계정 허락 (여러 UUID 가능) | 그대로 (서버 코드 변경 없음) |
| 서버 호출 제한 | Planner 전용 `AgentAiGate`: 동시 1 · LOW 는 기다리지 않음(자리 없으면 MODEL_BUSY) · 시민 분당 6 · 전체 분당 30 · 5번 실패 차단 → 60초~5분 | 그대로 (2차 방어) |
| 실행기 연결 상태 | 시민마다 `ModelLink` (끊김 · 백오프 60초~5분 · 판단 경계 복구 확인 · 늦은 답 버림) | 연결 실패 분류 보강 (5절) |
| 경험 | 자기 세션으로 `GET /api/v1/agent/experiences` (계정별) | 그대로 |
| 운영 1회 허가 | `AgentAiCitizenProdRun` 계정 하나 · 실행 ID 기본키 | 그대로 (세연 · 진우에게 자동으로 열지 않음) |
| 목표 완료 | 서버가 원장 `residentialHomes` 로 `long.home` 판정 · ACTIVE 는 `GOAL_DONE` | Shadow 도 완료 시민은 30분간 읽기 · 호출 없음 |
| 타임라인 | 관리자 에이전트 → 시민 → AI 판단 타임라인 (계정별) | 그대로 |
| 상시 출근 | master 의 개별 출근(`forceDuty`) · 교대 | 건드리지 않음 |

## 2. 문제 (조사로 찾은 것)

1. **실행기 안에 시민 사이 판단 차례가 없다.** direct(로컬 Ollama) 는 주소별 끝없는 줄(`serially`)에 쌓이고, 시민마다의 `ModelLink` 시간 제한이 줄 서는 동안에도 흘러 기다리던 시민이 끊김으로 잘못 처리될 수 있다. relay 는 서버가 자리 없으면 바로 거절해 쌓이지 않지만 먼저 온 시민이 차지(공정 없음).
2. **relay 는 기본 시민 하나만** — 세연 · 진우를 SHADOW 로도 붙일 수 없었다.
3. (격리 확인 중 발견) **direct 연결 거절 · 끊김이 MODEL_ERROR(모델 답 오류)로 세어져** 3번 실패 뒤에야 끊김 처리.
4. (격리 확인 중 발견) 시민 열쇠가 계정 확인 전에는 기본 시민 UUID 로 묶일 수 있었다.

## 3. 판단 차례 · 호출 예산 (`agents/ai-citizen/plan-scheduler.mjs`, 새)

실행기(한 프로세스) 안 공용 하나를 Shadow · ACTIVE 가 같이 쓴다. 판단 하나 = 차례 받기 → **그때** 최신 스냅샷 · 매물 · 경험 읽기 → 모델 → 검증 → 판단 기록 → 차례 반납 (ACTIVE 는 precheck 까지).

| 규칙 | 값 (환경변수) | 근거 |
|---|---|---|
| 전체 동시 판단 | 1 (`AI_CITIZEN_PLAN_CONCURRENCY`, 1~4) | GPU 8GB 한 대 · 서버 Planner 관문 동시 1 |
| 시민별 | 진행 중 1 · 대기 1 (최신만 — 예전 대기는 `SUPERSEDED`) | 오래된 요청을 쌓지 않음 |
| 대기 만료 | **45초** (`AI_CITIZEN_PLAN_WAIT_MS`) → `EXPIRED` → 규칙 | 격리 실측 판단 한 번 4~20초(처음 로딩 19.5초). 처음 20초로 두었더니 세 번째 시민이 만료(아래 7절) → 앞 판단 둘을 기다릴 만큼 |
| 순서 | 가장 오래 기다린 시민 먼저 (FIFO) — 방금 판단한 시민은 뒤로 | 독점 없음 |
| 시민 최소 간격 | 30초 (`AI_CITIZEN_PLAN_MIN_INTERVAL_MS`) | 판단 경계는 보통 몇 분 — 짧은 실패 반복만 막음 |
| 시민 시간당 | 60 (`AI_CITIZEN_PLAN_CITIZEN_HOURLY`) | 서버 시민 분당 6 보다 훨씬 아래 |
| 전체 시간당 | 150 (`AI_CITIZEN_PLAN_TOTAL_HOURLY`) | 세 시민 × 60 보다 조금 아래 · 서버 분당 30 보다 훨씬 아래 |
| 모델 시간 제한 · 재시도 · 백오프 | 기존 그대로: Shadow 20초 / relay 서버 15초 · 구조 오류만 1번 재질문(`MAX_RETRIES`) · 끊김 백오프 60초~5분 (`PROBE_MIN/MAX`) | 검증된 값 재사용 |

- 차례를 못 받으면(예산 · 만료 · 밀려남) **규칙 행동 그대로** · 판단 기록 없음 · 실패로 세지 않음 (모델 · 게임 문제가 아님).
- 목표 완료 시민(사는 집 있음): Shadow 는 30분 동안 읽기 · 차례 · 모델 0 (`GOAL_DONE_RECHECK_MS`), ACTIVE 는 `GOAL_DONE` 으로 끝. 새 목표를 만들지 않는다.
- OFF 시민은 관찰자 · 컨트롤러가 아예 없다 (연결이 돌아와도 OFF).
- 서버 NPC 대화 큐와 따로: 이 차례는 실행기 안 Planner 판단에만. NPC 대화 · 서버 AI 관문은 그대로.
- 시민 열쇠 = 로그인한 계정 UUID (없으면 카드 로그인 id → 이름). 예산 · 차례는 시민마다.

## 4. 시민별 설정 · 권한 · 분리

| | 신일 | 세연 | 진우 |
|---|---|---|---|
| 카드 | `kangsinil.card.json` (운영 등록됨: `agentddf5b910de62`) | `seyeon.card.json` (운영 **미등록**) | `jinwoo.card.json` (운영 **미등록**) |
| 성격 (카드 summary) | 탐구적 · 독립적 · 책임감 | 냉철 · 실행력 · 빠른 전환 | 계획적 · 관계 중심 · 신념 |
| 운영 UUID | `05335054-…` | 등록 전 — 비워 둠 | 등록 전 — 비워 둠 |
| 운영 상태 | 사는 집 1 · long.home DONE · AI OFF | 없음 | 없음 |

- 같은 Planner · 검증기 · 실행기 · 프롬프트 v9 · 입력 v6. 이름으로 행동을 정하지 않는다 (성격은 입력 글로만).
- 실행기: `AI_CITIZEN_PLAYER_ID`(기본 시민) + `AI_CITIZEN_CITIZENS`("UUID=목표집|대안,…"). UUID 가 아닌 값은 버린다 — **이름만으로는 아무것도 열리지 않는다.**
- relay(운영 연결): **SHADOW 는 목록의 추가 시민도 대상** (서버 `relay.player-ids` 에도 그 UUID 가 있어야 실제로 열림). **ACTIVE 는 기본 시민 하나만** — 세연 · 진우에게 ACTIVE 권한을 자동으로 넓히지 않는다. 운영 ACTIVE 1회 허가(서버 `prod-run.player-id` 하나 · 실행 ID)는 그대로.
- 계정별로 따로: 로그인 세션 · 스냅샷 · 목표 · 경험(서버가 세션 계정으로만) · 모델 입력 · correlationId · actionKey · 판단 기록 · 타임라인 · 차례 · 예산.
- plan 전용 PC 는 NPC 대화 PC 로 세지 않는다 (서버 그대로, 이전 검증). **전용 worker 키는 계정별 권한이 아니다** — 시민 허락은 서버의 대상 UUID 검증(`relay.player-ids` · `active.*` · `prod-run.*`)이 한다.

## 5. 장애 · 복구

| 경우 | 처리 |
|---|---|
| 공유 모델 끊김 (연결 거절 · 끊김 · 시간 초과) | 시민마다 `ModelLink` 가 끊김 → 셋 다 규칙 생활, 모델 · 스냅샷 읽기 없음. **이번 수정: direct 의 네트워크 실패를 `MODEL_UNAVAILABLE` 로** (예전엔 `MODEL_ERROR` 3번 뒤 끊김) |
| 한 시민의 깨진 답 · 이유 불일치 | 그 시민만 폴백 (구조 오류는 1번 재질문). 다른 시민의 연결 · 차례 · 예산 영향 없음 |
| 복구 | 판단 경계에서만 복구 확인 (진행 중 규칙 행동 끝까지) → 차례 받을 때 최신 스냅샷 · 목표 · 잔액 · 소유 · 매물 · 자기 경험 → 완료 목표면 판단 없음 |
| 늦은 답 | `ModelLink` epoch · ticket 으로 버림 (기존) |
| 중복 행동 | Shadow 는 실행 없음 · ACTIVE 는 서버 허가 · 멱등 키 · 실행 ID (기존) |
| 모드 | 연결 상태와 따로. OFF 는 OFF, ACTIVE 로 자동 전환 · 과거 실행 재시작 없음 |

## 6. 테스트

| 묶음 | 결과 |
|---|---|
| agents 전체 | **740/740** |
| 새 `ai-citizen-three-citizens-operations.test.mjs` 12개 | 동시 1 · 공정 순서 · 같은 시민 최신만(SUPERSEDED) · 독점 없음 · 만료 · 예산 셋 · 설정 / 세 시민 Shadow 동시 → 모델 동시 1 · 자기 스냅샷 · 자기 경험 · 자기 기록 · 차례 때 스냅샷 / 한 시민 오류 격리 / 공유 장애 → 셋 다 규칙 · 복구 뒤 최신 상태 · 모드 유지 / 목표 완료 시민 호출 0 / 차례 못 받으면 규칙 · 실패 아님 / 연결 장애 분류 |
| 바뀐 기존 시험 | relay 정책 시험 (SHADOW 추가 시민 허용 · ACTIVE 는 기본 시민만) · aiCitizenFor 쓰는 시험 파일들은 시험마다 공용 차례 초기화 |
| 운영 ACTIVE 차단 · 1회 실행 계약 | 기존 시험 그대로 통과 (`ai-citizen-production-one-action` · `ai-citizen-experience-home-production` · relay + ACTIVE OFF) |
| 백엔드 | 변경 없음 (선택기 none) |
| 모델 평가 | 프롬프트 · 입력 · 후보 의미 변화 없음 → 35 · 36회 다시 안 함 |

## 7. 격리 실제 확인 (일회용 DB :55437 · jar :18084 · 실행기 복사본 · 로컬 qwen3:8b · Ollama 앞 시험 프록시 :11500)

준비: 격리 계정 세 개(`threeshinil` · `threeseyeon` · `threejinwoo`, 운영과 별개) · 퀘스트 끄기 · **격리 신일은 실행 전에 API 로 집을 실제 구매**(운영 신일과 같은 "목표 완료" 상태) · 세연 900 · 진우 1,200 · 각자 다른 목표 집.
프록시는 공용 Ollama 를 끄지 않고 이 시험의 연결만 끊으려고 썼다 (`/api/chat` 동시 수도 셈).

| 확인 | 결과 |
|---|---|
| 실제 실행기 세 시민 SHADOW | 신일 "이미 집을 마련함 → 모델 판단 없이 규칙 생활" · 판단 기록 0 / 세연 · 진우 유효 추천 (WORK) · 각자 자기 목표 집 · 보유금 |
| 연결 끊김 (프록시 down 10:51:20) | 셋 다 규칙 생활 계속. **발견**: 끊김이 `MODEL_ERROR` 로 3번 세어진 뒤에야 끊김 → 고침 |
| 복구 (10:55:21) | 세연 55초 · 진우 341초 끊김 뒤 "복구 뒤 최신 상태로 재개" — 보유금 4,499 · 7,033 (끊긴 동안 규칙 생활로 늘어난 최신 값), 경험 4건씩 자기 것 |
| 동시 시작 (스크립트, 같은 순간 세 시민) | 프록시 `/api/chat` 동시 최대 **1** · 차례 maxActive 1 · 신일 GOAL_DONE 0호출 · 세연 · 진우 각자 다른 경험 키. 대기 20초일 때 세 번째(진우) `EXPIRED` → 45초로 바꾼 뒤 두 번 다 만료 0 |
| 수정 뒤 끊김 | 첫 실패부터 `MODEL_UNAVAILABLE` |
| AI 실행 | AI 정책 판단 0 · AI 행동 0 (Shadow) |
| 이유 검증 | 부족액 0 인데 "부족" 이라 쓴 구매 추천 `REASON_MISMATCH` 4건 → 실행 없음 (기존 모델 약점, 프롬프트 변경 범위 밖) |

같은 상태에서 세연 · 진우가 같은 행동을 골랐다 — 성격 때문에 선택이 달라졌다는 근거는 없다 (8단계와 같음).
증거: `ai-citizen-three-citizens-operations/isolated-simultaneous*.json` · `isolated-disconnect-after-fix.json`. 재현: `agents/ai-citizen/experiments/three-citizens-isolated.mjs`.

## 8. 운영 적용 계획 (이번에는 실행 안 함)

**카드 등록 주의:** 관리자 "JSON 으로 여러 명 가져오기" 로 카드를 넣으면 실행기 카드 동기화(`GET /api/v1/agent/cards`)로 **그 시민이 자동으로 가입 · 접속 · 규칙 생활을 시작할 수 있다** (출근 · 교대 규칙에 따라). AI 모드와는 상관없이 규칙 생활은 시작된다.

1. **세연 · 진우 카드 등록** (사용자 승인 뒤): `seyeon.card.json` · `jinwoo.card.json` 그대로 가져오기 → 첫 로그인 뒤 관리자 화면에서 UUID 확인 → 필요하면 개별 출근.
2. **UUID 확보 뒤 설정 (OFF 그대로 준비):** 실행기 `.env` 에 `AI_CITIZEN_CITIZENS=<세연 UUID>=<목표 집>,<진우 UUID>=<목표 집>` 만 넣어 두고 `AI_CITIZEN_MODE` 는 넣지 않음 (= OFF).
3. **SHADOW 한 명씩:** 서버 `.env.runtime` `APP_AGENTS_AI_CITIZEN_RELAY_PLAYER_IDS` 에 그 시민 UUID 를 덧붙임(신일 다음 세연, 그다음 진우) → 활성화 → 실행기 `AI_CITIZEN_MODE=SHADOW` · `AI_CITIZEN_MODEL_TRANSPORT=relay` → 재시작. 신일은 목표 완료라 Shadow 판단이 생기지 않는 것이 정상.
4. **로컬 Qwen · plan relay:** 이 PC `NPC_RELAY_PLAN_ONLY=true` relay.py (전용 키는 그때 만들고 끝나면 폐기). 같은 GPU 에서 NPC 대화용 relay 를 같이 켜지 않는다.
5. **호출 관리:** 기본값(동시 1 · 대기 45초 · 시민 30초 간격 · 시민 60/시간 · 전체 150/시간). 서버 Planner 관문(시민 분당 6 · 전체 분당 30)이 2차.
6. **확인:** 시민마다 판단 2건 이상 · 자기 경험 · 실행 0 · NPC 대화 PC 0 · 다른 시민 영향 없음 · 실행기 로그 "판단 차례" (기다림 · 없음).
7. **이상 시:** 실행기 `.env` 백업 복원(OFF) → 재시작 → relay 종료 → 서버 `.env.runtime` 백업 복원 · 활성화 (전용 키 폐기). 시민 카드 · 계정 · 자산은 지우지 않는다.
8. **운영 ACTIVE 는 별도 승인.** 세연 · 진우 ACTIVE 는 이 계획에 없다 (relay + ACTIVE 는 기본 시민 하나만).

## 9. 운영 적용 전 결정할 것

- 세연 · 진우 카드를 운영에 등록할지 · 언제 (자동 접속 · 규칙 생활 시작 포함).
- 세연 · 진우 목표 집 (지금 판매 중 · 가격 확인).
- 세 시민 SHADOW 순서 · 관찰 시간.
- 대기 45초 · 예산 기본값을 운영에서 그대로 쓸지 (운영 relay 는 서버 15초 제한 · 판단 PC 한 대).
- 실행기 하나에 세 시민이 같이 올라가는지 (교대 · 출근 규칙에 따라 다른 실행기로 나뉘면 차례는 실행기마다 — 서버 Planner 관문이 전체 동시 1 을 지킨다).

## 10. 다른 작업과 겹침

- 고친 파일: `agents/ai-citizen/{shadow,active,local-model}.mjs` · 새 `plan-scheduler.mjs` · 시험 · 문서. 낚싯대 · 이동 · 차량 · 따라가기 · 출근 파일 안 고침. 서버 코드 변경 없음.
- !2144 의 지출 보류 · 목표 판정 수정 위에 쌓음 (중복 구현 없음).

## 11. 판정 · 미검증

**PASS (모의 · 격리)** — 세 시민 판단 차례 · 예산 · 장애 분리 · 목표 완료 시민 차단 · relay SHADOW 추가 시민 · 연결 장애 분류.
미검증: 운영 (조회 · 변경 안 함) · relay(운영 연결) 경로로 세 시민 동시 (격리는 direct — 서버 Planner 관문은 기존 시험 · 이전 운영 SHADOW 검증만) · 세 시민이 다른 실행기로 나뉜 경우.
