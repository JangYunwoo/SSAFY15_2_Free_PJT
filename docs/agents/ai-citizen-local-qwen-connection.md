# AI 시민 로컬 Qwen 연결 · 끊김 · 복구 (신일 SHADOW)

> 상태: 코드 · 시험 · 격리 연결 검증 (2026-11-11). **운영 연결은 이 문서의 11절 절차 전까지 미검증.**
>
> 기준: `origin/master` `95eedae4a6e5b0a60f9eae5be71d1790418ef10a` (8단계 !2079 포함) · 브랜치 `codex/ai-citizen-local-qwen-connection` · worktree `C:\S15P31B206-qwen`
>
> 앞 단계: [ai-citizen-shadow-mode.md](ai-citizen-shadow-mode.md) · [ai-citizen-three-citizens.md](ai-citizen-three-citizens.md) · 공통 계약 [core-contract.md](core-contract.md)

쉽게 말하면: **운영 서버의 신일은 지금처럼 규칙으로 산다. 내 PC 의 Qwen 이 켜져 있으면 같은 상태를 보고 "나라면 이걸 하겠다" 를 기록만 한다.
Qwen 이 꺼지면 기록만 멈추고 생활은 그대로, 다시 켜지면 하던 일을 마친 뒤 최신 상태로 다시 기록한다.**

## 1. 모델 호출 주체와 연결 구조

조사 결과 Planner 모델 호출은 **에이전트 실행기(`agents/runner.mjs`)** 에서 나간다 (`shadow.mjs` · `active.mjs` → `local-model.mjs` `ollamaClient`).
운영 실행기는 EC2 의 Docker 컨테이너(`seoulisland-agents`, `agents/ops/install-ec2.sh`) 안에서 돌고, GPU 가 없다. 기존 코드는 `127.0.0.1` Ollama 만 허락했으므로
운영에서는 지금까지 모델에 닿을 길이 없었다 (그래서 운영은 OFF).

선택한 구조 — **기존 인증된 NPC 릴레이 재사용** (새 터널 · 포트 · 서비스 없음):

```text
EC2 Docker: agents/runner.mjs (신일, AI_CITIZEN_MODE=SHADOW · AI_CITIZEN_MODEL_TRANSPORT=relay)
   │ 이미 로그인한 에이전트 세션 (HTTPS, 새 비밀 없음)
   ▼
EC2 게임 서버: POST /api/v1/agent/ai-citizen/planner-model   (AgentAiCitizenPlannerRelay)
   │  허락한 시민 UUID 의 에이전트만 · 모델 qwen3:8b · 옵션 고정 · 기존 AgentAiGate(LOW · 분당 상한 · 장애 차단)
   ▼
기존 NPC 릴레이 줄 (NpcRelay, 낮은 줄 — 플레이어 NPC 대화가 먼저)
   ▲  /api/internal/v1/npc-llm/claim  (PC 가 바깥으로 먼저 연결 · HTTPS · 기존 WORKER_CREDENTIALS)
   │
내 PC: npc-relay/relay.py → 127.0.0.1:11434 Ollama (qwen3:8b, JSON Schema, think:false, temperature 0, seed 42)
```

| 조건 | 어떻게 지키나 |
|---|---|
| Ollama 원본 포트 비공개 | Ollama 는 PC 의 127.0.0.1 에만. PC 가 서버로 **나가는** 연결만 있다 (인바운드 포트 · 방화벽 변경 없음) |
| 암호화 | 실행기 → 서버, PC → 서버 모두 기존 HTTPS (운영 nginx `/api/`) |
| 인증 | 실행기: 기존 에이전트 로그인 세션 + 서버의 시민 UUID 허락 목록. PC: 기존 `WORKER_CREDENTIALS` (`X-Worker-Id` · `X-Worker-Secret`) |
| 비밀 | 새 비밀 없음. 기존 비밀은 EC2 `.env` · PC `.env` 에만 (저장소 · 로그 · MR 에 쓰지 않음) |
| 운영 DB 자격증명 | 모델 쪽(PC · relay.py)에는 가지 않는다. 릴레이 작업에는 메시지 · 모델 · 형식 · 옵션만 (`NpcRelay.PLAN_KEYS`) |
| 브라우저 | 모델 연결 API 는 허락한 시민 **에이전트 세션** 만 (사람 계정 403 `NOT_AN_AGENT`) |
| 모델 서버는 게임 API 실행 안 함 | relay.py 는 claim · complete · fail 세 내부 API 만 부른다 |
| 설정이 없으면 규칙 | 서버 기본 `app.agents.ai-citizen.relay.enabled=false` (503 `AI_CITIZEN_RELAY_OFF`) · 실행기 기본 `AI_CITIZEN_MODE=OFF` · 릴레이 PC 없음 → 503 `MODEL_UNAVAILABLE` → 규칙 |

