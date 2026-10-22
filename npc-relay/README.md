# npc-relay — EC2 게임의 NPC 를 이 PC 의 GPU 로 대답하게 하기

[로컬 LLM NPC](../docs/designs/local-llm-npc-architecture.md) 를 GPU 없는 서버(EC2)에서도 쓰기 위한 릴레이예요.
3D 차량 worker 와 같은 방식이라 **이 PC 의 Ollama 를 인터넷에 열지 않아요.**

```text
플레이어 → EC2 게임 서버 (NPC_MODE=relay) ── 질문을 줄에 세움
                     ▲  /internal/v1/npc-llm/claim (길게 기다림)
                     │
이 PC: relay.py ─────┘ → 로컬 Ollama(qwen3) 로 답 → /complete 로 돌려줌
```

- 이 PC 가 켜져 있으면 EC2 에 접속한 누구나 랑이 · 몽실 사장과 대화할 수 있어요 (측정: 대답 1.0~1.4초, 직접 부를 때와 같음).
- 이 PC 가 꺼져 있으면(30초 동안 릴레이가 안 오면) 서버가 기다리지 않고 바로 NPC 고정 대사로 대답해요.
- 인증은 3D worker 와 같은 `WORKER_CREDENTIALS` (`X-Worker-Id` · `X-Worker-Secret`).
- 표준 라이브러리만 써서 따로 설치할 것이 없어요. 대사 내용은 로그에 남기지 않아요.

## 실행

1. Ollama 를 켜 두세요 (`ollama list` 에 `qwen3:8b`).
2. 프로젝트 루트 `.env` 에 EC2 주소를 넣어요. `WORKER_CREDENTIALS` 는 EC2 와 같은 값이어야 해요.

   ```
   NPC_RELAY_SERVER=https://<EC2 게임 서버 주소>
   ```

3. 켜기:

   ```bash
   py -3.11 npc-relay/relay.py      # macOS/Linux: python3 npc-relay/relay.py
   ```

   `NPC 릴레이 시작` 이 나오고, EC2 로그에 `NPC 릴레이 연결됨` 이 찍히면 돼요.

## 서버 쪽

- `prod` 프로필은 기본이 `NPC_MODE=relay` 예요 (`application-prod.properties`). 로컬 개발은 기본 `direct` (서버가 같은 PC 의 Ollama 를 직접 부름).
- 말로 걸기(🎤, npc-voice)는 아직 릴레이를 거치지 않아요. EC2 에서는 🎤 를 눌러도 "잘 못 들었어" 로 대답하고, 글 대화와 브라우저 목소리는 돼요.
- 줄과 작업은 서버 메모리에 있어요 (백엔드 한 대 전제).
