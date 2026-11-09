import { npcApi } from '../api/npcApi.js';
import { i18n } from '../i18n.js';

// ============================================================
//  🎤 LLM NPC 와 말로 대화 (5단계)
//  - 듣기: 🎤 를 누르면 녹음 → 다시 누르거나 8초가 지나면 서버(faster-whisper)가 글로 바꿈 → 글 대화와 똑같이 보냄
//  - 말하기: 대답의 speechId 로 서버 목소리(MeloTTS)를 받아 재생. 없으면(503 등) 브라우저 기본 한국어 목소리로 읽음
//  - 마이크는 🎤 를 누를 때만 열고, 녹음이 끝나면 바로 닫음. 녹음은 서버에서 글로 바꾼 뒤 버림 (저장 안 함)
// ============================================================
export const MAX_RECORD_MS = 8000;
// 첫 문장 목소리를 이만큼까지만 기다렸다가 글자를 먼저 보여 준다
export const VOICE_WAIT_MS = 2500;
// 브라우저 목소리가 이만큼 지나도 시작(onstart)을 알리지 않으면 글자를 먼저 보여 준다 (onstart 를 안 부르는 브라우저 · 목소리 없음)
export const BROWSER_START_MS = 1500;
const PREF = 'seoulisland.npcVoice';
const voiceListeners = new Set();
let voiceFallback = true;
let voiceOverride = null;
const MIN_SENTENCE = 8;

// 대사를 문장으로 나눈다. 서버(NpcVoiceService.sentences)와 같은 규칙이라 n 번째 문장 목소리와 짝이 맞는다
//  (짧은 조각은 다음 문장에 붙이고, 끝에 남은 짧은 조각은 앞 문장에 붙임)
export function sentences(text) {
  const out = [];
  let cur = '';
  for (const piece of (text || '').trim().split(/(?<=[.?!…~])\s+/)) {
    if (!piece.trim()) continue;
    cur += (cur ? ' ' : '') + piece.trim();
    if (cur.length >= MIN_SENTENCE) { out.push(cur); cur = ''; }
  }
  if (cur) { if (out.length) out[out.length - 1] += ` ${cur}`; else out.push(cur); }
  return out;
}
// 문장마다 대사 안에서 끝나는 글자 위치 (글자를 목소리에 맞춰 문장씩 드러낼 때)
export function sentenceEnds(text) {
  let cursor = 0;
  return sentences(text).map((s) => {
    const at = text.indexOf(s, cursor);
    cursor = at >= 0 ? at + s.length : text.length;
    return cursor;
  });
}

// 브라우저 목소리 · 길이를 모르는 목소리로 읽을 때 초당 글자 수 (한국어 1.05배속 안팎)
const SPOKEN_CPS = 7;

