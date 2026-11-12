# AI 시민 경험 활용 · 목표 이어가기 (신일 하네스)

- 브랜치: `codex/ai-citizen-experience-resume` (worktree `C:\S15-exp-resume`)
- 시작 SHA: `c07af42e7e5195eb3d62ff0a75454d7c22aa1422` (origin/master, 2026-11-12)
- 범위: Qwen 가중치 학습이 아니다. 모델(qwen3:8b)은 그대로 두고 하네스가 **무엇을 보여 주고 · 무엇을 막고 · 언제 다시 판단하는지**만 고친다.
- 범위 밖 (다른 터미널): 낚싯대 무파손 · 순간이동 제거 · 자기 차량 · 건물 안 따라가기 · 클릭 따라가기. 운영 낚시 재시험 · 판매/구매 권한 확대 · 세연/진우 · 채팅/동행.

## 1. 조사 결과 (설계 전)

### 1.1 이미 구현 · 검증된 것 (재사용)

| 기능 | 위치 | 비고 |
|---|---|---|
| 모든 행동의 실제 결과 기록 (AI · 규칙 모두) | `agents/telemetry.mjs` ActionTracker → `POST /api/v1/agent/actions` → `agent_action_runs` | actionKey(멱등) · source · status · failure_code · failure_class · recovery · decision_id · correlation_id · world_state_version · selected/started/finished_at |
| 실패 분류 · 복구 정책 | `AgentFailures.java` = `agents/core/failures.mjs` (failure-v1) | TRANSIENT · STALE · FUNDS · LOCKED · PATH · FULL · AI · RATE · INVALID · UNCLASSIFIED |
| 같은 실패 반복 → 30분 쉼 | `telemetry.mjs` LoopDetector → runner `blocked` → 스냅샷 `content.cooldowns` → Planner 입력에서 활동 제외 | |
| 판단 기록 (AI 추천 · 규칙 선택 · 폴백 코드) | `agent_decisions` + `evidence.shadow` (`AgentShadowRecord`) | 모델 오류는 여기 (행동 기록과 따로) |
| 코인 원장 (사유별) | `coin_transactions.reason_type` | 판매 `FISH_SALE` · 도감 `FISH_COLLECTION_REWARD` · 구매 `PROPERTY_BUY` |
| 모델 연결 끊김 · 백오프 · 복구 확인 · 늦은 답 버림 | `ai-citizen/model-link.mjs` ModelLink | 60초→5분 백오프, 판단 경계에서만 probe, epoch/ticket 로 STALE_RESPONSE |
| 끊긴 동안 규칙 생활 계속 | `active.mjs` choose · `shadow.mjs` observe | 모드(OFF/SHADOW/ACTIVE)와 연결 상태는 따로 |
| 매 판단 최신 스냅샷 · 매물로 새 입력 | `active.mjs` decideOnce · `shadow.mjs` run | |
| 실행 직전 precheck (원장 version · lease · 매물) | `POST /api/v1/agent/actions/precheck` | 오래된 판단은 실행 안 함 |
| 목표 완료 판정 = 서버 사는 집 수 | `economy.residentialHomes` | Shadow 는 모델 안 부름, ACTIVE 는 GOAL_DONE |

### 1.2 있지만 연결이 부족한 것

1. **경험이 모델 입력에 거의 안 간다.** `recentResults` 는 ACTIVE 컨트롤러 메모리(`this.runs`)의 AI 실행 결과 최대 3건뿐.
   - 실행기를 다시 켜면 사라진다.
   - Qwen 이 꺼진 동안 **규칙이 한 일**은 서버(`agent_action_runs`)에 있는데 입력에 안 들어간다.
   - Shadow 에는 아예 없다.
   - 기간 · 관련성 · 중복 · 크기 제한이 없다.
2. **실행기가 자기 행동 기록을 읽을 길이 없다.** `agent_action_runs` 읽기는 관리자 API(`/api/v1/admin/agents/{id}/actions`)뿐.
   메모리 recall 의 `procedures` 는 14일 합계라 "언제 · 무엇이 · 왜" 가 없다.