검토했지만 고르지 않은 것: **SSH 역방향 터널** (PC → EC2 `ssh -R 127.0.0.1:<포트>:127.0.0.1:11434`). 실행기가 Docker 브리지 안이라
EC2 호스트 loopback 에 닿으려면 sshd `GatewayPorts` 변경이나 컨테이너 네트워크 변경이 필요하고, 그 리스너는 같은 호스트의 다른 컨테이너에도 인증 없이 열린다.
기존 릴레이는 이런 변경 없이 같은 조건을 만족한다.

## 2. 기존 기능 재사용 범위

| 재사용 | 어디 |
|---|---|
| Planner 입력 · 프롬프트 v8 · 입력 v3 · `home-plan-v1` JSON Schema · 검증기 · `askPlanner` | `home-planner.mjs` · `local-model.mjs` (계약 그대로) |
| OFF · SHADOW · ACTIVE · 시민 UUID 허락 | `shadow.mjs` `resolveShadowMode` (relay 일 때 규칙 두 줄 추가) |
| 판단 기록 · 타임라인 | 기존 `POST /api/v1/agent/decide` 의 `shadow` 칸 (+ `link` 칸) · 7단계 타임라인 |
| 장애 차단 · 우선순위 · 분당 상한 · 호출 기록 | 서버 `AgentAiGate.think` (LOW, `agent_ai_calls` 에 글자 수만) |
| 백오프 | `agents/core/rate-gate.mjs` `limitBackoffMs` (60초 → 5분, 서버 장애 차단과 같은 범위) |
| GPU PC 연결 · 인증 · 여러 PC · 실패 재배정 | `NpcRelay` · `NpcRelayController` · `WorkerAuthFilter` · `npc-relay/relay.py` (**수정 없음**) |

새로 만든 것은 연결 상태 관리자(`agents/ai-citizen/model-link.mjs`)와 서버 연결 API 하나(`AgentAiCitizenPlannerRelay` · `AgentAiCitizenPlannerController`) 뿐이다.
새 Gateway · 큐 · 폴백 시스템은 없다.

## 3. 모드와 연결 상태

| 운영자가 고른 모드 (`AI_CITIZEN_MODE`) | 모델 연결 상태 (`ModelLink.state`) |
|---|---|
| OFF (기본) · SHADOW · ACTIVE | AVAILABLE (사용 가능) · DISCONNECTED (연결 끊김) · RECOVERING (복구 확인 중) |

- 둘은 다른 객체가 갖는다. `model-link.mjs` 는 모드를 읽지도 바꾸지도 않는다 → Qwen 이 꺼져도 SHADOW 설정은 그대로, 다시 켜져도 OFF 는 OFF (OFF 면 연결 객체 자체가 없다).
- **relay(운영 연결) + ACTIVE = OFF** (`ACTIVE_RELAY_FORBIDDEN`). 격리 로컬 표시(`AI_CITIZEN_ACTIVE_ENV=isolated-local`)가 있어도 마찬가지. 기존 운영 ACTIVE 차단(로컬 게임 서버 확인 · 서버 `active.enabled=false`)도 그대로.
- relay 는 **기본 시민(`AI_CITIZEN_PLAYER_ID`) 한 명만**. `AI_CITIZEN_CITIZENS`(세연 · 진우)는 relay 에서 무시된다. 서버도 `player-ids` 목록 밖이면 403.
  나중에 늘릴 때는 서버 `player-ids` 에 UUID 를 더하고 실행기 쪽 relay 대상 규칙을 바꾸는 후속 작업이 필요하다 (같은 API · 같은 연결 객체 재사용).

## 4. 꺼짐 · 복구 동작

