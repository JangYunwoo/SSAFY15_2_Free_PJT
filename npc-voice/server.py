"""김싸피 목소리 서비스 (로컬 전용): 플레이어 말 → 글(faster-whisper) · 김싸피 대사 → 목소리(MeloTTS 한국어).

Spring 백엔드만 부른다 (127.0.0.1 에만 열림). GPU 는 Qwen3(Ollama) · Hunyuan 이 쓰므로 둘 다 CPU 에서 돈다.
MeloTTS 를 못 불러오면 /tts 는 503 을 주고 브라우저가 Windows 기본 한국어 목소리로 대신 읽는다.

    .venv\\Scripts\\python server.py          (기본 127.0.0.1:8790)

환경 변수: NPC_VOICE_PORT · NPC_VOICE_HOST · NPC_STT_MODEL(기본 small) · NPC_TTS_SPEED(기본 1.2)
"""
from __future__ import annotations

import io
import logging
import os
import threading
import time

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

log = logging.getLogger("npc-voice")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

PORT = int(os.environ.get("NPC_VOICE_PORT", "8790"))
HOST = os.environ.get("NPC_VOICE_HOST", "127.0.0.1")  # Docker 안에서는 0.0.0.0 (밖으로는 127.0.0.1 에만 연다)
STT_MODEL = os.environ.get("NPC_STT_MODEL", "small")
TTS_SPEED = float(os.environ.get("NPC_TTS_SPEED", "1.2"))
MAX_AUDIO_BYTES = 2 * 1024 * 1024  # 10초 남짓 opus 는 100KB 안팎
MAX_TTS_CHARS = 160                # NpcChatService.MAX_SPEECH 와 같음
# 게임 속 이름을 미리 알려 줘야 '싸피'를 '사피'로 잘못 듣지 않음
HINT = "김싸피, 싸피야 안녕! 동글스울 광화문광장에서 경복궁, 숭례문, 명동, 서울역 가자."

app = FastAPI(title="npc-voice")
_stt = None
_tts = None
_tts_speaker = None
_tts_error = None
_lock = threading.Lock()  # MeloTTS 는 한 번에 하나만


def load_stt():
    global _stt
    from faster_whisper import WhisperModel

    started = time.time()
    _stt = WhisperModel(STT_MODEL, device="cpu", compute_type="int8")
    log.info("STT 준비: faster-whisper %s (%.1fs)", STT_MODEL, time.time() - started)


def load_tts():
    global _tts, _tts_speaker, _tts_error
    try:
        from melo.api import TTS

        started = time.time()
        _tts = TTS(language="KR", device="cpu")
        _tts_speaker = _tts.hps.data.spk2id["KR"]
        _tts.tts_to_file("준비됐어.", _tts_speaker, None, speed=TTS_SPEED, quiet=True)  # 첫 합성은 느려서 미리 한 번
        log.info("TTS 준비: MeloTTS KR (%.1fs)", time.time() - started)
    except Exception as e:  # noqa: BLE001 — 없으면 브라우저 목소리로 대신함
        _tts_error = f"{type(e).__name__}: {e}"
        log.warning("MeloTTS 를 못 불러와서 /tts 는 503 (브라우저 목소리로 대신): %s", _tts_error)


@app.get("/health")
def health():
    return {"stt": _stt is not None, "sttModel": STT_MODEL, "tts": _tts is not None, "ttsError": _tts_error}


@app.post("/stt")
async def stt(request: Request):
    """요청 본문 = 녹음 파일 그대로 (webm/opus · wav 등). → {text, seconds}"""
    if _stt is None:
        raise HTTPException(503, "STT 준비 중")
    data = await request.body()
    if not data or len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(400, "녹음이 비었거나 너무 길어요")
    started = time.time()
    segments, info = _stt.transcribe(io.BytesIO(data), language="ko", beam_size=1, vad_filter=True,
                                     condition_on_previous_text=False, initial_prompt=HINT)
    text = " ".join(s.text.strip() for s in segments).strip()
    return {"text": text, "seconds": round(info.duration, 2), "took": round(time.time() - started, 2)}


class Speak(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TTS_CHARS)
    speed: float = Field(default=TTS_SPEED, ge=0.5, le=2.0)  # 들리는 빠르기
    pitch: float = Field(default=1.0, ge=0.7, le=1.4)        # 목소리 높이 (NPC 마다 다르게: 김싸피 조금 낮게 · 몽실 사장 조금 높게)


@app.post("/tts")
def tts(body: Speak):
    """NPC 대사 → audio/wav.

    목소리는 하나(MeloTTS KR)라서 NPC 마다 높이를 바꾼다: speed/pitch 로 만든 뒤 wav 의 재생 속도(표본 수)를 pitch 배로 적는다.
    그러면 높이와 빠르기가 같이 pitch 배가 되어, 들리는 빠르기는 speed 그대로 · 높이만 pitch 배가 된다 (계산 비용 없음).
    """
    if _tts is None:
        raise HTTPException(503, "TTS 없음")
    import soundfile as sf

    with _lock:
        audio = _tts.tts_to_file(body.text, _tts_speaker, None, speed=body.speed / body.pitch, quiet=True)
    buf = io.BytesIO()
    sf.write(buf, audio, int(_tts.hps.data.sampling_rate * body.pitch), format="WAV", subtype="PCM_16")
    return Response(buf.getvalue(), media_type="audio/wav")


if __name__ == "__main__":
    load_stt()
    load_tts()
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning")
