# npc-relay — EC2 게임의 NPC 를 이 PC 의 GPU 로 대답하게 하기

[로컬 LLM NPC](../docs/designs/local-llm-npc-architecture.md) 를 GPU 없는 서버(EC2)에서도 쓰기 위한 릴레이예요.
3D 차량 worker 와 같은 방식이라 **이 PC 의 Ollama 를 인터넷에 열지 않아요.**

```text
플레이어 → EC2 게임 서버 (NPC_MODE=relay) ── 질문을 줄에 세움
                     ▲  /api/internal/v1/npc-llm/claim (길게 기다림)
                     │
이 PC: relay.py ─────┘ → 로컬 Ollama(qwen3) 로 답 → /complete 로 돌려줌
```

- 이 PC 가 켜져 있으면 EC2 에 접속한 누구나 김싸피 · 몽실 사장과 대화할 수 있어요 (측정: 대답 1.0~1.4초, 직접 부를 때와 같음).
- 이 PC 가 꺼져 있으면(30초 동안 릴레이가 안 오면) 서버가 기다리지 않고 바로 NPC 고정 대사로 대답해요.
- 인증은 3D worker 와 같은 `WORKER_CREDENTIALS` (`X-Worker-Id` · `X-Worker-Secret`).
- 표준 라이브러리만 써서 따로 설치할 것이 없어요. 대사 내용은 로그에 남기지 않아요.

## 실행

1. Ollama 를 켜 두세요 (`ollama list` 에 `hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q4_K_M` · 말 벡터용 `bge-m3`). 말로 대화하려면 npc-voice 도 켜 두세요 (기본 `http://127.0.0.1:8790`, 바꾸려면 `NPC_RELAY_VOICE`).
   대답 1개 · 목소리 1개를 동시에 받아요 (`NPC_RELAY_CHAT_WORKERS` · `NPC_RELAY_VOICE_WORKERS`). Ollama 나 npc-voice 가
   꺼져 있으면 그 일은 안 가져가요 (30초마다 다시 확인).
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

## 여러 PC 로 (보험 · 나눠 일하기)

데스크탑 말고 노트북(RTX 4050 · 4060 · 4070 …)에서도 릴레이를 켜면 **같은 줄에서 같이 일해요.**

- 한 대가 꺼져도 다른 PC 가 대답해요. 모든 PC 가 꺼졌을 때만 NPC 가 고정 대사를 해요.
- 대답은 PC 마다 한 번에 하나만 가져가요. 한 PC 가 대답을 만드는 중이면 다음 질문은 놀고 있는 PC 가 받아요.
- 할 수 있는 일만 가져가요. npc-voice 가 없는 노트북은 대답만 하고, 목소리는 npc-voice 가 있는 PC 가 만들어요.
- 어떤 PC 가 실패하면(Ollama 오류 · 모델 없음 등) 서버가 그 작업을 다른 PC 에 한 번 더 맡겨요.
- PC 가 일을 가져간 **도중에** 꺼지면 그 한 건은 시간 초과(30초) 뒤 고정 대사가 돼요. 다음 질문부터는 다른 PC 가 받아요.
- 같은 PC 에서 3D worker(ai-worker)도 켜 두면 **차를 만드는 동안은 대답을 쉬어요.** worker 가 Ollama 모델을 GPU 에서 내리고
  임시 폴더에 `seoulisland-gpu-busy` 표시를 두면, 릴레이는 대답을 안 가져가고 이미 가져온 대답은 돌려줘서 다른 PC 가 해요.
  목소리(CPU)는 계속 받아요. 3D 가 끝나면 다시 받고, 첫 대답은 모델을 다시 올리느라 5~10초 더 걸려요. 끄려면 worker 에 `GPU_SHARE=false`.

노트북에서 켜는 법:

1. Ollama 설치 → `ollama pull hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q4_K_M` · `ollama pull bge-m3` (서버가 정한 모델 이름이 PC 에 있어야 해요)
   → **kanana 는 받은 뒤 꼭 같은 이름으로 다시 만들어요**: `ollama create hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q4_K_M -f npc-relay/kanana.Modelfile`
   (아래 "Ollama 버전 · kanana 템플릿". `setup-laptop.ps1` 은 이걸 자동으로 해요)
2. 프로젝트를 받고 루트 `.env` 에 데스크탑과 같은 두 줄:
   ```
   NPC_RELAY_SERVER=https://<배포 서버 주소>
   WORKER_CREDENTIALS=local-gpu:<데스크탑 .env 와 같은 비밀값>
   ```
3. 데스크탑보다 느린 PC 는 보조로: `.env` 에 `NPC_RELAY_BACKUP=true` (다른 PC 가 0.5초 안에 안 가져간 작업만 맡아요 →
   빠른 PC 가 놀고 있으면 그쪽이 먼저 받아요. 바꾸려면 `NPC_RELAY_BACKUP_DELAY_MS`)