// 목소리 켬/끔 (이 브라우저에만 기억)
export function voiceOn() {
  if (voiceOverride !== null) return voiceOverride;
  try { return localStorage.getItem(PREF) !== 'off'; } catch { return voiceFallback; }
}
export function setVoiceOn(on) {
  const before = voiceOn();
  voiceFallback = !!on;
  try { localStorage.setItem(PREF, on ? 'on' : 'off'); voiceOverride = null; }
  catch { voiceOverride = voiceFallback; } // 저장이 막혀도 현재 세션에는 적용
  if (before !== voiceOn()) for (const listener of voiceListeners) listener();
}
export function subscribeVoice(listener) {
  voiceListeners.add(listener);
  return () => voiceListeners.delete(listener);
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
//  문장 단위로 받아 첫 문장을 바로 틀고, 트는 동안 다음 문장을 미리 받음 (part 가 404 면 다 읽음)
export function npcVoiceInRange(listener, source, range) {
  return !!source && Math.hypot(listener.x - source.x, listener.z - source.z) <= range;
}

export class NpcSpeaker {
  constructor() { this.audio = null; this.url = null; this.token = 0; this.done = null; }

  // pitch: 브라우저 목소리로 읽을 때 높낮이 (NPC 마다 다름)
  // reveal(끝 글자 위치, 초): 문장 목소리가 막 나오기 시작할 때마다 부름 → 화면은 그 문장 글자를 그 시간 동안 드러낸다
  async say(code, speechId, text, pitch = 1, { reveal } = {}) {
    this.stop();
    const token = ++this.token;
    const ends = sentenceEnds(text);
    const show = (to, seconds) => { if (token === this.token) reveal?.(to, seconds); };
    if (speechId && i18n.get() !== 'en') {
      let played = 0;
      try {
        let next = this.part(code, speechId, 0);
        for (let i = 0; ; i++) {
          const blob = await next;
          if (token !== this.token || !blob) return played ? undefined : this.fallback(token, text, pitch, blob, show);
          next = this.part(code, speechId, i + 1);
          next.catch(() => {}); // 먼저 받아 두는 중에 멈춰도 오류를 남기지 않음
          const from = i === 0 ? 0 : ends[i - 1] ?? text.length, to = ends[i] ?? text.length;
          await this.play(blob, token, (seconds) => show(to, seconds ?? (to - from) / SPOKEN_CPS));
          played++;
          if (token !== this.token) return;
        }
      } catch {
        // 중간 문장 목소리를 못 받으면(시간 초과 · 503) 남은 문장을 브라우저 목소리로 이어 읽는다 (예전엔 거기서 조용히 끊겼다)
        if (played) {
          const rest = sentences(text).slice(played).join(' ');
          if (token === this.token && rest) await this.browserSay(rest, pitch, () => show(text.length, rest.length / SPOKEN_CPS));
          return;
        }
        // 서버 목소리가 처음부터 없으면 아래 브라우저 목소리로
      }
    }
    if (token === this.token) await this.browserSay(text, pitch, () => show(text.length, text.length / SPOKEN_CPS));
  }

  // 미리 만든 목소리 파일 하나로 대사 전체 (쉬는 모드 노트 대답, 설계 6-5). 못 받으면(없음 · 끊김) 브라우저 목소리로
  async sayFile(url, text, pitch = 1, { reveal } = {}) {
    this.stop();
    const token = ++this.token;
    const show = (to, seconds) => { if (token === this.token) reveal?.(to, seconds); };
    if (i18n.get() === 'en') {
      await this.browserSay(text, pitch, () => show(text.length, text.length / SPOKEN_CPS));
      return;
    }
    let blob = null;
    try { blob = await npcApi.prebaked(url); } catch { /* 없으면 브라우저 목소리 */ }
    if (token !== this.token) return;
    if (!blob) { await this.browserSay(text, pitch, () => show(text.length, text.length / SPOKEN_CPS)); return; }
    try {
      await this.play(blob, token, (seconds) => show(text.length, seconds ?? text.length / SPOKEN_CPS));
    } catch {
      if (token === this.token) await this.browserSay(text, pitch, () => show(text.length, text.length / SPOKEN_CPS));
    }
  }

  // part 번째 문장 목소리 (없는 문장이면 null = 다 읽음)
  part(code, speechId, i) {
    return npcApi.speech(code, speechId, i).catch((e) => { if (e?.code === 'SPEECH_PART_NOT_FOUND') return null; throw e; });
  }

  // 첫 문장부터 없으면(이상한 경우) 브라우저 목소리로
  fallback(token, text, pitch, blob, show) {
    if (token === this.token && blob === null) return this.browserSay(text, pitch, () => show?.(text.length, text.length / SPOKEN_CPS));
    return undefined;
  }

  // 한 문장 재생, 끝나거나 멈추면 돌아옴. onStart(초 | null): 소리가 나기 시작할 때 한 번 (길이를 모르면 null)
  play(blob, token, onStart) {
    return new Promise((resolve, reject) => {
      if (token !== this.token) { resolve(); return; }
      this.release();
      this.url = URL.createObjectURL(blob);
      const audio = this.audio = new Audio(this.url);
      let started = false;
      const start = () => {
        if (started) return;
        started = true;
        onStart?.(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null);
      };
      this.done = resolve;
      audio.onplaying = start;
      const failed = (error) => {
        if (token !== this.token) { resolve(); return; }
        this.done = null;
        this.release();
        reject(error instanceof Error ? error : new Error('NPC audio playback failed'));
      };
      audio.onended = () => { start(); this.done = null; resolve(); };
      audio.onerror = failed;
      const playing = audio.play();
      (playing?.then ? playing : Promise.resolve()).then(start, failed);
    });
  }

  release() {
    if (this.audio) { this.audio.onended = this.audio.onerror = null; this.audio.pause(); this.audio = null; }
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
  }

  // 브라우저(운영체제) 기본 한국어 목소리 (김싸피는 덩치 큰 청년이라 낮게)
  // pitchOrProfile: 숫자면 높낮이만 (rate 1.05) · 객체 { voice?, pitch, rate } 면 그 목소리 · 값 (6인방, npcVoiceProfile.profileAt)
  // onStart: 소리가 실제로 나기 시작할 때 한 번 (글자를 그때 띄움). 목소리가 없거나 실패하면 바로, 시작을 안 알리면 BROWSER_START_MS 뒤.
  //  돌려주는 Promise 는 그때 풀린다
  browserSay(text, pitchOrProfile = 1, onStart = null) {
    const synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
    if (!synth || !text || typeof SpeechSynthesisUtterance === 'undefined') { onStart?.(); return Promise.resolve(); }
    const p = typeof pitchOrProfile === 'object' && pitchOrProfile ? pitchOrProfile : { pitch: pitchOrProfile };
    const u = new SpeechSynthesisUtterance(text);
    const english = i18n.get() === 'en';
    u.lang = english ? 'en-US' : 'ko-KR'; u.pitch = p.pitch ?? 1; u.rate = p.rate ?? 1.05;
    const voice = english ? synth.getVoices().find((v) => v.lang?.toLowerCase().startsWith('en')) : p.voice || synth.getVoices().find((v) => v.lang?.startsWith('ko'));
    if (voice) u.voice = voice;
    return new Promise((resolve) => {
      let started = false;
      let timer = null;
      const start = () => {
        if (started) return;
        started = true;
        clearTimeout(timer);
        onStart?.();
        resolve();
      };
      timer = setTimeout(start, BROWSER_START_MS);
      u.onstart = start;
      u.onerror = start;
      try { synth.speak(u); } catch { start(); }
    });
  }

  stop() {
    this.token++;
    this.release();
    this.done?.(); this.done = null;
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }
}
