# AI 시민 로컬 Qwen 연결 · 끊김 · 복구 (신일 SHADOW)

> 상태: 코드 · 시험 · 격리 연결 검증 (2026-11-11), A안(plan 전용 작업 분리) 격리 재검증 (2026-11-12, 13절), **운영 SHADOW 연결 · 끊김 · 복구 검증 (2026-11-12 09:16~09:33 KST, 14절)**. 지금 운영은 OFF.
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
   │  허락한 시민 UUID 의 에이전트만 · 모델 qwen3:8b · 옵션 고정 · Planner 전용 AgentAiGate 인스턴스(LOW · 분당 상한 · 장애 차단)
   ▼
기존 NPC 릴레이 (NpcRelay) 의 **plan 전용 작업 종류** — NPC 작업(chat · stt · tts · embed)과 섞이지 않음 (A안)
   ▲  /api/internal/v1/npc-llm/claim kinds=[plan]  (PC 가 바깥으로 먼저 연결 · HTTPS · worker 인증)
   │
판단 전용 PC: npc-relay/relay.py NPC_RELAY_PLAN_ONLY=true → 127.0.0.1:11434 Ollama (qwen3:8b, JSON Schema, think:false, temperature 0, seed 42)
```

**A안 (2026-11-12, 운영 확인 뒤)**: 운영 `NPC_MODE` 는 relay 인데 붙은 NPC 릴레이 PC 가 0대라 NPC 대화는 고정 대사 · 다른 시민의 서버 AI 는 규칙이다.
처음 구조(Planner 를 NPC 대화 `chat` 줄의 낮은 작업으로)로 PC 를 붙이면 그 PC 가 NPC 대화 · 다른 시민 판단 · 말 벡터 · 목소리까지 가져가 운영 동작이 바뀐다.
그래서 Planner 를 **plan 이라는 따로 된 작업 종류**로 넣고, 판단 전용 relay.py 만 plan 을 가져가게 했다.

| 분리 | 어떻게 |
|---|---|
| 판단 전용 PC 는 NPC 작업을 안 가져감 | `NPC_RELAY_PLAN_ONLY=true` 면 plan 줄만 돈다 (대화 · 벡터 · 목소리 줄 0). claim 에 kinds=[plan] 만 보낸다 |
| NPC PC · 예전 relay.py 는 plan 을 안 가져감 | 일반 relay.py 에는 plan 줄이 없다. 예전 판(master) relay.py 는 chat · embed · voice 만 달라고 한다 (격리에서 확인) |
| 판단 전용 PC 는 NPC PC 로 안 셈 | NPC 대화 자리(`capacity`) · NPC 릴레이 연결(`online()`) · 공용 AI 상태(`relayOnline`)는 chat 을 받는 PC 만 센다. 판단 전용 PC 는 자리 0 을 알린다 |
| 신일 판단의 지연 · 실패가 다른 차단기에 안 닿음 | NPC 대화 차단기(`NpcBreaker`)는 NPC 대화 결과만 센다. Planner 관문은 공용 `AgentAiGate` 빈이 아닌 **전용 인스턴스** |
| 판단 줄 상한 | plan 작업 대기 최대 2 (`PLAN_MAX`), 넘으면 바로 거절 |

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
| 장애 차단 · 우선순위 · 분당 상한 · 호출 기록 | 서버 `AgentAiGate` 코드 (Planner 전용 인스턴스: 동시 1 · 대기 2 · 시민 분당 6 · 전체 분당 30, LOW, `agent_ai_calls` 에 글자 수만) |
| 백오프 | `agents/core/rate-gate.mjs` `limitBackoffMs` (60초 → 5분, 서버 장애 차단과 같은 범위) |
| GPU PC 연결 · 인증 · 여러 PC · 실패 재배정 | `NpcRelay` · `NpcRelayController` · `WorkerAuthFilter` · `npc-relay/relay.py` (plan 작업 종류 · 판단 전용 모드만 추가, NPC 경로는 그대로) |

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
- **쌓이지 않음**: 관찰자는 한 번에 하나 (앞 판단이 돌면 건너뜀) · 연결 객체도 한 번에 하나(`MODEL_BUSY`) · 서버 plan 줄 상한 2 (`PLAN_MAX`, NPC 줄과 따로) · Planner 전용 관문 LOW 는 기다리는 호출이 있으면 건너뜀.
- **진행 중 행동을 끊지 않음**: 연결 객체에는 타이머 · 훅이 없다. 복구 확인은 `observe()`(= 앞 행동이 끝나고 다음 행동을 고르는 순간)에서만 한다.
- **오래된 답 폐기**: 시간 제한 · 취소 뒤 도착한 답은 표(ticket) · 세대(epoch)가 맞지 않아 버린다(`stats.stale`). 판단 중 계정 · 모드가 바뀌면 그 판단은 기록하지 않는다(`MODE_CHANGED`).
  예전 계획을 다시 실행하지 않는다 — 판단은 매번 그 순간의 스냅샷으로 새로 만든다.
- **모델 실패 ↔ 게임 행동 실패**: 모델 실패는 판단 기록의 `ai.code` · `fallback.code` · `link.failureCode` 에, 게임 행동 실패는 기존 행동 기록(`agent_action_runs`)에 따로 남는다.
- **로그**: 상태가 바뀔 때만 한 줄 (`모델 연결 끊김` · `복구 확인 중` · `연결 복구`). 판단 기록은 끊긴 뒤 첫 실패 한 번.
- **서버 쪽**: 판단 전용 PC 가 없으면 관문을 부르지 않고 바로 503. 관문은 Planner 전용 인스턴스라 신일 판단 실패가 다른 시민 서버 AI · NPC 대화 차단기에 닿지 않는다 (A안).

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
| `app.npc.mode` (`NPC_MODE`) | 로컬 `direct` · 운영 프로필 `relay` | **`relay` 여야** 릴레이가 있다 (운영은 이미 relay — 2026-11-12 읽기 전용 확인) |
| `app.worker.credentials` (`WORKER_CREDENTIALS`) | 없음 | PC 인증 `id:비밀,id:비밀` (값은 출력하지 않음). 운영에 4개 등록돼 있음 |

판단 전용 PC (relay.py 환경 · `.env`):

| 변수 | 값 |
|---|---|
| `NPC_RELAY_SERVER` | `https://<게임 서버>` |
| `WORKER_CREDENTIALS` | 서버에 등록된 `id:비밀` 하나 (B안이면 판단 전용 키) |
| `NPC_RELAY_PLAN_ONLY` | `true` — **반드시**. 없으면 이 PC 가 NPC 대화 · 벡터 · 목소리를 가져간다 (plan 은 안 가져감) |
| `NPC_RELAY_PLAN_WORKERS` | 1 (기본) |
| `NPC_RELAY_NAME` | 예: `qwen-citizen` (관리자 NPC 릴레이 목록 · 로그에 보이는 이름) |
| `NPC_RELAY_LOCK_PORT` | 같은 PC 에 NPC 용 relay.py 도 켤 때만 다른 값 (권하지 않음 — 13-3) |
| Ollama | `qwen3:8b` 가 있어야 함 |