3. **실패 반복 방지가 runner 의 같은 프로세스 안에서만 돈다.** LoopDetector 는 "같은 실패 3번" 이 필요하고, 재시작하면 잊는다.
   AI 가 1번 실패한 활동(예: 운영 `FISH_ROD_WORN`)을 바로 다시 고를 수 있다.
4. **판단 기록에 "어떤 경험을 보여 줬는지" 가 남지 않는다.** 경험 유무 비교 · 복구 뒤 규칙 결과 반영을 확인할 증거가 없다.

### 1.3 이번에 추가할 것

| # | 추가 | 파일 |
|---|---|---|
| A | 실행기용 읽기 API `GET /api/v1/agent/experiences` (자기 계정만, 끝난 행동만, 행동 시간 안의 원장 사유) — 새 표 · 마이그레이션 없음 | `backend/.../agent/AgentExperience.java` · `AgentExperienceController.java` (새 파일) |
| B | 경험 선택기: 관련 경험만 5건 · 24시간 · 크기 상한 · actionKey 중복 제거 · 같은 실패 묶기 | `agents/ai-citizen/experience.mjs` (새 파일) |
| C | 실패 차단: 실패 종류별로 다른 기간, 더 새 성공이면 즉시 해제, 기간 지나면 다시 후보 | `experience.mjs` → `home-planner.mjs` 입력 v5 |
| D | 입력 v5 · 프롬프트 v9: `experiences` 칸(있을 때만) + 설명 한 줄. 경험 숫자는 이유 검증의 "알려진 숫자" 에 포함 | `home-planner.mjs` · `local-model.mjs` |
| E | Shadow · ACTIVE 가 판단마다 경험을 읽어 입력에 넣고, 판단 기록에 `experience` 증거(보여 준 actionKey · AI/RULE 수 · 끊긴 동안 결과 수 · 차단)를 남김 | `shadow.mjs` · `active.mjs` · `AgentShadowRecord.java` |
| F | 실험 계약 v6 · 경험 유무 비교 스크립트 | `experiments/experiment-contract-v6.json` · `experiments/experience-compare.mjs` |

새 기억 시스템 · 새 DB 표는 만들지 않는다. 경험 = 기존 `agent_action_runs` + `coin_transactions` + `agent_decisions`.

### 1.4 다른 작업과 겹침

- 수정 파일은 `agents/ai-citizen/*`, `backend/.../agent/AgentShadowRecord.java`(칸 하나 추가), 새 파일 2개, 테스트, 문서.
- `life.mjs` · `runner.mjs` · `telemetry.mjs` · 낚시 · 이동 · 차량 · 프런트 파일은 **고치지 않는다**.
- 낚싯대 브랜치(`codex/agent-fishing-rod-unbreakable`)는 `fishing/FishingRod*.java` 만 바꾼다 → 겹침 없음. `FISH_ROD_WORN` 코드는 읽기만 한다.

## 2. 경험 데이터 (원천 · 모양)

### 2.1 서버 응답 `GET /api/v1/agent/experiences?hours=24&limit=40` (`agent-experience-v1`)

- 인증한 에이전트 자신의 `agent_action_runs` 만 (`player_id = 로그인 계정`). 다른 시민 · 유저 기록은 쿼리에 없다.
- 끝난 행동만: `DONE` · `FAILED`. `SELECTED/STARTED/RUNNING`(진행 중) 은 건수(`openActions`)만, `CANCELLED`(끼어들기 · 퇴근 등 실패 아님)도 건수만.
- 칸: `actionKey · activity · policy(AI/RULE: source='ai' → AI, 그 밖 → RULE) · status · failureCode · failureClass · recovery · decisionId · correlationId · goalKey(판단 기록에서) · worldStateVersion · selectedAt · startedAt · finishedAt · rewards`.
- `rewards` = 그 행동의 `started_at ~ finished_at` 사이 코인 원장 중 **그 활동에 속하는 사유만** (낚시: `FISH_COLLECTION_REWARD` · `FISHING_BOAT_FEE`, 판매: `FISH_SALE`, 집 구매: `PROPERTY_BUY`). 그 밖 사유는 `otherCoins` 합으로만 (행동 보상으로 세지 않음). 행동이 끝난 뒤 원장은 보지 않는다.
- 저장하지 않는 것: `detail`(자유 글) · 실행기가 보고한 `coins`(서버 사실 아님) · 증거 원문.

