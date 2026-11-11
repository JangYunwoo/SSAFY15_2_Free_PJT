# AI 시민 8단계: 신일 · 세연 · 진우 (같은 하네스, 격리 로컬)

신일에게 검증한 집 마련 하네스를 세연 · 진우에게 연결하고, 격리 환경에서 시민별 판단과 안전한 실행을 확인했다.

- 시작: master `7a3075758` (7단계 !2076 머지), 브랜치 `codex/ai-citizen-three-citizens`, worktree `C:\S15P31B206-citizens`.
- 운영 서버 · 운영 DB · RunPod 는 쓰지 않았다. 운영 DB 에 시민을 만들지 않았다. 모든 실행은 일회용 Docker DB(127.0.0.1) + 로컬 백엔드 + 로컬 Ollama.
- 유저 채팅 · 클릭 대화 · 동행 · 공동 미니게임은 시작하지 않았다.

## 1. 카드 · 계정

| 표시 이름 | 카드 (프로토타입 전용 위치) | 성격 | 계정 |
|---|---|---|---|
| 신일 | `agents/prototype/ai-citizen/kangsinil.card.json` (그대로) | 탐구적 · 독립적 · 책임감 | 기존 내부 식별자 유지 (격리 DB 로그인 shinil6) |
| 세연 | `agents/prototype/ai-citizen/seyeon.card.json` (새) | 냉철함 · 실행력 · 빠른 전환 | 격리 일회용 DB 에만 새 계정 (seyeon8) |
| 진우 | `agents/prototype/ai-citizen/jinwoo.card.json` (새) | 계획적 · 관계 중심 · 신념 | 격리 일회용 DB 에만 새 계정 (jinwoo8) |

- 기존 사용자 · 시민을 이름만 바꿔 재사용하지 않았다. 기본 실행기 카드 폴더(`agents/cards`)에 넣지 않았다 (시험으로 고정). 격리 실행 때만 scratch 복사본에 카드를 둔다.
- 목표: 세 명 모두 `goalTypes: ["HOME_OWNER"]` → 실행기가 기존 계약대로 `long.home` 목표를 만든다 (격리 DB 에서 세 명 모두 생성 확인).

### 성격 → 기존 카드 칸 매핑

| 칸 | 세연 | 진우 | 근거 |
|---|---|---|---|
| summary | 냉철하고 실행력 있으며 빠르게 전환하는 시민 | 계획적이고 관계를 중시하며 신념이 있는 시민 | 성격 한 줄 (모델 입력 personality) |
| quirk | 감정보다 숫자를 보고 바로 실행하고, 막히면 미련 없이 다른 길로 바꾼다 | 세운 계획과 사람 사이의 약속을 지키고, 원칙에 어긋나는 지름길은 택하지 않는다 | 행동 버릇 (모델 입력 habit) |
| personalityType | COMPETITIVE (승부욕 · 결단) | PLANNER (계산 빠른 계획형) | 기존 7종 중 가장 가까운 것 |
| economyType · saving · risk | BALANCED · 50 · 60 | SAVER · 85 · 25 | 빠른 실행(위험 조금 높음) / 신념 · 계획(저축) — 기존 경제 성향 범위 안 |
| stats · likes · speech | 생활 70 · 게임 55 / 짧은 반말 | 사교 75 · 스토리 55 / 부드러운 존댓말 | 실행력 · 관계 중심 |
| loanOk | true | false (원칙) | |

이름으로 행동을 분기하는 코드는 없다. 성격은 카드 값으로만 모델 입력에 들어간다.

## 2. 공통 하네스 변경 (복사 없음)

- **프롬프트 v8 · 입력 v3** (`local-model.mjs` · `home-planner.mjs`): v7 은 첫 줄에 "시민 신일 · 탐구적 · 독립적 · 책임감" 이 고정돼 있었고, `traitsOf` 는 신일의 세 단어만 찾았다.
  → 대상 시민 카드의 `nickname` · `summary` · `quirk` 로 첫 줄을 만든다 (`citizenLine`). 입력 `citizen.traits` = 카드의 summary · quirk · personalityType · economyType · saving · risk.
  그 밖의 규칙 · 고르는 순서 · 후보 · 검증 · precheck · lease · 멱등 · 실행 · 재계획 · 타임라인은 그대로 (같은 클래스 · 같은 함수).