### 5-1. 판단 전용 인증 키 (B안 — 설정 방법만, 이번에 만들거나 적용하지 않음)

판단 전용 PC 에 기존 NPC 용 키를 같이 쓰면, 키를 바꾸거나 막을 때 NPC 용 PC 도 같이 끊긴다. 판단 전용 키를 따로 두면 그 키만 빼서 신일 연결만 끊을 수 있다.

1. 새 비밀 만들기 (사용자 PC 에서, 화면 · 기록에 남기지 않게): 예 `py -3.11 -c "import secrets;print(secrets.token_hex(32))"` 출력을 바로 비밀 저장소에 옮긴다.
2. 운영 서버 백엔드 런타임 환경(`/srv/s15p31b206/backend/.env.runtime` 의 `WORKER_CREDENTIALS`)에 **기존 항목은 그대로 두고** `,qwen-citizen:<새 비밀>` 을 덧붙인다
   (편집 전 파일 백업, 값은 출력하지 않음). 백엔드 재시작(기존 배포 · 활성화 절차) 뒤 반영.
3. 판단 전용 PC `.env` 의 `WORKER_CREDENTIALS=qwen-citizen:<새 비밀>`.
4. 끊을 때: 2 의 항목만 지우고 백엔드 재시작 → 그 PC 의 claim 은 401, 신일은 `연결 끊김` 뒤 규칙 생활. 다른 PC 키는 영향 없음.
5. 주의: 서버의 worker 인증은 차량 3D worker · NPC 릴레이 내부 API 전체(`/api/internal/**`)에 같은 목록을 쓴다. 판단 전용 키도 기술적으로는 그 내부 API 를 부를 수 있다
   (판단 전용 relay.py 는 plan claim · complete · fail 만 부른다). 키별로 plan 만 허락하는 서버 제한은 이번 범위 밖이다 (12절).

## 6. 로컬 Qwen 켜기 · 끄기

켜기 (판단 전용 PC):
1. `ollama list` 에 `qwen3:8b` 확인 (없으면 `ollama pull qwen3:8b` — 사용자가 직접).
2. 이 브랜치 이후 판의 `npc-relay/relay.py` 를 `NPC_RELAY_PLAN_ONLY=true` 로 켠다: `py -3.11 npc-relay/relay.py`.
   로그 `AI 시민 판단(plan) 전용: 판단 1 · NPC 대화 · 말 벡터 · 목소리는 받지 않음` · `plan 받을 수 있음: plan` · 서버 로그 `NPC 릴레이 연결됨: <이름> kind=plan`.
   **로컬 서버(bootRun)를 켜면 같이 켜지는 NPC 용 relay.py(`LocalNpcRelayLauncher`)와는 다르다** — 그쪽은 NPC 대화용이다.
3. 신일 실행기 로그에 `복구 확인 중` → `연결 복구` 가 뜨면 다음 판단부터 Shadow 기록이 이어진다 (최대 5분 + 판단 한 번).

끄기: 판단 전용 relay.py 를 끈다 (Ctrl+C). 30초 안에 서버가 판단 PC 없음으로 보고, 신일은 다음 판단에서 `연결 끊김` 한 줄 뒤 규칙으로만 산다.
Ollama 를 끌 필요는 없다 (다른 프로그램이 쓸 수 있으니 그대로 둔다). NPC 대화 · 다른 시민 판단은 켜고 끌 때 모두 영향이 없다.

## 7. 기본 OFF 와 SHADOW 준비 (운영)

1. 이 MR 머지 · 배포 (백엔드 · 실행기). 배포만으로는 아무것도 바뀌지 않는다 (서버 `relay.enabled=false`, 실행기 OFF).
2. 신일 계정 · 카드 확인 (기존 관리자 카드 등록 경로). UUID 를 기록한다.
3. 서버: `APP_AGENTS_AI_CITIZEN_RELAY_ENABLED=true` · `APP_AGENTS_AI_CITIZEN_RELAY_PLAYER_IDS=<신일 UUID>` (`NPC_MODE` 는 이미 relay) · (B안이면 판단 전용 키) → 백엔드 재시작.
4. 실행기 `.env`: `AI_CITIZEN_MODE=SHADOW` · `AI_CITIZEN_PLAYER_ID=<신일 UUID>` · `AI_CITIZEN_TARGET_HOME_ID=<목표 집>` · `AI_CITIZEN_MODEL_TRANSPORT=relay` → 실행기 재시작.
5. 판단 전용 PC 에서 `NPC_RELAY_PLAN_ONLY=true` 로 relay.py 를 켠다 (6절). 관리자 `GET /api/v1/admin/npc/relays` 에서 그 PC 가 `kinds [plan] · slots 0`, `capacity` 가 그대로(지금 0)인지 확인.

**운영 ACTIVE 는 여전히 차단**된다: relay + ACTIVE = OFF, ACTIVE 는 로컬 게임 서버 주소에서만, 서버 `app.agents.ai-citizen.active.enabled` 기본 false. 운영 ACTIVE 허용은 별도 후속 작업이다.

## 8. 연결 해제 · 원상복구

1. 실행기 `.env` 에서 `AI_CITIZEN_MODE=OFF` (또는 줄 삭제) → 실행기 재시작. 신일은 규칙 생활 그대로.
2. 서버 `APP_AGENTS_AI_CITIZEN_RELAY_ENABLED=false` (또는 삭제) → 다음 백엔드 재시작 때 반영 (그 전에도 1 로 요청이 오지 않는다).
3. PC relay.py 를 끈다. 이미 남은 판단 기록은 타임라인에 그대로 둔다 (지우지 않는다).

운영 PC 주의: 판단 전용 PC 는 **이 브랜치 이후 판 relay.py + `NPC_RELAY_PLAN_ONLY=true`** 로만 붙인다. 예전 판 relay.py 는 plan 을 가져가지 않으므로 신일 연결이 되지 않을 뿐
NPC 동작은 바뀌지 않는다. 판단 전용 표시 없이 새 판을 켜면 그 PC 는 NPC 용 PC 가 된다 (운영 NPC 대화가 고정 대사 → LLM 으로 바뀜).