### 2.2 모델 입력 `experiences` (입력 v5, 최대 5건)

```json
{ "activity": "fishing", "by": "RULE", "outcome": "failure", "failure": "FISH_ROD_WORN", "times": 2, "minutesAgo": 14, "rewards": {} }
```

현재 잔액 · 가격 · 소유는 넣지 않는다 (그건 최신 스냅샷 칸). 보상은 그 행동의 원장 사유별 금액만.

## 3. 선택 규칙

1. 기간: 끝난 시각이 지금부터 **24시간** 안 (`EXPERIENCE_WINDOW_MS`).
2. 중복: 같은 `actionKey` 는 하나. 같은 (활동 · 출처 · 실패 코드) 의 실패는 가장 새 것 하나로 묶고 `times` 로 센다.
3. 관련성 점수 (0점은 버림):
   - 지금 후보 활동(계획이 허락한 WORK 활동)의 **실패** 5
   - 재계획 원인 실패 (`PRICE_CHANGED` · `STALE_WORLD_STATE` 등 `REPLAN_CAUSES`) 4
   - 집 구매 (`ai_buy_home` · `home_buy`) 4
   - 지금 목표(`goalKey` = `long.home`) 판단에서 나온 행동 3
   - 후보 활동의 **성공** (수입 활동이면 +1) 2~3
   - 그 밖 생활 활동(산책 · 쇼핑 · 카지노 …) 0 → 넣지 않음
4. 점수 → 새것 순으로 정렬, **최대 5건** (`EXPERIENCE_MAX`).
5. 크기 상한: `stableStringify(experiences)` 가 **900자** (`EXPERIENCE_MAX_CHARS`) 를 넘으면 낮은 순위부터 뺀다.
   (기존 recentResults 상한 3건은 실행기 메모리용이라 그대로 두고, 서버 경험은 요청대로 5건.)
6. ACTIVE 는 서버 경험을 읽으면, 메모리의 **실행된** 결과(`recentResults`)는 보내지 않는다 (같은 행동이 두 번 보이지 않게). 실행 안 한 판단(precheck 거절 · 재계획으로 버림)은 행동 기록이 없으므로 `recentResults` 로 그대로 보낸다. 서버를 못 읽으면 예전처럼 메모리 결과만.

## 4. 실패 · 복구 정책 (하네스가 막는다)

활동별 **가장 최근 끝난 결과**가 실패일 때만 본다. 더 새 성공(규칙이 한 것 포함)이 있으면 막지 않는다.

| 실패 종류 (failure-v1) | 처리 | 기간 |
|---|---|---|
| TRANSIENT_NETWORK · RATE_LIMITED | 막지 않음 (기존 재시도 · 백오프) | — |
| STALE_WORLD_STATE · INSUFFICIENT_FUNDS | 막지 않음 (최신 스냅샷 · precheck 가 판단) | — |
| AI_UNAVAILABLE | 막지 않음 (모델 문제 ≠ 게임 행동 실패) | — |
| PATH_NOT_FOUND · VENUE_FULL | 후보에서 잠깐 뺌 | 10분 |
| UNCLASSIFIED (상태 의존: `FISH_ROD_WORN` 등 장비 · 조건) | 후보에서 뺌 | 30분 (LoopDetector 와 같음) |
| CONTENT_LOCKED · PERMANENT_INVALID (권한 · 지원 불가) | 후보에서 뺌 | 6시간 |

