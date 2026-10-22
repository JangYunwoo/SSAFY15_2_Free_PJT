# npc-voice — 랑이와 말로 대화하기 (로컬 전용)

[로컬 LLM NPC](../docs/designs/local-llm-npc-architecture.md) 5단계. Spring 백엔드만 부르는 작은 서비스예요 (`127.0.0.1:8790`).

| 하는 일 | 쓰는 것 | 장치 |
|---|---|---|
| 플레이어 녹음 → 글 | [faster-whisper](https://github.com/SYSTRAN/faster-whisper) `small` (int8) | CPU |
| 랑이 대사 → 목소리 (선택) | [MeloTTS](https://github.com/myshell-ai/MeloTTS) 한국어 | CPU |

GPU 는 Qwen3(Ollama) · Hunyuan 이 쓰므로 여기는 CPU 만 써요. 녹음은 글로 바꾼 뒤 버리고 저장하지 않아요.

## 실행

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

- 4~5초 녹음 → 글: 약 1.5초 (모델 준비 약 22초, 한 번만)
- "안녕, 랑이야. 나 내일 수학 시험 있어." → 그대로 들음. 이름은 `HINT` 로 미리 알려 줘야 '강의'로 잘못 듣지 않음
- 1~2초짜리 아주 짧은 말은 자주 틀림