## 9. 시험 (코드)

| 시험 | 내용 | 결과 |
|---|---|---|
| `agents/test/ai-citizen-local-qwen-connection.test.mjs` (새, 20개) | OFF 호출 0 · 연결 복구로 OFF 가 켜지지 않음 · SHADOW 기록만 · 규칙은 기다리지 않음 · 연결 실패 첫 기록 한 번 · 반복 실패 폭주 방지(백오프 60초→5분, 끊긴 동안 읽기 0) · 모델 오류 3번 · 동시 호출 BUSY · 시간 제한 · 취소 신호 · 늦은 답 폐기 · 계정 변경 시 판단 폐기 · 복구 뒤 최신 스냅샷(잔액 · 위치 · 집값 · version) · 진행 중 행동 안 끊음(Life 실경로) · 목표 완료 뒤 모델 호출 0 · 신일 UUID 만(relay) · relay+ACTIVE=OFF · 격리 ACTIVE 에서 늦은 답이 실행 · precheck 로 안 이어짐 · relay 클라이언트 경로 · 인증 오류 코드 · 설정 없음 = 규칙 · direct 회귀 · askPlanner 회귀 | 20/20 |
| 기존 AI 시민 시험 (`ai-citizen-*.test.mjs`) | 바뀐 기대 1건: 타임아웃은 같은 판단에서 다시 묻지 않음 (예전 2번 → 1번). import 검사에 `model-link.mjs` 추가 | 201/201 |
| agents 전체 (`node --test agents/test/*.test.mjs`) | | 619/620 — 실패 1 = `casino.test.mjs` "예전 호출(이동 함수 없음)" (같은 파일만 3번 돌리면 2번 통과 · 1번 실패하는 무작위 흔들림, 이번 변경과 무관) |
| 백엔드 affected-tests (`scripts/run-backend-tests.sh related` → `agent.*` · `npc.*`) | 새 `AgentAiCitizenPlannerRelayTest`(7) · `AgentAiCitizenPlannerApiTest`(2, 실제 HTTP 인증) · `NpcThinkBridgePlanTest`(3) · `NpcRelayTest` Planner 4개 · `AgentAiTimelineApiTest` modelLink 1개 | 659/659 (skip 6) + 수정 뒤 해당 클래스 재실행 통과 |
| `npc-relay/test_relay.py` | Planner 작업: 서버 모델 그대로 · NPC 표시 모델 안 바꿈 · Ollama 본문(think false · schema · seed 42) · 느린 Planner 가 chatMs 에 안 섞임 | 23/23 |

## 10. 격리 연결 검증 (2026-11-11, 실제 Qwen)

환경 (모두 이번에만 만들고 끝에 지움 · 저장소 밖 scratch):

| 항목 | 값 |
|---|---|
| DB | Docker `postgres:16` 일회용 (`127.0.0.1:55441`, tmpfs, `--rm`) |
| 게임 서버 | 이 브랜치 jar `127.0.0.1:18090`, `NPC_MODE=relay` · 검증 전용 `WORKER_CREDENTIALS` · `APP_AGENTS_AI_CITIZEN_RELAY_ENABLED=true` · `…_PLAYER_IDS=<격리 신일>` · 차량 worker · PC 릴레이 자동 실행 끔 |
| 릴레이 PC | 이 브랜치 `relay.py` **복사본** (저장소 `.env` 를 읽지 않게), lock 포트 18792, 대답 줄 1 · 목소리 0 |
| 끊김 제어 | 검증 전용 TCP 프록시 `127.0.0.1:11500 → 11434` (제어 11501: down · up · 전체 지연 · `/api/chat` 만 지연). **기존 Ollama 프로세스는 끄지 않음** |
| 모델 | 기존 로컬 Ollama 0.40.12 `qwen3:8b`, 프롬프트 v8 · 입력 v3 · `home-plan-v1` JSON Schema · think false · temperature 0 · seed 42 |
| 실행기 | `agents/` 복사본, 카드 = `kangsinil.card.json` + `loginId shinilqv` · `spot` 만, `AI_CITIZEN_MODE=SHADOW` · `AI_CITIZEN_MODEL_TRANSPORT=relay` · 복구 확인 20초 → 60초(시험용으로 짧게) |
| 계측 | `node --import instrument.mjs` (scratch) — 요청 경로 · 상태 · 시간 · "Shadow 안 요청인가" 만 (본문 · 쿠키 · 헤더 없음) |
| 격리 DB 준비 | 신일 보유금 1,500 · 목표 집 `QV-GARDEN-HOME` 2,000 · 필수 활동(면허 · 첫 게임) 끝남 · 목표 완료 사례만 집 fixture |

격리 신일 UUID `44e48264-611a-40a1-aa03-27f9ecb188a4` (격리 DB 에만 있었고 지워짐). 운영 계정 아님.

### 10-1. 인증 경계 (실제 HTTP)

| 요청 | 결과 |
|---|---|
| Planner API · 세션 없음 / 잘못된 세션 | 401 `AUTH_REQUIRED` |
| 사람 계정 | 403 `NOT_AN_AGENT` |
| 목록 밖 에이전트 | 403 `AI_CITIZEN_NOT_TARGET` |
| 신일 · 다른 모델 이름 | 400 `MODEL_NOT_ALLOWED` |
| 신일 · 릴레이 PC 없음 | 503 `MODEL_UNAVAILABLE` (관문 안 거침) |
| 릴레이 claim · 인증 없음 / 틀린 비밀 / 틀린 id | 401 / 401 / 401 |
| 릴레이 claim · 맞는 인증 | 204 (일 없음) |

### 10-2. 정상 → 끊김 → 복구 (실제 Qwen · run2 = 첫 코드, run3 = 최종 코드)