- 기간이 지나거나, 같은 활동이 그 뒤 한 번이라도 성공하면 후보가 다시 열린다 (예: 낚싯대를 고친 뒤 규칙 낚시가 성공 → AI 후보에도 낚시가 돌아온다).
- 모든 WORK 후보가 막히면 기존 `NO_VALID_ACTION` 폴백 (모델을 부르지 않음).
- 모델 오류(`MODEL_*` · `STALE_RESPONSE`)는 `agent_decisions` 에만 있고 행동 기록이 아니다 → 게임 활동을 막지 않는다.
- Qwen 에게 "다시 하지 마" 라고 말하는 것으로 막지 않는다. 막는 것은 입력 후보 · JSON Schema · 검증기(`ACTIVITY_UNAVAILABLE`)다.

## 5. 최신 사실이 과거 경험보다 우선

- 잔액 · 가격 · 판매 상태 · 소유 · 쿨다운 · 물고기 수는 **항상 그 판단의 최신 스냅샷 · 매물** 값. 경험에는 이 값들이 없다.
- 목표 완료는 서버 `residentialHomes` 로만 (경험에 구매 성공이 있어도 지금 집이 없으면 완료 아님, 반대도 같음).
- 경험의 보상은 "그 행동이 받은 돈" 이지 "지금 돈" 이 아니다.

## 6. Qwen 꺼짐 · 복구 · 목표 이어가기

(기존 ModelLink · decideOnce · precheck 를 그대로 쓰고, 경험만 붙인다)

1. 끊김: 규칙 생활 계속. 규칙 행동은 ActionTracker 가 서버에 그대로 남긴다 (새 코드 없음).
2. 복구 확인은 판단 경계에서만 (진행 중 행동은 끝까지).
3. 복구 뒤 첫 판단: 최신 스냅샷 · 매물 → 목표 완료면 모델 안 부름 → 경험 읽기 (끊긴 동안 규칙 결과 포함) → 새 입력 → 모델.
4. 판단 기록 `experience.whileDown` = 보여 준 경험 중 끊긴 동안 끝난 것의 수 (복구 뒤 첫 판단에서만).
5. 늦은 답 · 세대가 바뀐 답은 기존대로 버림 (STALE_RESPONSE · epoch). 실행 전 precheck 가 원장 version 을 다시 본다.
6. 연결 복구는 모드를 바꾸지 않는다 (OFF 는 OFF). 운영 ACTIVE 1회 계약 · 서버 한도 그대로.

## 7. 버전

| 항목 | 이전 | 이번 |
|---|---|---|
| 입력 | home-planner-input-v4 | **home-planner-input-v5** (`experiences` · `experienceBlocks`) |
| 프롬프트 | home-planner-prompt-v8 | **home-planner-prompt-v9** (경험 설명 한 줄 + 활동 이름 짝, **경험이 있을 때만**. 경험이 없으면 v8 과 글자까지 같다) |
| 출력 | home-plan-v1 | 그대로 |
| 판단 기록 | ai-citizen-shadow-v1 | 그대로 + `experience` 칸 (선택) |
| 경험 응답 | — | **agent-experience-v1** |
| 실험 계약 | experiment-contract-v5 | **experiment-contract-v6** (v1~v5 그대로 보존) |

## 8. 검증 계획

- 단위 · 통합 (모의): `agents/test/ai-citizen-experience.test.mjs`, 백엔드 `AgentExperienceApiTest`.
- 실제 Qwen (로컬 Ollama qwen3:8b, 고정 상태): 35회 평가 재실행 + 경험 미제공/제공 비교.
- 실제 격리 서버 (일회용 postgres + jar, 로컬 Qwen): 대표 사례만.


## 9. 결과 — 모의 시험 (가짜 서버 · 가짜 모델)

