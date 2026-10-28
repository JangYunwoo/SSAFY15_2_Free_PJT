FROM python:3.11-slim
WORKDIR /app
RUN pip install --no-cache-dir torch==2.14.0 --index-url https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir "laya[serve]==0.4.15"
ENV LAYA_HOST=0.0.0.0 LAYA_PORT=8791 LAYA_DEVICE=cpu \
    LAYA_PRELOAD=1 LAYA_MODELS=multilingual LAYA_MAX_LOADED=1 LAYA_THREADS=4
EXPOSE 8791
CMD ["laya-serve"]