| 시각 (UTC) | 사건 | 근거 |
|---|---|---|
| 14:02:44 · 14:08:02 | SHADOW 추천 2건 (WORK · BUY_PROPERTY), 규칙 낚시 실행 | 판단 2 · 3, 행동 `fishing:DONE:rule` (correlationId 연결) |
| 14:08:12 | 프록시 전체 지연 25초 → relay.py 의 Ollama 확인(3초)이 실패 → PC 가 대답 줄을 내려놓음 | relay 로그 `chat 안 받음` |
| 14:11:21 | 다음 판단 `MODEL_UNAVAILABLE` 10ms → **연결 끊김** 로그 1줄, 규칙 `sell` 실행 | 판단 5 · `link.state DISCONNECTED` |
| 14:11:38 ~ 14:18:57 | 프록시 down. 규칙 생활 계속 (낚시 · 건설 · 쇼핑, 보유금 4,339 → 9,196, 위치 이동). 판단 경계 5번은 읽기 · 모델 호출 없이 건너뜀, 복구 확인(status GET 7~10ms)만 백오프 간격에 | 요청 기록 · 판단 기록 없음 |
| 14:18:35 ~ 14:20:42 | 건설 행동이 끝까지 진행 (복구로 끊기지 않음) | `exec-start/end` |
| 14:20:42 | 다음 판단 경계에서 복구 확인 → **복구 확인 중** | 로그 |
| 14:20:53 | 최신 상태로 재개: version 19 · 보유금 9,196 · 추천 BUY_PROPERTY(허용 후보) · **연결 복구 (끊김 560초 · 건너뛴 판단 5)** | 판단 9 `link.resumed=true` `downMs 560340` `skippedWhileDown 5` |
| 14:23:15 | 프록시 `/api/chat` 만 25초 지연 (relay 상태 확인은 통과) | |
| 14:27:52 | 서버 15초 제한 → `MODEL_TIMEOUT` 15,032ms → 끊김. 규칙 `explore` 그대로 | 판단 10 |
| 14:28:28 | 늦게 끝난 relay 답 (36.1초) → 서버에 그 판단이 이미 없음 → 버려짐 (실행기 · 기록에 안 쓰임) | relay 로그 · 판단 기록 없음 |
| 14:39:28 | 복구 (끊김 683초 · 건너뛴 판단 3) — **같은 순간 다음 판단이 MODEL_UNAVAILABLE** → 발견 2 | 판단 17 · 18 |
| run3 14:43:57 · 14:44:56 | (수정 뒤) 연속 추천 2건, 둘 다 정상 (느린 Planner 뒤에도 PC 가 '느림' 아님) | 판단 25 · 29 |
| run3 14:45:10 ~ 14:53:00 | down: 첫 실패 1건(14ms) 뒤 규칙 생활 (보유금 8,825 → 10,368, 미니게임 · 낚시 · 농사) | 판단 30 |
| run3 14:53:40 ~ 14:55:50 | 농사 행동 진행 중 up → 행동을 끝까지 마친 뒤 | |
| run3 14:56:02 | 최신 상태 재개 version 42 · 보유금 10,423 · 끊김 572초 · 건너뛴 판단 4 · 다음 판단 14:58:42 정상 | 판단 34 · 35 |

### 10-3. OFF · 목표 완료

- **OFF (run4, 모델 연결 정상인 채로 4분)**: 관찰자 0 · Planner/status 호출 0 · Shadow 기록 0 (13 → 13) · 규칙 행동 3번. 연결이 살아 있어도 OFF 는 OFF.
- **목표 완료 (run5, 격리 DB fixture 로 사는 집 1)**: 판단 경계 3번 · 스냅샷 읽기 뒤 Planner 호출 0 · 로그 `이미 집을 마련함` 1줄.

### 10-4. AI 추천 실행 0 · 기록

- Shadow 안에서 나간 요청 전부 (run2 · 3 · 5): `GET world-snapshot` 15 · `GET properties` 15 · `POST planner-model` 12 · `POST agent/decide` 12 · `GET planner-model/status` 11. **구매 · 이동 · 수입 활동 · 대출 · 실행용 멱등 키 0.**
- AI 가 BUY_PROPERTY 를 7번 추천했지만 목표 집은 끝까지 `AVAILABLE`. 신일 소유 자산은 규칙(스토리 준비 농사)이 산 텃밭 하나뿐 (Shadow 밖 요청 `/me/farm-lots`).
- 판단 기록 13건 모두 `executedPolicy RULE` · `aiExecuted false` · 모델 `qwen3:8b` · 프롬프트 `home-planner-prompt-v8`. 관리자 타임라인(`/admin/agents/{id}/ai-timeline`)에서 모두 `LINKED · CORRELATION` 으로 실제 규칙 행동과 이어짐. 연결 실패는 `mode FALLBACK · ai.code MODEL_*` 로, 게임 행동 실패(`explore:FAILED` 등)와 따로 보임.
- 실행기 로그의 연결 상태 줄: run2 8줄 · run3 3줄 (상태가 바뀔 때만).
- 기록 · 로그에 프롬프트 원문 · 모델 원문 · 숨은 추론 · 인증 값 없음 (`agent_ai_calls` 에는 글자 수만).

### 10-5. 성능

| 값 | 결과 |
|---|---|
| Planner 응답 (실제 Qwen, relay 경유, 성공 8건) | 10.1 ~ 12.5초 (평균 11.4초) — Ollama 가 NPC 대화 모델과 번갈아 올리는 시간 포함 |
| 끊김 판정 | PC 없음 6~14ms · 서버 시간 제한 15.0초 (한 판단에 한 번, 다시 묻지 않음) |
| 규칙 행동 시작 지연 (`observe` 가 규칙을 돌려주기까지) | 33번 중 최대 0.7ms · 중앙값 0.17ms |
| 복구 확인 | status GET 최대 13ms, 백오프 간격에만 |
| 끊김 → 재개 | 560초 · 683초 · 572초 (시험에서 일부러 끊은 시간 + 다음 판단 경계까지) |

### 10-6. 실제 모델 vs 가짜

| 구분 | 무엇 |
|---|---|
| 실제 Qwen (`qwen3:8b`) | 10-2 의 정상 추천 · 끊김 뒤 복구 · 최신 상태 반영 (판단 2 · 3 · 9 · 17 · 25 · 29 · 34 · 35) |
| 격리 제어 프록시 (실제 연결 경로 위) | 연결 끊김 · 전체 지연 · `/api/chat` 만 지연(서버 시간 제한) · 늦게 도착한 답 |
| 가짜 응답 (단위 시험) | 매우 늦은 과거 응답 · 인증 오류 코드 · 깨진 JSON(기존 시험) · 시간 경계 · 동시 요청 · 계정 변경 중 응답 |

특정 행동을 정답으로 강제하지 않았다. 추천 8건 모두 검증기 통과(`valid true`)이고 그 순간 서버가 만든 후보 안이다 (보유금 ≥ 2,000 일 때만 BUY_PROPERTY 후보).

### 10-7. 검증 중 발견해 고친 것