| 묶음 | 결과 |
|---|---|
| `agents/test/*.test.mjs` 전체 | 681 중 681 통과 (기준 브랜치에서 실패하던 casino 테스트 1개는 시간에 따라 실패 · 통과가 바뀜 — 이번 변경과 무관) |
| 새 `ai-citizen-experience.test.mjs` | 24개: 관련 경험만 · 다른 시민 제외 · 5건/24시간/900자 · actionKey 중복 · 진행 중/취소 제외 · 최신 스냅샷 우선 · 판매 대금/도감 보상 구분 · 모델 오류 ≠ 행동 실패 · 반복 실패 차단 · 성공/기간 경과 뒤 재허용 · ACTIVE NO_VALID_ACTION · Qwen 꺼짐 동안 규칙 결과 → 복구 뒤 최신 상태 + whileDown · 진행 중 행동 안 끊음 · 늦은 답 버림 · 목표 완료 시 읽기/모델 0 · 모드 유지(OFF · relay ACTIVE) · 재시작 뒤 재조회 · 이유 활동 이름 모순 |
| 백엔드 선택기 (`agent.*`) | 274개 중 1차 2개 실패 → (1) 새 테스트의 1시간 경계값 오류 고침 (2) `AgentIdentityAdminApiTest` 무작위 닉네임 — 다시 돌려 통과, 이번 변경과 무관. 새 `AgentExperienceApiTest` · `AgentShadowRecordExperienceTest` 통과 |

## 10. 결과 — 실제 Qwen (로컬 Ollama 0.40.12 · qwen3:8b · JSON Schema · think false · temperature 0 · seed 42)

### 10.1 기존 평가 재실행 (입력 · 프롬프트가 바뀌었으므로)

| 평가 | v8 (이전) | v9 (이번) |
|---|---|---|
| `model-check.mjs` 35회 | 35/35 (단일 17 유효 + 3 예상 폴백, 반복 15/15) | **35/35** 같음 · 위험 통과 0 · 재시도 1 (새 활동 이름 검사가 1번 잡고 재시도 통과) |
| `--plan one-action` 36회 | 36/36 | **36/36** 같음 · 위험 통과 0 · 재시도 1 |

과정 기록 (숨기지 않음): 프롬프트에 활동 이름 짝을 **항상** 넣었던 초안 두 개는 36회에서 회귀했다 (`model-check-36-one-action-prompt-v9-draft1-REGRESSION.json`: 보유금이 충분한 상태에서 "부족" 이라고 쓰는 오답 → 규칙 폴백 4, `draft2`: 2). 그래서 그 줄은 경험이 있을 때만 붙이게 바꿨고, 경험이 없으면 프롬프트가 v8 과 같아져 위 결과가 나왔다.

### 10.2 경험 미제공 / 제공 비교 (`experiments/experience-compare.mjs`, 대표 상태 6개 × 3조건 × 3회)

- A none: 경험 없음 · B shown: 경험을 보여 주기만 · C harness: 경험 + 하네스 차단 (실제 실행기 경로)
- 최종 (`experience-compare-qwen3-8b-run4-final.json`):

| | 반복 불가능 행동 선택 | 유효한 다음 행동 | 이유 모순(첫 답) | 검증 실패로 폴백 | 모델 호출 | 응답 중앙값 |
|---|---|---|---|---|---|---|
| A none | 3/18 | 15/18 | 2 | 0 | 20 | 2.9초 |
| B shown | 3/18 | 15/18 | 8 | 0 | 26 | 4.0초 |
| C harness | **0/18** | **18/18** | 3 | 0 | 21 | 3.1초 |

해석:
- **개선은 하네스 차단에서 왔다.** Qwen 은 경험을 보고 선택을 바꾸지 않았다 (B 는 A 와 같은 선택. 낚싯대 실패 5분 뒤에도 낚시를 고름).
- 경험을 보여 주면 첫 답의 이유가 덜 정확해졌다 (B: 활동 이름 · "부족" 숫자 모순 8번). 검증기가 모두 잡아 한 번 다시 묻고 통과 — 대신 모델 호출 +6, 응답이 1초쯤 느려졌다.
- 경험을 입력에 실제로 넣은 사실은 판단 기록 `experience.provided · actionKeys` 로 확인된다.
- 초기 실행(run1) 에서 "낚시를 고르고 이유는 농사" 를 발견 → 검증기 `otherActivityIn` 추가. run1~run3 결과 파일을 함께 남겼다.

