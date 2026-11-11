# AI 시민 3B: Shadow Mode 실제 형태 관찰 (강신일 · 격리 로컬)

> 상태: 관찰 · 작은 수정 완료 (2026-11-11). 판정: **PASS (이 브랜치의 수정 포함)**. 4단계는 시작하지 않음.
>
> 기준: `origin/master` `8d2d4f35358062ed02f9ee8f846e09764eccd36e` (3단계 !2031 `9d309861f` 포함) · 브랜치 `codex/ai-citizen-shadow-observation`
>
> 앞 단계: [ai-citizen-shadow-mode.md](ai-citizen-shadow-mode.md)

운영 서버 · 운영 DB · 운영 EC2 환경변수 · RunPod · 원격 GPU · ACTIVE 는 쓰지 않았다. AI 추천은 한 번도 실행되지 않았다.

## 1. 격리 환경

| 항목 | 값 |
|---|---|
| DB | Docker `postgres:16` 일회용 컨테이너 (`127.0.0.1:55432`, 데이터는 tmpfs — 끄면 사라짐). 기존 개발 DB(`seoulisland-postgres`)는 건드리지 않음 |
| 서버 | 이 브랜치의 백엔드 jar, `127.0.0.1:18080`, local 프로필. GPU 차량 워커 · NPC 중계 자동 실행은 끔. 에이전트 로그인 id 는 이 프로세스 환경변수로만 (`kang3b,daesan01`) |
| 실행기 | `agents/` 를 임시 폴더로 **그대로 복사**해 실행 (`runner.mjs`). 강신일 카드는 복사본 `cards/` 와 격리 DB `agent_cards` 에만 (`spot` 만 채움) |
| 계측 | `node --import instrument.mjs` (임시 폴더에만, 저장소에 넣지 않음) — 코드는 바꾸지 않고 fetch · WebSocket.send · `ShadowObserver.observe/run` · `Life.choose/execute` 를 감싸 "Shadow 안에서 보낸 요청인가" 를 적음 |
| 모델 | 로컬 Ollama `qwen3:8b` (JSON Schema · think:false · temperature 0 · seed 42). 사례 D · E 는 `127.0.0.1:11500` 로컬 중계에서 응답 없음 · 연결 끊김 · 깨진 JSON · 허용 밖 행동으로 바꿈 |
| 설정 | 로컬 실행기에만 `AI_CITIZEN_MODE=SHADOW`, `AI_CITIZEN_PLAYER_ID=<격리 DB 강신일 UUID>`, `AI_CITIZEN_TARGET_HOME_ID=<GARDEN-HOME>` |

초기 상태 (격리 DB 에서만): 강신일 보유금 1,500 · 집 0 · 대출 0 · 목표 집 `GARDEN-HOME` 2,000 AVAILABLE · 대안 `BUKCHON-HOME` 2,200 · 그 밖 1,500 이하 매물 없음(모두 DISABLED). 필수 활동(운전면허 · 첫 게임)은 격리 DB 에 끝난 것으로 넣음 — 넣지 않으면 줄에 있는 필수 일만 하느라 규칙 선택(=Shadow 관찰 시점)이 오지 않았다.

실제 형태 스냅샷 예 (`GET /api/v1/agent/world-snapshot`): `world-state-v2` · version 1 · ledger 1 · identity(playerId · 강신일) · presence(online false · stale true) · economy(coins 1500 · loans 0 · homes 0) · goals · runtime(aiAvailability AI) · recentEvents.

## 2. 사례 결과