1. **후보가 여럿이면 JSON Schema 가 `{ anyOf: [...] }`** 인데 서버 형식 검사가 `type: object` 만 받아 400 → 첫 판단이 `MODEL_ERROR` (판단 1). `AgentAiCitizenPlannerRelay.schema` 수정 + 시험.
2. **느린 Planner 가 NPC 대화 속도에 섞임**: relay.py 가 Planner 11초를 `chatMs` 평균에 넣어 서버가 PC 를 '느림'(4초 초과)으로 판정 → NPC 대화 자리 0 → Planner 도 `MODEL_UNAVAILABLE` (판단 18). **운영이었다면 플레이어 NPC 대화가 고정 대사로 바뀌었을 문제.**
   Planner 작업에 `purpose` 표시 → relay.py 가 따로 잼(`plan`) · Planner 준비 판정은 NPC 자리와 분리. 수정 뒤 run3 에서 연속 추천 정상.
3. 타임라인에서 연결 상태가 안 보임 → 항목에 `modelLink` 추가.

### 10-8. 재현

1. `docker run -d --rm --name <이름>-pg -e POSTGRES_USER=seoulisland -e POSTGRES_PASSWORD=<임의> -e POSTGRES_DB=seoulisland -p 127.0.0.1:<포트>:5432 --tmpfs /var/lib/postgresql/data postgres:16`
2. `./gradlew bootJar` → jar 를 **저장소 밖 폴더**에서 실행: `DB_URL` · `SERVER_PORT` · `APP_WORKER_AUTOSTART=false` · `APP_NPC_RELAY_AUTOSTART=false` · `NPC_MODE=relay` · `WORKER_CREDENTIALS=<검증용 id:임의 비밀>` · `APP_AGENTS_AI_CITIZEN_RELAY_ENABLED=true`.
3. `agent_cards` 에 신일 카드(loginId · spot) → 가입 · 로그인 → `/api/v1/me` 의 player id → `APP_AGENTS_AI_CITIZEN_RELAY_PLAYER_IDS=<그 id>` 로 서버 다시 켬. 격리 DB 에만 목표 집 · 보유금 · 필수 활동.
4. 프록시(`127.0.0.1:11500 → 11434`, 제어 포트로 down · up · 지연)와 relay.py 복사본 (`NPC_RELAY_SERVER=http://127.0.0.1:<포트>` · 같은 `WORKER_CREDENTIALS` · `NPC_RELAY_OLLAMA=http://127.0.0.1:11500` · `NPC_RELAY_LOCK_PORT` 를 기본과 다르게).
5. 실행기 복사본: `AGENT_BASE` · `AGENT_ONLY=<신일 loginId>` · `AI_CITIZEN_MODE=SHADOW` · `AI_CITIZEN_PLAYER_ID` · `AI_CITIZEN_TARGET_HOME_ID` · `AI_CITIZEN_MODEL_TRANSPORT=relay` (+ 시험용 `AI_CITIZEN_PROBE_MIN_MS=20000` · `…MAX_MS=60000`).
6. 추천 2건 → 프록시 down → 규칙 생활 · 건너뜀 확인 → up → `복구 뒤 최신 상태로 재개` 확인 → `/api/chat` 만 25초 지연으로 시간 제한 → OFF 로 다시 켜 호출 0 확인.
7. 끝나면 실행기 · relay 복사본 · 프록시 · jar 를 끄고 컨테이너를 멈춘다(`--rm` 이라 사라짐).

## 11. 실험 종료 후 검증 순서 · 운영 연결 전 필요한 것

순서: 컴파일 · 관련 테스트 (9 · 13절 완료) → 격리 서버와 로컬 Qwen 연결 (10 · 13절 완료) → 꺼짐 · 복구 시험 (10 · 13절 완료) → SHADOW 기록 확인 (10 · 13절 완료) → **사용자 확인 후 운영 연결 (미완)**.

운영 상태 (2026-11-12 읽기 전용 확인, 비밀 값 안 봄): `NPC_MODE` relay(운영 프로필 기본) · 붙은 NPC 릴레이 PC **0대** (nginx 기록상 마지막 claim 2026-11-03 18:00 KST) ·
`WORKER_CREDENTIALS` 4개 · 실행기 `.env` 에 `AI_CITIZEN_*` 없음(OFF) · 배포된 백엔드 `0a01965e2` (이 MR 과 충돌 없음).

운영 연결 전에 필요한 것 (값 · 비밀은 문서에 쓰지 않는다):
- 이 MR 머지 · 백엔드 · 실행기 배포 (배포만으로는 동작 변화 없음 — 기본 꺼짐).
- 판단 전용 PC: 이 판 relay.py + `NPC_RELAY_PLAN_ONLY=true` + `qwen3:8b`. **그 GPU 에서 NPC 대화 모델을 같이 돌리지 않는다** (13-3).
- (선택) B안 판단 전용 인증 키 (5-1).
- 운영 신일 계정 · 카드(관리자 카드 등록), UUID 를 서버 `player-ids` 와 실행기 `AI_CITIZEN_PLAYER_ID` 에.
- 관리자 · EC2 접근 권한 (카드 등록 · `.env` 변경 · 재시작).

## 12. 미검증 · 남은 문제

- **운영 연결 미검증**: 운영 서버 · 운영 nginx(HTTPS) · 운영 판단 PC · 운영 실행기 Docker 에서 돌려 보지 않았다. 격리는 HTTP(127.0.0.1)였다 — HTTPS 는 기존 NPC 릴레이 운영 경로와 같다는 것만 근거.
- SSH 터널은 고르지 않았으므로 검증 대상이 아니다 (1절).
- relay 전송 + 여러 시민은 막아 두었다 (세연 · 진우 미연결).
- worker 인증은 키별로 허락 범위를 나누지 않는다 (B안 키도 내부 API 전체에 유효, 5-1).
- 같은 GPU 에서 NPC 용 · 판단 전용 relay 를 같이 돌리면 모델 교대로 서로 느려진다 (13-3). 코드로는 막지 않고 운영 절차로 막는다.
- 서버 시간 제한(15초)을 넘긴 판단은 relay.py 가 끝까지 기다렸다 버린다 (relay.py 대답 제한 120초). 그동안 판단 전용 PC 의 줄 하나가 묶인다 (NPC 에는 영향 없음).
- 격리 실행기의 규칙 판단 일부는 서버 AI(기존 AgentMind, 로그의 `ai:` 표시)가 골랐다 — NPC 용 PC 가 붙어 있을 때만. Planner 추천 실행과는 무관.
- 기존 카지노 시험 흔들림 (무관).

## 13. A안 (plan 전용 작업) 재검증 (2026-11-12)