4. `py -3.11 npc-relay/relay.py` (또는 그 PC 에서 로컬 서버를 켜면 같이 켜져요)
5. GPU 메모리가 작은 PC(6GB)는 같은 계열의 작은 판을 써요: `NPC_RELAY_MODEL=hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q3_K_M`
   + Ollama 환경 변수 `OLLAMA_FLASH_ATTENTION=1` · `OLLAMA_KV_CACHE_TYPE=q8_0` (Ollama 를 껐다 켜기). 그 판도 `kanana.Modelfile` 의 FROM 만 바꿔
   같은 이름으로 다시 만들어야 해요 (`setup-laptop.ps1` 이 해 줌). 서버가 보낸 모델 계열과 다르면 무시하고 서버 이름을 써요.
   실제 판은 관리자 NPC 탭 '릴레이 PC' 에 보여요. 측정: [`docs/ops/npc-quant-2026-10-25.md`](../docs/ops/npc-quant-2026-10-25.md)

붙이기 전에 속도부터 재 보세요: `ollama run hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q4_K_M --verbose "안녕"` 의 `eval rate` 가 데스크탑(RTX 4060)보다 많이
낮으면 보조로 두는 게 좋아요. 6GB GPU(RTX 4050 노트북)는 8B 모델(4.9GB)이 GPU 에 다 안 들어가 꽤 느릴 수 있어요.
서버 로그에는 `NPC 릴레이 연결됨: <PC 이름>-xxxx kinds=[chat, stt, tts]` 처럼 PC 마다 한 줄씩 찍혀요 (`NPC_RELAY_NAME` 으로 이름 지정).

## Ollama 버전 · kanana 템플릿

- 확인한 버전: **Ollama 0.40.6** + `kanana.Modelfile` 로 다시 만든 kanana (2026-10-24 노트북). `setup-laptop.ps1` 은 버전이 다르면 경고만 해요.
- 문제 증상 (Modelfile 없이 HF GGUF 그대로): JSON 형식(`format`)을 준 대답이
  `The model produced output that does not match the expected peg-native format` 로 실패하고, 대답 끝에 `<|eot_id|>` 가 새어 나와요.
  그 PC 가 맡은 대답은 실패로 돌아가 다른 PC 에 한 번 더 맡겨져요 (위 "여러 PC 로"). 모든 PC 가 그러면 주민이 대답을 못 해요.
- 고치는 법: GGUF 안의 jinja 템플릿 대신 Llama 3 표준 대화 틀 · 멈춤 토큰(`<|eot_id|>` · `<|start_header_id|>` · `<|end_of_text|>`)으로
  **같은 이름에** 다시 만들어요 → 서버 설정(모델 이름)은 그대로예요.
  ```
  ollama create hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q4_K_M -f npc-relay/kanana.Modelfile
  ```
- Ollama 가 스스로 업데이트되면 다시 깨질 수 있어요. 업데이트 뒤엔 `setup-laptop.ps1` 을 다시 돌리거나 위 한 줄을 다시 실행해요.

## 대화 자리 (GPU 가 감당하는 만큼만)

- PC 마다 동시에 받을 대화 수를 `.env` 에 적어요: `NPC_RELAY_SLOTS` (글 대답) · `NPC_RELAY_VOICE_SLOTS` (서버 목소리). 기본 4 · 2,
  데스크탑 RTX 4060 도 4 · 2 ([부하 테스트 결과](../docs/ops/npc-capacity-desk.md)). 새 PC 는 `tools/npc-load-test.py` 로 재서 정해요
- 서버는 붙어 있는 PC 들의 자리를 더해서 그만큼만 동시에 대화를 받고, 꽉 차면 "지금 다른 주민이랑 얘기 중이야 (대기 N번째)"로 줄을 세워요.
  이미 대화 중인 사람은 끝까지 대화해요. 목소리 자리를 넘으면 새 대화는 브라우저 목소리로
- PC 가 버거우면(최근 대답 4초 넘음 · GPU 남은 메모리 500MB 미만 · 메모리 부족 오류) 그 PC 는 새 대화를 안 받고,
  모든 PC 가 그러면 김싸피는 "잠깐 숨 좀 돌릴게"로 대화를 맺어요. 1분 동안 괜찮으면 다시 받아요
- 관리자 화면: `GET /api/v1/admin/npc/relays` → 붙어 있는 PC 마다 GPU · 메모리 · 자리 · 최근 처리 시간

## 서버 쪽

- 릴레이는 `/api/internal/v1/npc-llm/` 로 붙어요. 운영 nginx 가 이미 `/api/` 를 백엔드로 넘기므로 nginx 는 고칠 필요가 없어요.
  (같은 API 가 `/internal/v1/npc-llm/` 에도 있지만 운영 nginx 는 이 경로를 안 넘겨 405 가 나요.)
- 릴레이의 `WORKER_CREDENTIALS` 가 EC2 백엔드의 `WORKER_CREDENTIALS` 안에 있어야 해요. 다르면 401 로 릴레이가 꺼져요.
- `prod` 프로필은 기본이 `NPC_MODE=relay` 예요 (`application-prod.properties`). 로컬 개발은 기본 `direct` (서버가 같은 PC 의 Ollama 를 직접 부름).
- 말로 걸기(🎤 녹음 → 글)와 NPC 목소리(대사 → wav)도 릴레이를 거쳐요 (작업 `kind` = `chat` · `stt` · `tts`).
  이 PC 에 npc-voice 가 꺼져 있으면 🎤 는 "잘 못 들었어", 목소리는 브라우저 기본 목소리로 대신해요.
- 줄과 작업은 서버 메모리에 있어요 (백엔드 한 대 전제).