| 사례 | 규칙 선택 (실제 실행) | AI 추천 · 검증 | 상태 변화 (AI 때문) |
|---|---|---|---|
| A 정상 | 낚시 (WORK fishing) | WORK fishing · 통과 · "470냥 부족" (로그인 직후 퀘스트 보상 30 → 1,530) | 0 |
| B 같은 선택 | 낚시 | WORK fishing · `sameChoice=true` · 실제 행동 1회 (`agent_action_runs` 1행, source rule) | 0 |
| C 다른 선택 | 물고기 팔기 → 3,336 | **BUY_PROPERTY 목표 집 · 통과** (돈이 충분해짐). 구매 호출 0 · 소유 0 · 집은 AVAILABLE 그대로 | 0 |
| C 다른 선택 2 | 미니게임 | WORK farming · 통과 · `sameChoice=false` | 0 |
| D 응답 없음 | 농사 (그대로 진행) | `MODEL_TIMEOUT` (20초 × 2회 = 40초, 뒤에서) · 폴백 RULE | 0 |
| D 연결 끊김 | 산책 | `MODEL_ERROR` · 폴백 RULE | 0 |
| E 깨진 JSON | 낚시 | `NOT_JSON` (다시 묻기 1회 후) · 폴백 RULE | 0 |
| E 허용 밖 | 산책 | BUY_PROPERTY `HACK-999` → `UNKNOWN_PROPERTY` · 실행 경로로 안 감 | 0 |
| F 다른 시민 (돼산) | 기존 규칙만 | 수정 전: 계정 확인용 스냅샷 1회 후 꺼짐 · AI 0 · 기록 0. **수정 후: Shadow 요청 0회** | 0 |
| G 집값 2,600 | 낚시 · 농사 | 보유금 1,500 → `shortfall 1,100` · WORK farming 통과. 고친 뒤 "1070냥이 부족해 농사로" (숫자 반영) | 0 |
| G 이어서 | 미니게임 | 보유금 2,348 → 대안 2,200 `BUY_PROPERTY` 통과 (`targetChange`) · 구매 0 | 0 |

전체 (격리 DB 끝 상태): Shadow 판단 기록 19건, 모두 강신일 · 다른 시민 0건 · `aiExecuted≠false` 또는 `executedPolicy≠RULE` 0건 · **19건 모두 같은 correlationId 의 실제 규칙 행동 기록(`agent_action_runs`)과 이어짐**. 소유 자산은 규칙 농사가 산 텃밭(FARMTOWER-0001, 500) 1개뿐.

## 3. 안전 (계측으로 센 값, 강신일 Shadow 안)

| 항목 | 값 |
|---|---|
| Shadow 가 보낸 게임 요청 | world-snapshot · properties · decide 만 (각 19회) — 허용 목록 밖 0 |
| 구매 · 이동 · 수입 활동 API · 행동 기록 · 대출 | 0 |
| Idempotency-Key | 0 |
| 섬 소켓 전송 (이동) | 0 |
| observe 반환이 규칙 선택과 같은 객체 | 19/19 |
| Shadow 밖에서 실행기가 부른 모델 | 0 |
| ACTIVE | 쓰지 않음 (설정 값 SHADOW 만) |

참고: 행동 기록의 `source=ai` 는 Qwen 이 아니라 **기존 서버 판단(kanana, `AgentMind`)** 이 고른 규칙 쪽 선택이다. Shadow 기록에도 `rule.source=ai` 로 남는다.

## 4. 성능

| 항목 | 값 |
|---|---|
| 규칙 선택 → 실행 시작 | 0.35 ~ 0.88ms (중앙 0.5ms) — AI 를 기다리지 않음 |
| observe 반환 | 최대 0.52ms |
| AI 응답 (한 번 호출, 검증 포함) | 9.3 ~ 15.7초 (평균 10.4초) |
| 원인 | GPU 8GB(RTX 4060)에 8B 모델이 하나만 올라감 → 서버 kanana 와 qwen 이 번갈아 내려감. qwen 로딩 7.1초, 올라와 있을 때 짧은 호출 0.28초 |
| 타임아웃 | 사례 D 1건 (의도) |
| 겹침 | 실제 실행 중 판단이 겹친 적 0 (`skipped` 0). 겹침 건너뛰기는 단위 테스트 9-1 로 확인 |

## 5. 찾은 문제와 수정 (작은 수정만)

