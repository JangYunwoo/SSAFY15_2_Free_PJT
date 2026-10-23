# npc-relay — EC2 게임의 NPC 를 이 PC 의 GPU 로 대답하게 하기

[로컬 LLM NPC](../docs/designs/local-llm-npc-architecture.md) 를 GPU 없는 서버(EC2)에서도 쓰기 위한 릴레이예요.
3D 차량 worker 와 같은 방식이라 **이 PC 의 Ollama 를 인터넷에 열지 않아요.**

```text
플레이어 → EC2 게임 서버 (NPC_MODE=relay) ── 질문을 줄에 세움
                     ▲  /api/internal/v1/npc-llm/claim (길게 기다림)
                     │
이 PC: relay.py ─────┘ → 로컬 Ollama(qwen3) 로 답 → /complete 로 돌려줌
```

- 이 PC 가 켜져 있으면 EC2 에 접속한 누구나 랑이 · 몽실 사장과 대화할 수 있어요 (측정: 대답 1.0~1.4초, 직접 부를 때와 같음).
- 이 PC 가 꺼져 있으면(30초 동안 릴레이가 안 오면) 서버가 기다리지 않고 바로 NPC 고정 대사로 대답해요.
- 인증은 3D worker 와 같은 `WORKER_CREDENTIALS` (`X-Worker-Id` · `X-Worker-Secret`).
- 표준 라이브러리만 써서 따로 설치할 것이 없어요. 대사 내용은 로그에 남기지 않아요.

## 실행

1. Ollama 를 켜 두세요 (`ollama list` 에 `qwen3:8b`). 말로 대화하려면 npc-voice 도 켜 두세요 (기본 `http://127.0.0.1:8790`, 바꾸려면 `NPC_RELAY_VOICE`).
   작업은 기본 3개를 동시에 받아요 (`NPC_RELAY_WORKERS`) — 목소리를 만드는 동안에도 대답이 밀리지 않게.
2. 프로젝트 루트 `.env` 에 EC2 주소를 넣어요. `WORKER_CREDENTIALS` 는 EC2 와 같은 값이어야 해요.

   ```
   NPC_RELAY_SERVER=https://<EC2 게임 서버 주소>
   ```

3. 켜기: **로컬 서버를 켜면 같이 켜져요** (`./gradlew bootRun` · IntelliJ, local 프로필 — `LocalNpcRelayLauncher`). 서버를 끄면 같이 꺼져요.
   `NPC_RELAY_SERVER` 가 비어 있으면 안 켜고, 릴레이가 멈춰도(401 등) 로컬 서버는 그대로 돌아요. Python 이 다른 곳이면 `.env` 에 `NPC_RELAY_PYTHON`.
   서버 없이 릴레이만 켜려면:

   ```bash
   py -3.11 npc-relay/relay.py      # macOS/Linux: python3 npc-relay/relay.py
   ```

   `NPC 릴레이 시작` 이 나오고, EC2 로그에 `NPC 릴레이 연결됨` 이 찍히면 돼요.

## 서버 쪽

- 릴레이는 `/api/internal/v1/npc-llm/` 로 붙어요. 운영 nginx 가 이미 `/api/` 를 백엔드로 넘기므로 nginx 는 고칠 필요가 없어요.
  (같은 API 가 `/internal/v1/npc-llm/` 에도 있지만 운영 nginx 는 이 경로를 안 넘겨 405 가 나요.)
- 릴레이의 `WORKER_CREDENTIALS` 가 EC2 백엔드의 `WORKER_CREDENTIALS` 안에 있어야 해요. 다르면 401 로 릴레이가 꺼져요.
- `prod` 프로필은 기본이 `NPC_MODE=relay` 예요 (`application-prod.properties`). 로컬 개발은 기본 `direct` (서버가 같은 PC 의 Ollama 를 직접 부름).
- 말로 걸기(🎤 녹음 → 글)와 NPC 목소리(대사 → wav)도 릴레이를 거쳐요 (작업 `kind` = `chat` · `stt` · `tts`).
  이 PC 에 npc-voice 가 꺼져 있으면 🎤 는 "잘 못 들었어", 목소리는 브라우저 기본 목소리로 대신해요.
- 줄과 작업은 서버 메모리에 있어요 (백엔드 한 대 전제).