### 13-1. 시험 (코드)

| 시험 | 결과 |
|---|---|
| `NpcRelayTest` Planner 4개 새로: 판단 전용 PC 없으면 바로 실패(NPC PC 만 있어도) · 판단 전용 PC 는 NPC 자리 0 · `online()` false · NPC 대화 · 생각 · 벡터 안 받음 · plan 은 판단 전용 PC 만 (NPC PC · 예전 claim 은 못 받음) · 판단 지연 · 실패 · 줄 꽉 참 중에도 NPC 대화는 NPC PC 가 바로 처리 · NPC 자리 그대로 | 18/18 |
| `AgentAiCitizenPlannerApiTest` 새 1개: 신일 판단 시간 초과 5번 → Planner 관문 RULE · `MODEL_SKIPPED`, **공용 AgentAiGate 상태 · 연속 실패 수는 그대로** · 다른 인스턴스 | 3/3 |
| `test_relay.py` 새 3개: 판단 전용은 plan 줄만 · claim kinds=[plan] · 자리 0 보고 / 일반 relay.py 는 plan 줄 없음 (chat · voice · embed 만) | 26/26 |
| 백엔드 affected-tests (`agent.*` · `npc.*`) | 첫 실행 663 중 실패 1 = `AiCitizenKangCardApiTest` — 내 새 시험 계정 이름 "신일xxxx" 가 같은 시험 DB 에서 "신일" 카드와 이름이 겹쳐 생긴 것. 이름을 바꾼 뒤 전체 재실행 **663/663 통과** (skip 6) |
| agents 쪽 | 코드 변경 없음 (서버 API 그대로) |

### 13-2. 분리 확인 (격리 · 실제 HTTP)

같은 격리 구성(10절) + 판단 전용 relay.py(`NPC_RELAY_PLAN_ONLY=true`, 프록시 경유) + 호환 확인용 **master 판 relay.py**(NPC 용, Ollama 직접).

| 상태 | 관리자 NPC 릴레이 (`/admin/npc/relays`) | 공용 AI 상태 (`/agent/ai-status`) | Planner 연결 | 사람의 NPC 대화 |
|---|---|---|---|---|
| 판단 전용 PC 만 | capacity **0** · breaker closed · `qwenplan [plan] slots 0` | **RULE · relay_offline** (지금 운영과 같음) | relayOnline true | `rest` (고정 대사) 148ms |
| + master relay.py (NPC 용) | capacity 4 (NPC PC 만) · `npcold [chat] slots 4` · `qwenplan [plan] slots 0` | AI | relayOnline true | `talk` (LLM, NPC PC) |
| 판단 시간 초과 직후 | breaker closed | 연속 실패 **0** | Planner 관문 AI | — |
| 판단 PC 끊김 중 | capacity 0 · breaker closed | RULE (NPC PC 없음 · 끈 상태) · 연속 실패 0 | relayOnline false | `rest` 28ms |

작업이 간 곳 (relay 로그): 판단 전용 PC = `plan` 만, master relay.py = `chat` 만 (6건). **예전 relay.py 는 plan 을 한 번도 가져가지 않음** (호환).

### 13-3. 발견: 한 GPU 에서 두 relay 를 같이 돌릴 때

격리 PC 는 GPU 가 하나라 NPC 용(kanana) · 판단 전용(qwen3:8b)이 같은 Ollama 를 썼다. Qwen 을 올리느라 kanana 가 내려가 판단 19.3초(서버 15초 제한 → `MODEL_TIMEOUT`, 늦은 답은 버림),
그다음 NPC 대화가 15.2초 걸렸고 그 PC 의 NPC 속도 평균이 4초를 넘어 서버가 NPC 자리를 0 으로 봤다. **서버 코드의 연결은 없다** (NPC 차단기 closed · 공용 관문 연속 실패 0) — GPU 경합이다.
운영은 지금 NPC PC 가 0대라 판단 전용 PC 가 GPU 를 혼자 쓴다. 나중에 NPC 용 PC 를 붙일 때는 **다른 GPU(다른 PC)** 에 붙인다.

### 13-4. 연결 · 끊김 · 복구 (실제 Qwen, 판단 전용 PC)

| 시각 (UTC) | 사건 | 근거 |
|---|---|---|
| 21:22:12 | 판단 전용 PC 로 첫 추천 WORK (13.3초, 모델 처음 올림) · 규칙 낚시 | 판단 1, `fishing:DONE:rule` |
| 21:22 ~ 21:26 | master relay.py 붙임 → 판단 2 `MODEL_TIMEOUT` (13-3 GPU 경합) → 끊김 1줄 | 판단 2 |
| 21:28 | master relay.py 끔 (판단 전용 PC 만) | |
| 21:29:02 | 다음 판단 경계에서 복구 → 최신 v9 · 보유금 3,778 · 추천 BUY_PROPERTY · `끊김 146초` | 판단 4 `resumed` |
| 21:29 ~ 21:38 | 프록시 down. 첫 실패 1건(15초) 뒤 규칙 생활 (산책 · 낚시 · 판매, 보유금 3,778 → 10,046) · 판단 2번 건너뜀 · NPC 대화 · 차단기 그대로 | 판단 5 · sep 기록 |
| 21:38:51 | up 뒤 판매 행동을 마치고 다음 판단 경계에서 복구 확인 | 로그 |
| 21:38:56 | 최신 v18 · 보유금 11,259 · 추천 BUY_PROPERTY · `끊김 537초 · 건너뛴 판단 2` · **응답 4.3초 (GPU 혼자)** | 판단 7 |

- Shadow 안에서 나간 요청: `GET world-snapshot` 5 · `GET properties` 5 · `POST planner-model` 6 · `POST agent/decide` 5 · `GET planner-model/status` 3. 구매 · 이동 · 수입 활동 · 대출 · 실행 키 **0**. 목표 집 `AVAILABLE`, 신일 소유 자산 0.
- 판단 5건 모두 `executedPolicy RULE` · `aiExecuted false` · 실제 규칙 행동과 correlationId 연결. 규칙 행동 시작 지연 최대 0.65ms.
- OFF · 목표 완료 · 인증 경계는 실행기 코드가 바뀌지 않아 10절 결과를 그대로 둔다 (A안은 서버 · relay.py 만 바꿈).
- 끝에 이번에 띄운 서버 · 실행기 · 두 relay 복사본 · 프록시 · 일회용 DB 를 모두 끄고 지움. 기존 Ollama 는 건드리지 않음.

### 13-5. 판정