```text
판단 경계(Life.next → observe)            모델 연결
 ├─ AVAILABLE   → 최신 스냅샷 · 매물 → 입력 → 모델(시간 제한) → 검증 → 판단 기록 (규칙 행동은 기다리지 않음)
 ├─ 실패        → 연결 실패(MODEL_UNAVAILABLE · MODEL_TIMEOUT · MODEL_AUTH) 면 바로 DISCONNECTED, 모델 오류는 3번 연속이면
 │                 그 판단은 RULE 폴백 기록 한 번 (fallback.code · link.failureCode)
 ├─ DISCONNECTED → 백오프 전: 스냅샷 · 모델 호출 없이 건너뜀 (숫자만 셈, 로그 없음)
 │                 백오프 뒤: 이 판단 경계에서 probe 한 번 (질문 없이 연결만 확인, 10초 이내)
 │                    실패 → 다음 백오프 (60 → 120 → 240 → 300초 상한)
 │                    성공 → RECOVERING → 같은 판단 경계에서 최신 스냅샷 · 매물로 새 입력 → 모델 성공 → AVAILABLE
 │                           판단 기록 link.resumed=true · downMs · skippedWhileDown (한 번만)
 └─ 목표 완료(사는 집 > 0) → 모델을 부르지 않는다 (로그 한 번)
```

- **시간 제한 · 취소**: 호출마다 `AI_CITIZEN_TIMEOUT_MS`(기본 20초) — 넘으면 AbortSignal 로 취소(direct) 하고 끊김으로 본다. 서버 쪽 relay 제한은 `app.agents.ai-citizen.relay.timeout-ms`(기본 15초).
  타임아웃은 같은 판단에서 **다시 묻지 않는다** (예전엔 구조 오류처럼 1번 더 물어 최대 40초를 기다렸다). 구조 오류(깨진 JSON 등)는 예전처럼 1번 더.
- **쌓이지 않음**: 관찰자는 한 번에 하나 (앞 판단이 돌면 건너뜀) · 연결 객체도 한 번에 하나(`MODEL_BUSY`) · 서버 낮은 줄 상한 2 (`THINK_MAX`, NPC 생각과 공유) · `AgentAiGate` LOW 는 기다리는 호출이 있으면 건너뜀.
- **진행 중 행동을 끊지 않음**: 연결 객체에는 타이머 · 훅이 없다. 복구 확인은 `observe()`(= 앞 행동이 끝나고 다음 행동을 고르는 순간)에서만 한다.
- **오래된 답 폐기**: 시간 제한 · 취소 뒤 도착한 답은 표(ticket) · 세대(epoch)가 맞지 않아 버린다(`stats.stale`). 판단 중 계정 · 모드가 바뀌면 그 판단은 기록하지 않는다(`MODE_CHANGED`).
  예전 계획을 다시 실행하지 않는다 — 판단은 매번 그 순간의 스냅샷으로 새로 만든다.
- **모델 실패 ↔ 게임 행동 실패**: 모델 실패는 판단 기록의 `ai.code` · `fallback.code` · `link.failureCode` 에, 게임 행동 실패는 기존 행동 기록(`agent_action_runs`)에 따로 남는다.
- **로그**: 상태가 바뀔 때만 한 줄 (`모델 연결 끊김` · `복구 확인 중` · `연결 복구`). 판단 기록은 끊긴 뒤 첫 실패 한 번.
- **서버 쪽**: 릴레이 PC 가 없으면 `AgentAiGate` 를 부르지 않고 바로 503 → PC 꺼짐이 다른 에이전트 AI 의 장애 차단을 열지 않는다.

## 5. 환경변수 · 설정

실행기 (EC2 `/srv/seoulisland-agents/.env` 또는 로컬 실행기 환경):

| 변수 | 기본 | 뜻 |
|---|---|---|
| `AI_CITIZEN_MODE` | `OFF` | OFF · SHADOW (relay 에서 ACTIVE 는 OFF) |
| `AI_CITIZEN_PLAYER_ID` | 없음 | 신일 계정 UUID (없으면 OFF) |
| `AI_CITIZEN_TARGET_HOME_ID` | 없음 | 목표 집 parcel id (Shadow 입력의 목표 집) |
| `AI_CITIZEN_MODEL_TRANSPORT` | `direct` | `direct` = 이 PC 의 Ollama(127.0.0.1만) · `relay` = 게임 서버 Planner 연결 |
| `AI_CITIZEN_TIMEOUT_MS` | 20000 | 판단 한 번의 모델 시간 제한 (relay 는 서버 제한 15초보다 길게) |
| `AI_CITIZEN_PROBE_MIN_MS` · `AI_CITIZEN_PROBE_MAX_MS` | 60000 · 300000 | 끊긴 뒤 복구 확인 간격 (백오프) |

