# npc-voice — 랑이와 말로 대화하기 (로컬 전용)

[로컬 LLM NPC](../docs/designs/local-llm-npc-architecture.md) 5단계. Spring 백엔드만 부르는 작은 서비스예요 (`127.0.0.1:8790`).

| 하는 일 | 쓰는 것 | 장치 |
|---|---|---|
| 플레이어 녹음 → 글 | [faster-whisper](https://github.com/SYSTRAN/faster-whisper) `small` (int8) | CPU |
| 랑이 대사 → 목소리 (선택) | [MeloTTS](https://github.com/myshell-ai/MeloTTS) 한국어 | CPU |

GPU 는 Qwen3(Ollama) · Hunyuan 이 쓰므로 여기는 CPU 만 써요. 녹음은 글로 바꾼 뒤 버리고 저장하지 않아요.

## 실행 (추천: Docker — 듣기 + 랑이 목소리 모두)

```bash
docker compose --profile npc up -d npc-voice      # 처음엔 이미지 빌드(약 6GB) · 모델 받기로 몇 분 걸림
curl http://127.0.0.1:8790/health                  # {"stt": true, "tts": true} 면 준비 끝
```

Windows 의 애플리케이션 제어 정책(스마트 앱 컨트롤)이 MeloTTS 를 막는 PC 에서도 리눅스 컨테이너 안이라 돼요.
밖으로는 `127.0.0.1:8790` 에만 열려요. 모델은 `seoulisland-npc-voice-cache` 볼륨에 남아서 다음부터는 1~2분이면 켜져요.

## 실행 (Docker 없이 — 듣기만)

```bash
cd npc-voice
uv venv --python 3.11 .venv          # 또는 python -m venv .venv
uv pip install --python .venv/Scripts/python.exe -r requirements.txt
.venv/Scripts/python server.py       # macOS/Linux: .venv/bin/python server.py
```

처음 켤 때 whisper 모델(약 500MB)을 받아요. `GET /health` 가 `"stt": true` 면 준비 끝이에요.

- `NPC_VOICE_PORT` (기본 8790) · `NPC_STT_MODEL` (기본 small, 더 정확하게는 medium) · `NPC_TTS_SPEED`
- 백엔드 쪽 주소는 `NPC_VOICE_URL` (기본 `http://127.0.0.1:8790`)

## 랑이 목소리 (MeloTTS, 선택)

```bash
uv pip install --python .venv/Scripts/python.exe torch torchaudio --index-url https://download.pytorch.org/whl/cpu
uv pip install --python .venv/Scripts/python.exe -r requirements-tts.txt
```

MeloTTS 가 없거나 못 불러오면 `/tts` 는 503 이고, 게임은 **브라우저 기본 한국어 목소리**(Windows 는 Microsoft Heami)로 읽어요.

> Windows 의 스마트 앱 컨트롤(애플리케이션 제어 정책)이 켜져 있으면 MeloTTS 가 쓰는 numba DLL 이 차단돼요
> (`DLL load failed while importing _helperlib: 애플리케이션 제어 정책에서 이 파일을 차단했습니다`).
> 이때도 듣기와 브라우저 목소리는 그대로 돼요.

## 측정 (2026-10-22, CPU)

- MeloTTS (Docker): 대사 전체를 한 번에 만들면 약 4.8초 → **문장마다** 만들어 첫 문장을 바로 틀면 첫 소리까지 보통 1~3초
  (트는 동안 다음 문장을 만듦). MeloTTS 는 부를 때마다 고정 비용이 커서 8자보다 짧은 조각은 다음 문장과 합쳐요.
- 목소리는 MeloTTS KR 하나지만 NPC 마다 높이를 바꿔요 (`/tts` 의 `speed` · `pitch`, 랑이 0.88 낮게 · 몽실 사장 1.06).
  wav 의 재생 속도를 바꾸는 방식이라 계산 비용이 없어요. 만든 목소리를 다시 whisper 로 들으면 거의 그대로 알아들어요.

- 4~5초 녹음 → 글: 약 1.5초 (모델 준비 약 22초, 한 번만)
- "안녕, 랑이야. 나 내일 수학 시험 있어." → 그대로 들음. 이름은 `HINT` 로 미리 알려 줘야 '강의'로 잘못 듣지 않음
- 1~2초짜리 아주 짧은 말은 자주 틀림

## 쉬는 모드 목소리 미리 만들기 (설계 npc-life-companion 6-5)

GPU 가 꺼진 쉬는 모드에서 주민은 미리 써 둔 노트로 대답하고, 그 목소리는 미리 만든 파일을 틀어요 (목소리 자리를 안 씀).

```bash
docker compose --profile npc up -d npc-voice      # TTS 가 켜져 있어야 함 (/health 의 "tts": true)
py -3.11 tools/npc-voice-prebake.py               # 빠진 것만 → npc-voice/prebaked/{code}/{변형 id}-{문장 해시}.ogg (ffmpeg 없으면 .wav)
py -3.11 tools/npc-voice-prebake.py --clean       # 노트를 고쳐서 안 쓰게 된 파일 지우기
```

- 저장소에는 안 올려요 (`.gitignore`). 백엔드는 `NPC_VOICE_PREBAKED_DIR` (로컬 기본 `../npc-voice/prebaked`) 폴더를 `GET /api/v1/npcs/{code}/voice/{파일}` 로 내줘요.
- 운영: 만든 폴더를 서버로 복사해 백엔드 컨테이너에 붙이고 `NPC_VOICE_PREBAKED_DIR` 를 그 경로로. 파일이 없으면 화면은 브라우저 목소리로 읽어요.