**격리 연결 검증 PASS (A안), 운영 연결 미검증.** 판단 전용 PC 는 plan 만 가져가고 NPC 용 PC 로 세지 않으며, 신일 판단의 지연 · 실패 · 끊김이 NPC 대화 차단기와 공용 AI 관문에 닿지 않았다.
같은 GPU 공유는 운영 절차로 막는다 (13-3).

## 14. 운영 SHADOW 검증 (2026-11-12, 실제 운영)

### 14-1. 버전 · 등록

| 항목 | 값 |
|---|---|
| MR | !2081 — 검사 커밋 `a99b963c4` (최신 master 반영) · MR 파이프라인 289724 성공 · 같은 SHA 로 머지 (자동 머지 안 씀) |
| 머지 · 배포 | 머지 `3e2888a84` · master 파이프라인 289726 · deploy-ec2 928866 · deploy-agents 928867 성공. 운영 backend · arena · racing 모두 `20261112-071737-3e2888a84` |
| 신일 등록 | 사용자가 관리자 화면 "JSON으로 여러 명 가져오기"로 `kangsinil.card.json` 그대로. 카드 `agentddf5b910de62` · 표시 이름 신일 · `HOME_OWNER` · UUID `05335054-6ac0-4bea-8fe0-8c0b7ca38ab0` (08:10 KST 첫 가입 · 로그인) |
| 개별 출근 | 08:13 관리자 [출근] (`agent_runtime_controls.forceDuty=true`). 전체 교대(auto · 4명 · 3시간)는 그대로 |
| 대기 | 08:14~08:56 다른 작업의 운영 부하 시험이 실행기를 `AGENT_ONLY`(신일 없음)로 띄워 신일이 실행되지 않음 → 부하 시험이 끝나 정식 설정(`node runner.mjs` · `AGENT_MAX=10`)으로 원복된 뒤 진행 |

개별 출근의 영향: 신일은 강제 출근이지만 자동 교대 순번 계산(4명)에는 남는다. 3시간마다 약 4/301 확률로 신일이 4자리 중 하나에 뽑히면 그 교대 동안 다른 시민 한 명이 쉰다 (기존 개별 출근 동작).

### 14-2. OFF 규칙 생활 (SHADOW 전)

로그인 · 섬 입장 · lease 요청 전부 200 · 실행기 1개(중복 실행 없음) · 목표 `long.home` ACTIVE · 규칙 행동(이야기 · 전투 · 미니게임 · 낚시 등) · 판단 기록 0 · 다른 시민 정상.
필수 활동(면허 · 첫 게임)은 운영 정상 흐름으로 진행 (조작 없음). 09:14 규칙(스토리 준비)이 텃밭 1칸(-500)을 분양받음 — SHADOW 켜기 전, AI 와 무관.

### 14-3. 바꾼 설정 (비밀 값 없이)

| 위치 | 변경 | 적용 | 복구 |
|---|---|---|---|
| EC2 `/srv/s15p31b206/backend/.env.runtime` | `APP_AGENTS_AI_CITIZEN_RELAY_ENABLED=true` · `…_PLAYER_IDS=<신일 UUID>` · `WORKER_CREDENTIALS` 끝에 `,qwen-citizen:<새 비밀>` (기존 4개 그대로) | `seoulisland-activate.sh 20261112-071737-3e2888a84` (blue → green, 무중단) | 09:33 백업 `.env.runtime.bak-qwen-20261112-091450` 으로 되돌리고 다시 활성화 (green → blue). **전용 키 폐기됨** |
| EC2 `/srv/seoulisland-agents/.env` | `AI_CITIZEN_MODE=SHADOW` · `AI_CITIZEN_PLAYER_ID=<신일 UUID>` · `AI_CITIZEN_TARGET_HOME_ID=1a590974-…` (송파 별빛오피스텔 3401호 5,000 — 그 시각 판매 중 가장 싼 주거) · `AI_CITIZEN_MODEL_TRANSPORT=relay` | `docker restart seoulisland-agents` | 09:32 백업 `.env.bak-qwen-20261112-091644` 으로 되돌리고 재시작 → OFF |
| 이 PC | 판단 전용 relay.py (master 판, `NPC_RELAY_PLAN_ONLY=true` · 이름 `qwen-citizen` · lock 포트 18794 · Ollama `127.0.0.1:11434`) | 수동 실행 | 종료 · 로컬 키 파일 삭제 |

전용 키는 PC 에서 `secrets.token_hex(32)` 로 만들어 파일 · ssh 표준입력으로만 옮겼다 (화면 · 로그 · 문서 · 커밋에 없음, relay 로그에 0회). **이 키는 plan 만 허락하는 권한 제한 키가 아니다** — 같은 worker 목록이라 내부 API 전체에 유효했다 (5-1). 지금은 폐기 상태.

### 14-4. 결과 (운영 판단 기록 · 실행기 로그 · nginx · 서버 로그)

| 시각 (KST) | 사건 | 기록 |
|---|---|---|
| 09:16:17 | 판단 전용 relay 연결 — 서버 로그 `NPC 릴레이 연결됨: qwen-citizen-… kind=plan` (chat · embed · voice 없음) | |
| 09:16:44 | 실행기 SHADOW 로 재시작. 다른 시민 13건 `Shadow 꺼짐: NOT_TARGET_CITIZEN` | |
| 09:18:08 | 추천 WORK sell (검증 통과) · 규칙 낚시 · 10.4초 · v16 · 보유금 379 · 목표 5,000 · 부족 4,621 | 77275 |
| 09:23:47 | 추천 WORK sell · 규칙 판매 · 5.5초 (구조 오류 1번 재질문 포함) · v21 · 1,142 · 부족 3,858 | 77283 |
| 09:24:06 | **판단 전용 relay 만 끔** | |
| 09:24:16 | 나가 있던 판단이 서버 15초 제한 → `MODEL_TIMEOUT` (15,013ms) · 끊김 1줄 · 규칙 낚시는 09:24:01 에 이미 시작 (기다리지 않음) | 77284 |
| 09:24 ~ 09:31 | 규칙 생활 계속 (낚시 · 판매 · 전투, 보유금 2,925 → 4,409). Planner 호출 0 · status 확인 1 (백오프 51초 → 2분) · 판단 3번 건너뜀 | nginx |
| 09:29:17 | relay 다시 켬 | |
| 09:30:10 ~ 09:31:18 | 진행 중이던 낚시를 마친 뒤 다음 판단 경계에서 복구 확인 | |
| 09:31:21 | 최신 상태 재개 v28 · 보유금 4,409 · 부족 591 · 추천 WORK sell · 3.0초 · `끊김 422초 · 건너뛴 판단 3` | 77292 `resumed` |
| 09:32:34 | 실행기 OFF 로 되돌림 → 신일 다시 로그인 · 규칙 낚시, 이후 판단 기록 0 | |
| 09:33 | relay 종료 · 서버 설정 원복(전용 키 폐기) | |