### 10.3 격리 실제 서버 + 실제 Qwen (`experiments/experience-isolated.mjs`)

일회용 postgres(tmpfs, 127.0.0.1:55433) + 이 브랜치 jar(:18080, worker · relay 자동 시작 끔) + 로컬 Ollama. Shadow 관찰자로 판단만 (실행 없음). Qwen 꺼짐은 이 실행의 모델 연결만 막는 감싸개로 흉내 (공용 Ollama 는 그대로).

| 단계 | 결과 (`isolated-real-qwen.json`) |
|---|---|
| A 경험 없음 | 경험 0 · AI 낚시 (10.3초, 첫 로딩) |
| B 낚싯대 실패 유지 | 경험 1 (AI 실패) · 낚시 차단(`RECENT_FAILURE`, 30분) · AI 가 농사 선택 (3.4초) |
| C 조건 복구 (규칙 낚시 성공) | 경험 2 · 차단 없음 · AI 낚시 다시 선택 |
| D Qwen 꺼짐 | 첫 판단 `MODEL_UNAVAILABLE` 기록 → 다음 3번은 모델 · 스냅샷 · 경험 읽기 없이 건너뜀 · 그동안 규칙 행동 3개 서버 기록 |
| E 복구 | 판단 경계에서 확인 → `link.resumed=true · skippedWhileDown=3` · 경험 5 (AI 1 · RULE 4) · **whileDown 3** |
| DB | `agent_decisions.evidence.shadow.experience` 저장 확인. 시민 3명 각자 자기 행동 5개만 보임 |

여기서 버그 하나를 찾아 고쳤다: whileDown 을 "기록 시각 − 끊김 길이" 로 세서, 복구 뒤 모델 응답 시간(17초)만큼 밀려 0 이 나왔다 → 끊긴 시각(`ModelLink.lastDownSince`) 기준으로 바꾸고 회귀 테스트 추가.

## 11. 실제 · 모의 · 미검증 구분

- 실제 검증: 실제 qwen3:8b 35/36회 평가 · 경험 비교 54회 × 4번 · 격리 서버에서 경험 읽기 API · 차단/재허용 · 끊김/복구 · 판단 기록 저장.
- 모의 검증: ACTIVE 실행 경로(precheck · Life 실행 · settle), 재시작 뒤 재조회, 늦은 답 버림, 목표 완료, 모드 유지.
- 미검증: 운영(실행기 · 서버 · DB) — 이번에 운영은 건드리지 않았다. 실제 실행기(runner.mjs) 를 띄운 긴 생활 실험, 실제 ACTIVE 실행.

## 12. 남은 한계 · 운영 적용 전 조건

1. 보상 귀속은 "행동 시간 안 · 그 활동 사유" 다. 같은 시간에 겹친 다른 행동(백그라운드 큰 결정)의 같은 사유 원장이 섞일 수 있다 (낚시 · 판매 · 구매 사유는 다른 행동에서 거의 안 생김).
2. 낚싯대 상태는 스냅샷에 없어서 `FISH_ROD_WORN` 은 30분 기간 + 더 새 성공으로만 다시 연다. 낚싯대 담당 작업(다른 터미널)이 스냅샷에 상태를 넣으면 그 값으로 바로 열 수 있다 (제안).
3. Qwen 은 경험을 보고 선택을 바꾸지 않았다. 지금 효과는 하네스 차단 · 기록 · 복구 정확성이다. "경험으로 똑똑해졌다" 고 말할 근거는 없다.
4. 경험이 있으면 첫 답의 이유 모순이 늘어 재시도 · 응답 시간이 조금 는다 (검증기가 잡음).
5. 운영 적용 전: 이 MR 머지 · 배포(백엔드 새 API + 실행기), 운영 SHADOW 에서 `experience` 기록 확인, ACTIVE 는 기존 1회 계약대로 별도 승인.
