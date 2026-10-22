# 랑이 목소리 서비스 (faster-whisper + MeloTTS 한국어, CPU). Windows 의 애플리케이션 제어 정책이 MeloTTS 의
# numba DLL 을 막는 PC 에서도 리눅스 컨테이너 안이라 돈다. 밖으로는 127.0.0.1:8790 에만 연다 (compose.yml).
FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends git build-essential libsndfile1 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN pip install --no-cache-dir torch==2.5.1 torchaudio==2.5.1 --index-url https://download.pytorch.org/whl/cpu
COPY requirements.txt requirements-tts.txt ./
RUN pip install --no-cache-dir -r requirements.txt -r requirements-tts.txt \
    && python -m unidic download \
    && python -c "import nltk; nltk.download('averaged_perceptron_tagger_eng', quiet=True)"
COPY server.py ./

ENV NPC_VOICE_HOST=0.0.0.0 NPC_VOICE_PORT=8790
EXPOSE 8790
CMD ["python", "server.py"]