1. **스냅샷 변환 — 텃밭이 "집"으로 셈**: `economy.homes` 는 부동산 전체. 규칙이 텃밭(500)을 사자 Planner 가 "집 마련 완료"로 읽어 `REPORT_RESULT DONE` 만 허용. → 스냅샷에 `economy.residentialHomes` (HOME · APARTMENT · OFFICETEL) 추가, Planner 는 이것을 씀 (없는 예전 서버면 `homes`). `homes` 는 그대로. 마이그레이션 없음.
2. **다른 시민도 스냅샷 1회 읽음**: 관찰자가 첫 스냅샷에서야 계정을 확인. → 실행기가 로그인 응답의 계정 id 로 `identify()`, 강신일이 아니면 관찰자를 버림 (Shadow 요청 0).
3. **이유에 `{shortfall}` 그대로**: 프롬프트 v5 의 예시 JSON 을 모델이 베낌. 첫 수정(검증기 거절만)으로는 3건 중 1건이 두 번 다 자리표시 → 폴백이었다. → **근본 수정 (프롬프트 v6)**: 예시 JSON · 예시 문장 제거, 숫자는 입력 칸 이름으로만 가리킴, 이유는 한국어(영어 이름 금지). 검증기 `reasonProblem`: 자리표시 → `REASON_PLACEHOLDER`, 이유의 숫자 · 부족 금액이 서버 값과 다르면 `REASON_MISMATCH` (한 번만 다시 묻고, 그래도 틀리면 규칙 폴백). 자세히: [ai-citizen-home-planner-contract.md](ai-citizen-home-planner-contract.md) 12절.

### 5.1 v6 재확인

- 35회 모델 평가: 일치 35/35 · 자리표시 0 (재시도 전 첫 답 포함) · 최종 불일치 0 · 재시도 1 · 실행 0 · 응답 중앙 2.6초.
- shortfall 500 · 1,100: "목표 집까지 부족한 돈 500을 번다" · "… 1100을 번다" (반복 3회씩 같음).
- 사례 G 실제 형태 (새 일회용 DB · 실제 실행기 · qwen3:8b · v6): 판단 5건, 이유의 부족 금액이 매번 서버 값과 같음 (1,070 · 1,760 · 499 · **보유금 1,500 → 1,100** "목표 집까지 부족한 돈 1100을 번다"), 돈이 충분해진 한 번은 목표 집 구매 추천 → 구매 0. 자리표시 · 영어 이름 0 · 다른 시민 0 · AI 실행 0 · 5건 모두 correlationId 로 실제 규칙 행동과 연결 · 규칙 행동 시작 0.55~0.78ms.

## 6. 남은 것 (구현하지 않음 · 제안)

- `agents/ai-citizen/experiments/experiment-contract-v1.json` (다른 MR, master 에 이미 있음)은 `home-planner-prompt-v5` 를 적어 둠 → v6 으로 맞출지 그 계약 주인이 정해야 함 (테스트는 서로 묶여 있지 않음).
- 모델 자리: 운영에서도 서버 AI 모델과 같은 GPU 를 쓰면 매번 로딩. Shadow 는 기다리지 않아 안전하지만, ACTIVE 전에 전용 자리 또는 같은 모델 사용 결정 필요.
- 기억 · 결과 연결: Shadow 판단 기록의 `result` 칸은 비어 있다 (실행기는 규칙 판단 id 에만 결과를 씀). 지금은 correlationId 로 `agent_action_runs` 와 이어 조회. 다음 단계에서 판단 기록에 실제 결과를 붙이거나 조회 API 로 묶기. 과거 결과를 다음 AI 판단에 넣는 기능은 하지 않음.
- 규칙 `reasonCode` 가 서버 AI 선택일 때도 `RULE_SELECTED` 로 남음 (`rule.source=ai` 로 구분은 됨).
- 실제 서버 확인: 운영 강신일 UUID · 서버 AI 모드에서의 규칙 출처 · 실행기 기계의 Ollama 유무 · 운영 퀘스트 보상 때문에 보유금이 1,500 에서 바로 바뀌는 점.