- **유효 SHADOW 판단 3건** (정상 2 + 복구 뒤 1) + 연결 실패 기록 1건. 모두 `executedPolicy RULE` · `aiExecuted false` · `qwen3:8b` · `home-planner-prompt-v8` · 실제 규칙 행동과 correlationId 로 연결 (`fishing` · `sell` · `minigame`, 출처 rule).
- 부족액 = 목표 집값 5,000 − 판단 때 보유금 (네 기록 모두 일치). 목표 집은 끝까지 5,000 `AVAILABLE`.
- **AI 추천 실행 0**: 최근 1시간 `executedPolicy=AI` 또는 `aiExecuted=true` 0건 · 신일 행동 출처는 rule · quest · story 뿐 (ai 0) · 대출 0 · 집 구매 0 (소유 자산은 SHADOW 전 규칙이 산 텃밭 1). 이동 · 낚시 · 판매 · 구매 · 대출 · 실행 키는 Shadow 관찰자 코드가 부를 수 없다 (`readOnlyApi`).
- Planner 호출 (`agent_ai_calls` purpose `ai_citizen_planner`): 성공 4 (한 판단의 재질문 포함, 2.6~10.3초) · 실패 1 (15초). **다른 목적의 AI 호출 0** (공용 관문 · 다른 시민 판단 영향 없음).
- NPC 대화: 붙은 NPC 대화 PC 는 처음부터 끝까지 0 — 서버 로그의 릴레이 연결은 `kind=plan` 두 번뿐. NPC 대화 제공 방식(고정 대사) 그대로.
- 규칙 행동 시작 지연: SHADOW 관찰은 규칙 선택을 바로 돌려준다 (09:24:01 낚시 시작 → 판단 실패 기록은 15초 뒤). 운영 실행기에 따로 시간 계측은 붙이지 않았다 (격리 계측 0.7ms 이하 · 10절).
- 다른 시민: 설정 변경 없음 · 실행기 재시작 두 번(SHADOW 켤 때 · 끌 때)으로 다시 로그인 · lease 인계 뒤 생활 재개.

### 14-5. 미확인

- 관리자 타임라인 **화면**은 보지 못했다 (관리자 로그인 없음). 같은 데이터(판단 기록 + correlationId 로 이어진 행동 기록)를 서버 DB 에서 확인했다.
- 운영 실행기에서 `observe` 시간 계측은 하지 않았다.
- 신일이 집을 사는 상황(보유금 ≥ 5,000)의 추천은 관찰 시간 안에 오지 않았다.
- relay 를 GPU 를 같이 쓰는 NPC 용 PC 와 함께 운영에서 돌리는 경우는 시험하지 않았다 (지금 운영에는 NPC 용 PC 가 없다).

### 14-6. 판정

**운영 SHADOW PASS (관찰 범위 안)** — 운영 스냅샷 · 실제 매물로 추천 3건 · 끊김 중 규칙 생활 · 복구 뒤 최신 상태 재개 · AI 실행 0 · 다른 시민 · NPC 대화 영향 없음을 운영 기록으로 확인. 화면 확인 등 14-5 는 미확인.

## 15. 운영에서 다시 켜기 · 끄기 · 원상복구

지금 상태: 신일 카드 · 계정 · 개별 출근 유지, 신일 AI 모드 OFF, 서버 planner 연결 꺼짐, 전용 키 없음, 판단 relay 꺼짐, 운영 ACTIVE 차단.

켜기 (순서대로, 비밀 값은 출력하지 않는다):
1. 전용 키: PC 에서 `py -3.11 -c "import secrets;print(secrets.token_hex(32))" > <비공개 파일>` (화면에 띄우지 말고 바로 파일로).
2. EC2 `/srv/s15p31b206/backend/.env.runtime` 백업 → `WORKER_CREDENTIALS` 끝에 `,qwen-citizen:<키>` · `APP_AGENTS_AI_CITIZEN_RELAY_ENABLED=true` · `APP_AGENTS_AI_CITIZEN_RELAY_PLAYER_IDS=05335054-6ac0-4bea-8fe0-8c0b7ca38ab0`
   → `sudo /usr/local/bin/seoulisland-activate.sh <지금 배포된 TAG>` (무중단 blue/green). TAG 는 `/srv/releases/backend/` 의 지금 jar 이름.
3. PC: 저장소 master 판 relay.py 를 쓰는 폴더의 `.env` 에 `NPC_RELAY_SERVER=https://k15b206.p.ssafy.io` · `WORKER_CREDENTIALS=qwen-citizen:<키>` · `NPC_RELAY_PLAN_ONLY=true` · `NPC_RELAY_NAME=qwen-citizen` · `NPC_RELAY_LOCK_PORT=18794`
   → `ollama ps` 에 qwen3:8b (없으면 첫 판단이 몇 초 더 걸림) → `py -3.11 npc-relay/relay.py`. 로그 `plan 받을 수 있음: plan`.
4. EC2 `/srv/seoulisland-agents/.env` 백업 → `AI_CITIZEN_MODE=SHADOW` · `AI_CITIZEN_PLAYER_ID=05335054-…` · `AI_CITIZEN_TARGET_HOME_ID=<목표 집 parcel id>` · `AI_CITIZEN_MODEL_TRANSPORT=relay` → `sudo docker restart -t 30 seoulisland-agents`.
5. 확인: 실행기 로그 `[신일] Shadow: 규칙 … · AI …` · 다른 시민 `Shadow 꺼짐: NOT_TARGET_CITIZEN`.

끄기 (반대 순서): 4 의 백업으로 실행기 `.env` 되돌리고 재시작 (= OFF) → relay.py 종료 → 2 의 백업으로 `.env.runtime` 되돌리고 activate (전용 키 폐기).
잠깐만 끊을 때는 relay.py 만 끄면 된다 (신일은 규칙 생활, 다시 켜면 다음 판단 경계에서 재개).

신일 개별 출근 해제: 관리자 에이전트 목록에서 신일 → "자동 교대로 되돌리기" (`POST /api/v1/admin/agents/duty { playerIds:[신일], onDuty:null }`). 신일 계정 · 카드는 지우지 않는다.