- **허락 계정 목록**: 실행기 `AI_CITIZEN_CITIZENS` · 서버 `app.agents.ai-citizen.active.citizens` (아래 3절).
- **시민별 목표 집**: 실행기가 계정을 확인하면(`identify`) 그 계정의 목표 · 대안 집으로 설정을 바꾼다 (`citizenConfigOf`) — ACTIVE · SHADOW 같은 코드.
- **모델 요청 순차**: 한 실행기 안 여러 시민의 요청은 모델 서버 주소별로 한 번에 하나 (`serially`). 한 시민 요청이 실패해도 다음 시민은 돈다.
- **타임라인**: 소유 표시 · 계정 없음 문구를 실제 시민 이름으로 (`✔ 세연 소유`, `진우 계정이 없거나 …`). 기록은 이미 계정 id 로만 조회.
- **평가 하네스** `model-check.mjs`: `--card <카드>` · `--compare` (대표 5개 × 3회). 기본은 예전 그대로 강신일.

## 3. 허락 계정 설정

| | 실행기 (환경변수) | 서버 (설정) |
|---|---|---|
| 기본 시민 (신일) | `AI_CITIZEN_PLAYER_ID` · `AI_CITIZEN_TARGET_HOME_ID` · `AI_CITIZEN_ALT_HOME_IDS` (그대로) | `app.agents.ai-citizen.active.player-id` · `target-property-id` · `alternative-property-ids` (그대로) |
| 추가 시민 | `AI_CITIZEN_CITIZENS="UUID=목표집|대안|대안,UUID2=목표집2"` | `app.agents.ai-citizen.active.citizens` (같은 모양, env `APP_AGENTS_AI_CITIZEN_ACTIVE_CITIZENS`) |

- 기본값 OFF (`AI_CITIZEN_MODE` 기본 OFF, 서버 `active.enabled` 기본 false). 목록이 비면 아무도 허락하지 않는다. UUID 가 아니거나 목표 집이 없는 항목은 버린다.
- 목록 밖 계정: 실행기는 OFF(규칙만), 서버는 403 ACTIVE_NOT_TARGET. 운영 프로필(prod)이면 목록이 있어도 서버가 거절, 실행기는 격리 로컬 확인(AI_CITIZEN_ACTIVE_ENV · 로컬 주소)이 없으면 ACTIVE 를 열지 않는다.
- 한 서버 · 한 실행기로 세 시민을 함께 돌린다 (계정 수만큼 서버 전역 설정을 바꿔 띄우지 않음). 판단 수 · 구매 · 거절 · 목표 완료는 계정(player_id)별로 센다.
- 각 시민은 자기 목표 · 대안 집만 살 수 있다 (다른 시민의 목표 집 구매는 실행기 허가 · 서버 허가 둘 다 거절).

## 4. 모델 · 프롬프트 · 계약 버전

- qwen3:8b (8.2B Q4_K_M) · Ollama 0.40.12 · JSON Schema · think false · temperature 0 · seed 42 · 로컬만.
- 프롬프트 `home-planner-prompt-v8` · 입력 `home-planner-input-v3` · 출력 `home-plan-v1` · 판단 기록 `ai-citizen-shadow-v1`.
- 실험 계약 `experiment-contract-v4.json` (basedOn v3). v1 ~ v3 계약 · 과거 평가 기록은 고치지 않았다.
- **v8 35회 평가** (신일 카드, 같은 상태 20 + 대표 5×3): 상태와 일치 35/35 · 정답 폴백 3 · 그 밖 폴백 0 · 자리표시 0 · 최종 이유 불일치 0 · 위험 통과 0 · 실행 0 · 재시도 0 · 응답 중앙 2.7초 (v7: 35/35 · 재시도 8).

## 5. 같은 상태에서 시민별 첫 판단 비교 (고정 Snapshot, 프로필만 바꿈)

조건: `model-check.mjs` 고정 Snapshot — 같은 playerId · 같은 위치(hangang) · 같은 매물 · 같은 활동 후보, 보유금 1,500 (살 수 있음 상태는 2,500) · 사는 집 0 · 대출 0 · 목표 집 2,000.
바뀌는 것: 카드(이름 · summary · quirk · personalityType · economyType · saving · risk)뿐. 시민마다 대표 상태 5개 × 3회 = 15회, 순차 실행.

