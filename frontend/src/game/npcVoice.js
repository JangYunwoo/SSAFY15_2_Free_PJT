import { npcApi } from '../api/npcApi.js';

// ============================================================
//  🎤 LLM NPC 와 말로 대화 (5단계)
//  - 듣기: 🎤 를 누르면 녹음 → 다시 누르거나 8초가 지나면 서버(faster-whisper)가 글로 바꿈 → 글 대화와 똑같이 보냄
//  - 말하기: 대답의 speechId 로 서버 목소리(MeloTTS)를 받아 재생. 없으면(503 등) 브라우저 기본 한국어 목소리로 읽음
//  - 마이크는 🎤 를 누를 때만 열고, 녹음이 끝나면 바로 닫음. 녹음은 서버에서 글로 바꾼 뒤 버림 (저장 안 함)
// ============================================================
export const MAX_RECORD_MS = 8000;
const PREF = 'seoulisland.npcVoice';

// 목소리 켬/끔 (이 브라우저에만 기억)
export function voiceOn() {
  try { return localStorage.getItem(PREF) !== 'off'; } catch { return true; }
}
export function setVoiceOn(on) {
  try { localStorage.setItem(PREF, on ? 'on' : 'off'); } catch { /* 저장 못 해도 이번엔 적용 */ }
}

export function micSupported() {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
}

// 녹음 한 번: start() → stop() 이 Blob 을 돌려줌. 시간이 다 되면 onTimeout
export class NpcMic {
  constructor({ onTimeout } = {}) { this.onTimeout = onTimeout; this.rec = null; this.stream = null; this.timer = null; }

  get recording() { return !!this.rec; }

  async start() {
    if (this.rec) return;
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported?.(t));
    this.chunks = [];
    this.rec = new MediaRecorder(this.stream, type ? { mimeType: type } : undefined);
    this.rec.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.rec.start();
    this.timer = setTimeout(() => this.onTimeout?.(), MAX_RECORD_MS);
  }

  // 녹음 끝 → Blob (녹음 중이 아니면 null)
  stop() {
    const rec = this.rec;
    if (!rec) return Promise.resolve(null);
    return new Promise((resolve) => {
      rec.onstop = () => resolve(new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' }));
      rec.stop();
      this.release();
    });
  }

  cancel() { if (this.rec) { this.rec.onstop = null; try { this.rec.stop(); } catch { /* 이미 멈춤 */ } } this.release(); }

  release() {
    clearTimeout(this.timer); this.timer = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null; this.rec = null;
  }
}

// NPC 목소리 재생기: 한 번에 한 대사만 (새 대사가 오면 앞 대사는 멈춤)
export class NpcSpeaker {
  constructor() { this.audio = null; this.url = null; this.token = 0; }

  // pitch: 브라우저 목소리로 읽을 때 높낮이 (NPC 마다 다름)
  async say(code, speechId, text, pitch = 1) {
    this.stop();
    const token = ++this.token;
    if (speechId) {
      try {
        const blob = await npcApi.speech(code, speechId);
        if (token !== this.token) return;
        this.url = URL.createObjectURL(blob);
        this.audio = new Audio(this.url);
        await this.audio.play();
        return;
      } catch { /* 서버 목소리가 없으면 아래 브라우저 목소리로 */ }
    }
    if (token === this.token) this.browserSay(text, pitch);
  }

  // 브라우저(운영체제) 기본 한국어 목소리 (랑이는 덩치 큰 호랑이라 낮게)
  browserSay(text, pitch = 1) {
    const synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
    if (!synth || !text) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR'; u.pitch = pitch; u.rate = 1.05;
    const ko = synth.getVoices().find((v) => v.lang?.startsWith('ko'));
    if (ko) u.voice = ko;
    synth.speak(u);
  }

  stop() {
    this.token++;
    if (this.audio) { this.audio.pause(); this.audio = null; }
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }
}