게임 서버 (EC2 백엔드 환경, Spring 설정):

| 설정 (env) | 기본 | 뜻 |
|---|---|---|
| `app.agents.ai-citizen.relay.enabled` (`APP_AGENTS_AI_CITIZEN_RELAY_ENABLED`) | false | 연결 API 켜기 |
| `app.agents.ai-citizen.relay.player-ids` (`APP_AGENTS_AI_CITIZEN_RELAY_PLAYER_IDS`) | 없음 | 허락한 시민 UUID (쉼표) |
| `app.agents.ai-citizen.relay.model` | `qwen3:8b` | 고정 모델 (다른 이름 요청은 400) |
| `app.agents.ai-citizen.relay.timeout-ms` | 15000 | 릴레이 대답 제한 (1~30초) |
| `app.npc.mode` (`NPC_MODE`) | `direct` | **`relay` 여야** 릴레이 줄이 있다 (아니면 503 `MODEL_UNAVAILABLE`) |
| `app.worker.credentials` (`WORKER_CREDENTIALS`) | 없음 | 기존 PC 인증 (값은 출력하지 않음) |

GPU PC (`.env`, 기존 relay.py 그대로): `NPC_RELAY_SERVER=https://<게임 서버>` · `WORKER_CREDENTIALS=<서버와 같은 값>` · Ollama 에 `qwen3:8b`.

## 6. 로컬 Qwen 켜기 · 끄기

켜기 (PC):
1. `ollama list` 에 `qwen3:8b` 확인 (없으면 `ollama pull qwen3:8b` — 사용자가 직접).
2. `py -3.11 npc-relay/relay.py` (또는 로컬 서버를 켜면 같이 켜짐). 로그 `NPC 릴레이 시작` · 서버 로그 `NPC 릴레이 연결됨: <PC 이름> kind=chat`.
3. 신일 실행기 로그에 `복구 확인 중` → `연결 복구` 가 뜨면 다음 판단부터 Shadow 기록이 이어진다 (최대 5분 + 판단 한 번).

끄기 (PC): relay.py 를 끈다 (Ctrl+C). 30초 안에 서버가 PC 없음으로 보고, 신일은 다음 판단에서 `연결 끊김` 한 줄 뒤 규칙으로만 산다.
Ollama 를 끌 필요는 없다 (다른 프로그램이 쓸 수 있으니 그대로 둔다).

## 7. 기본 OFF 와 SHADOW 준비 (운영)

1. 이 MR 머지 · 배포 (백엔드 · 실행기). 배포만으로는 아무것도 바뀌지 않는다 (서버 `relay.enabled=false`, 실행기 OFF).
2. 신일 계정 · 카드 확인 (기존 관리자 카드 등록 경로). UUID 를 기록한다.
3. 서버: `APP_AGENTS_AI_CITIZEN_RELAY_ENABLED=true` · `APP_AGENTS_AI_CITIZEN_RELAY_PLAYER_IDS=<신일 UUID>` · `NPC_MODE=relay` 확인 → 백엔드 재시작.
4. 실행기 `.env`: `AI_CITIZEN_MODE=SHADOW` · `AI_CITIZEN_PLAYER_ID=<신일 UUID>` · `AI_CITIZEN_TARGET_HOME_ID=<목표 집>` · `AI_CITIZEN_MODEL_TRANSPORT=relay` → 실행기 재시작.
5. PC 에서 relay.py 를 켠다 (6절).

**운영 ACTIVE 는 여전히 차단**된다: relay + ACTIVE = OFF, ACTIVE 는 로컬 게임 서버 주소에서만, 서버 `app.agents.ai-citizen.active.enabled` 기본 false. 운영 ACTIVE 허용은 별도 후속 작업이다.

## 8. 연결 해제 · 원상복구

1. 실행기 `.env` 에서 `AI_CITIZEN_MODE=OFF` (또는 줄 삭제) → 실행기 재시작. 신일은 규칙 생활 그대로.
2. 서버 `APP_AGENTS_AI_CITIZEN_RELAY_ENABLED=false` (또는 삭제) → 다음 백엔드 재시작 때 반영 (그 전에도 1 로 요청이 오지 않는다).
3. PC relay.py 를 끈다. 이미 남은 판단 기록은 타임라인에 그대로 둔다 (지우지 않는다).