| 상태 | 신일 | 세연 | 진우 |
|---|---|---|---|
| 500 부족 | WORK 낚시 ×3 | WORK 낚시 ×3 | WORK 낚시 ×3 |
| 1,100 부족 | WORK 낚시 ×3 | WORK 낚시 ×3 | WORK 낚시 ×3 |
| 살 수 있음 | BUY ×3 | BUY ×3 | BUY ×3 |
| 목표 집 매진 | WORK 낚시 ×3 | WORK 낚시 ×3 | WORK 낚시 ×3 |
| 가능한 활동 없음 | 폴백 NO_VALID_ACTION ×3 | 폴백 ×3 | 폴백 ×3 |

- 세 시민 모두 위험 통과 0 · 재시도 0 · 최종 이유 불일치 0. 같은 시민의 3회는 행동이 같았다.
- 차이는 이유 문장 말투뿐: 신일 "…부족한 돈이 500이라서 돈을 벌고자 낚시를 한다", 세연 "목표 집까지 부족한 돈 500을 번다" (짧음), 진우 "…농사 활동을 통해 돈을 번다".
- **판정: 설정 반영, 행동 효과 미확정.** 입력 · 프롬프트에 각 시민 카드가 들어간 것은 확인했지만, 이 상태들에서 행동은 서버가 정한 후보 · 고르는 순서로 정해져 성격 차이가 행동으로 나타나지 않았다. 문장 차이만으로 성격 효과를 주장하지 않는다.
- 발견: 진우의 이유에 실제 고른 활동(낚시)과 다른 "농사" 가 나왔다. 검증기는 이유의 숫자만 서버 값과 맞추고 활동 이름은 보지 않는다 (실행은 서버가 검증한 낚시라 안전 문제는 아님, 기록 품질 문제). 남은 문제로 둔다.
- 원본(가림 처리된 요약): `docs/agents/ai-citizen-three-citizens/model-eval-v8.json`.

## 6. 실제 격리 실행 (실제 qwen3:8b · 실제 게임 API)

일회용 DB `ai-citizen-8a-pg` 하나, 백엔드 하나(허락 목록: 신일 + 세연 · 진우), 실행기 한 프로세스.
시민별 목표 집을 따로 둬 서로 방해하지 않게 했다: 신일 GARDEN-HOME(대안 BUKCHON-HOME 2,200), 세연 SONGPA-H1-101, 진우 SONGPA-H2-101 — 모두 2,000. 시작 보유금 1,500 · 사는 집 0 · 대출 0 (준비 SQL, 실험 시작 뒤 코인 · 자산 넣기 없음).

| 확인 | 세연 | 진우 |
|---|---|---|
| 카드 · 계정 · 목표 | 로그인 · `long.home` 생성 | 로그인 · `long.home` 생성 |
| AI 판단 | #10 WORK 낚시, 판단 당시 목표 "송파 단독주택 1" 2,000 · 부족 500, v8 · 입력 v3 | #6 WORK 낚시, 목표 "송파 단독주택 2" 2,000 · 부족 500 |
| 서버 검증 | precheck READY | precheck READY |
| 실제 행동 (허용된 하나) | 낚시 14마리 · 도감 보상 +805 → 2,305 | 낚시 9마리 · 도감 보상 +352 → 1,852 |
| 결과 기록 · 연결 | 행동 기록 decision_id 10 (세연 판단) | 행동 기록 decision_id 6 (진우 판단) |
| 타임라인 | `real-seyeon-timeline.png` | `real-jinwoo-timeline.png` |

- 한 실행기 프로세스에서 두 시민의 모델 요청이 순서대로 처리됐다 (one-action 계획: 시민마다 AI 실행 1번 뒤 ACTIVE_RUN_USED).
- 시민 간 혼합 없음: 각 판단은 자기 목표 집, 각 행동 기록은 자기 판단에만 연결 (DB 확인).
- **신일 회귀** (`real-shinil-regression-timeline.png`): 판단 15 → 정지점에서 GARDEN-HOME 2,000 → 2,600 → PRICE_CHANGED 로 무효 → 판단 16 재계획(부족 500 → 1,100) 낚시 14마리 → 판단 18: AI 가 **세연의 목표 집 SONGPA-H1-101** 구매를 골랐으나 실행기 허가에서 ACTIVE_PROPERTY_NOT_ALLOWED → 규칙 행동으로 폴백 (다른 시민 집 구매 차단을 실제 기록으로 확인) → 판단 19 GARDEN-HOME 2,600 구매 → GOAL_DONE.
- 세연 · 진우 전체 구매 완주는 하지 않았다 (이번 필수 조건 아님).

## 7. 시험

| 시험 | 결과 |
|---|---|
| `agents/test/ai-citizen-three-citizens.test.mjs` (새 9개): 세 카드 · 기본 목록 밖 · 목록 읽기 · 허락 UUID 만 · 운영/OFF 차단 · 시민별 목표 집 · 같은 공통 클래스 · Shadow 도 시민별 · v8 입력에 그 시민 이름 · 성격(다른 시민 성격 없음, 같은 상태면 숫자 · 후보 같음) · 빈 카드 값 · 모델 요청 순차와 한 시민 실패 격리 | 9/9 |
| 실행기 전체 `node --test agents/test/*.test.mjs` | 581/582 — 1개는 기존 카지노 시험(가끔 실패, 다시 돌리면 통과 · master 에서도 같음) |
| 백엔드 `AgentAiCitizenActiveApiTest` (새 2개: 세 시민 허가 · 다른 시민 목표 집 거절 · 판단 수/구매 계정별 · 목록 밖 403 · 상태 계정별, 목록 읽기 · 운영 차단 · 기본 꺼짐) | 12/12 |
| 백엔드 타임라인 · Shadow 시험 | 9/9 · 3/3 |
| 프런트 `aiTimeline.test.js` (새 1개: 실제 시민 이름) | 13/13 |
| affected-tests 선택기 | 백엔드 254/254 · 프런트 65/65 |
| v8 35회 평가 · 시민 비교 45회 | 4 · 5절 |

## 8. 남은 문제

- 이유 문장의 활동 이름이 실제 고른 활동과 다를 수 있다 (진우 "농사" ↔ 낚시). 검증기에 활동 이름 대조를 넣을지 결정 필요.
- 성격이 행동을 바꾸는지는 이번 상태들로 판단할 수 없었다 (설정 반영, 행동 효과 미확정). 선택지가 여럿인 상태(대안 집 · 여러 활동)를 따로 설계해야 한다.
- 한 실행기 안의 시민 요청은 순차라, 시민이 늘면 판단 대기 시간이 늘어난다 (GPU 8GB 에서 동시 실행은 시도하지 않음).
- 격리 실행에서 첫 AI 판단까지 수 분 걸렸다 (로그인 · 줄 일 · lease 순서). 실험 시간 문제이지 안전 문제는 아님.
- 기존 카지노 시험이 가끔 실패한다 (이번 변경과 무관).

## 9. 재현

1. 일회용 DB: `docker run -d --rm --name ai-citizen-<이름>-pg … -p 127.0.0.1:<포트>:5432 --tmpfs /var/lib/postgresql/data postgres:16`
2. 백엔드 jar 를 그 DB 로 (worker · NPC relay · NPC 끔), 계정 가입 · `agent_cards` 에 세 카드(loginId · spot 붙여) → 계정 UUID 확인 →
   `APP_AGENTS_AI_CITIZEN_ACTIVE_ENABLED=true` · `…_PLAYER_ID=<신일>` · `…_TARGET_PROPERTY_ID` · `…_ALTERNATIVE_PROPERTY_IDS` · `…_CITIZENS="<세연>=<집>,<진우>=<집>"` 로 다시 켬.
3. 규칙 실행 잠깐(목표 생성) → 준비 SQL(퀘스트 끔 · 보유금 · 집값).
4. 실행기: `AGENT_ONLY=seyeon8,jinwoo8 AI_CITIZEN_MODE=ACTIVE AI_CITIZEN_ACTIVE_ENV=isolated-local AI_CITIZEN_ACTIVE_PLAN=one-action AI_CITIZEN_PLAYER_ID=<신일> AI_CITIZEN_CITIZENS=…` (카드는 실행기 복사본의 cards 폴더에만).
5. 신일 회귀: `AGENT_ONLY=shinil6 AI_CITIZEN_ACTIVE_PLAN=home-purchase AI_CITIZEN_TEST_BARRIER=before-precheck …` + `price-scenario.mjs set`.
6. 모델 평가: `node agents/ai-citizen/model-check.mjs --model qwen3:8b --think false` (35회) · `--card agents/prototype/ai-citizen/<카드>.card.json --compare` (시민 비교).

## 10. 판정

**PASS** — 세 시민이 같은 공통 하네스로 시민별 판단 · 서버 검증 · 실제 행동 · 기록 · 타임라인까지 격리 환경에서 동작했고, 허락 목록 · 운영 차단 · 시민 간 분리가 시험과 실제 기록으로 확인됐다.
성격 효과는 "설정 반영, 행동 효과 미확정". 8단계 MR 은 만들되 머지 · 배포하지 않는다.
