import { BGM_TRACK, BGM_TRACKS } from './bgmTracks.js';

// ============================================================
//  🎵 장소별 배경음악 (곡 목록: bgmTracks.js)
//  - 장소가 바뀌면 지금 곡을 줄이며 멈추고 새 곡을 키움 (BGM_FADE 초) · 같은 곡 장소끼리는 끊지 않고 이어서
//  - 멈춘 곡은 그 자리를 기억해 다시 오면 이어서 (처음부터 다시 시작하지 않음)
//  - 끊김 없는 반복: 곡마다 <audio> 둘을 번갈아 씀 · 끝나기 LOOP_XFADE 초 전에 다른 쪽을 처음부터 키우며 겹침
//  - 브라우저 정책: 첫 클릭 · 키 입력 뒤에 재생 (막히면 다음 입력 때 다시)
//    오디오는 입력 처리 안에서 한 번 재생해 둔 것만 나중에 마음대로 틀 수 있음 (모바일 사파리 등) → 첫 입력 때 모든 곡의 오디오를 만들어 깨워 둠
//  - 탭을 떠나면 줄이며 멈추고 돌아오면 다시 · 보이스 채팅 중엔 음량을 VOICE_DUCK 배로
//  - 설정(켜기 · 음량)은 이 브라우저에 저장 (hudScale.js · npcVoice.js 와 같이 기기별)
// ============================================================
export const BGM_FADE = 1.5;     // 장소가 바뀔 때 줄이기 · 키우기 (초)
export const LOOP_XFADE = 1.5;   // 반복할 때 끝 · 처음을 겹치는 길이 (초)
export const HIDE_FADE = 0.5;    // 탭을 떠날 때 · 돌아올 때 (초)
export const DUCK_FADE = 0.6;    // 보이스 채팅 켜고 끌 때 (초)
export const VOICE_DUCK = 0.35;  // 보이스 채팅 중 음량 배율
export const TOGGLE_FADE = 0.5;  // 음악 켜기 · 끄기 (초)
export const DEFAULT_BGM = Object.freeze({ on: true, volume: 0.5 });
const PREF = 'seoulisland.bgm';
const TICK = 0.05;

// 섬 곡을 트는 큰 구역 (world.areaName)
const ISLAND_AREAS = new Set(['강원 아일랜드', '농장섬', '바다']);

// 지금 있는 곳 → 곡 id (null: 배경음악 없음)
//  우선순위: 미니게임(끔) > 레이싱 센터 > 카지노 > 건물 안 > 운전 · 동승 > 섬 · 바다 > 마을
export function bgmTrackFor({ mode, interiorKind, driving, riding, taxi, seaFishing, area } = {}) {
  if (mode === 'mini') return null;
  if (mode === 'racing') return 'driving';
  if (mode === 'interior') return interiorKind === 'casino' ? 'casino' : 'lounge';
  if (mode === 'world') {
    if (driving || riding) return 'driving';
    if (taxi || seaFishing || ISLAND_AREAS.has(area)) return 'island';
  }
  return 'town';
}

export function normalizeBgmSettings(v) {
  const on = typeof v?.on === 'boolean' ? v.on : DEFAULT_BGM.on;
  const volume = typeof v?.volume === 'number' && Number.isFinite(v.volume) ? Math.min(1, Math.max(0, v.volume)) : DEFAULT_BGM.volume;
  return { on, volume };
}
export function loadBgmSettings(storage = globalThis.localStorage) {
  try { const raw = storage?.getItem(PREF); return normalizeBgmSettings(raw ? JSON.parse(raw) : null); } catch { return { ...DEFAULT_BGM }; }
}
function saveBgmSettings(s, storage) {
  try { storage?.setItem(PREF, JSON.stringify(s)); } catch { /* 저장이 막혀도 이번엔 적용 */ }
}

const toward = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

function browserEnv() {
  const doc = globalThis.document;
  return {
    storage: globalThis.localStorage,
    createAudio: (src) => { const a = new Audio(`${import.meta.env?.BASE_URL ?? '/'}${src}`); a.preload = 'none'; return a; }, // 틀 때 받음 (처음에 17MB 를 다 받지 않게)
    hidden: () => !!doc?.hidden,
    now: () => performance.now() / 1000,
    onGesture: (fn) => { for (const t of ['pointerdown', 'keydown', 'touchstart']) addEventListener(t, fn, { capture: true }); },
    setInterval: (fn, ms) => setInterval(fn, ms),
  };
}

export class BgmPlayer {
  constructor({ publish = () => {}, env = browserEnv() } = {}) {
    this.env = env;
    this.publish = publish;
    this.settings = loadBgmSettings(env.storage);
    this.track = null;          // 지금 장소의 곡 id
    this.tracks = new Map();    // id → { els: [audio, audio?], cur, gain, xf }
    this.unlocked = false;      // 첫 입력을 받았는지 (브라우저 자동 재생 정책)
    this.duck = 1; this.duckTarget = 1;
    this.master = this.settings.on ? 1 : 0; // 켜기 · 끄기 페이드 (꺼져 있어도 장소 곡은 계속 골라 둠 → 켜면 지금 장소 곡이 바로)
    this.vis = env.hidden() ? 0 : 1;
    this.primed = false;
    env.onGesture(() => { if (!this.unlocked) { this.unlocked = true; this.prime(); this.tick(0); } }); // 입력 처리 안에서 바로 재생 (모바일 사파리)
    // 숨은 탭은 타이머가 1초에 한 번쯤으로 느려짐 → 실제 흐른 시간으로 (한 번에 0.5초까지)
    let last = env.now?.() ?? 0;
    if (env.setInterval) env.setInterval(() => { const t = env.now(); this.tick(Math.min(0.5, t - last)); last = t; }, TICK * 1000);
    this.push();
  }

  push() { this.publish({ on: this.settings.on, volume: this.settings.volume, track: this.track }); }

  // 장소 곡 고르기 (같은 곡이면 그대로 이어서)
  play(id) {
    const next = id && BGM_TRACK[id] ? id : null;
    if (next === this.track) return;
    this.track = next;
    this.push();
  }
  setOn(on) { this.settings = { ...this.settings, on: !!on }; saveBgmSettings(this.settings, this.env.storage); this.push(); }
  toggle() { this.setOn(!this.settings.on); }
  setVolume(v) { this.settings = normalizeBgmSettings({ ...this.settings, volume: v }); saveBgmSettings(this.settings, this.env.storage); this.push(); }
  // 보이스 채팅이 켜져 있는 동안 낮춤
  setDuck(on) { this.duckTarget = on ? VOICE_DUCK : 1; }

  slot(id) {
    let s = this.tracks.get(id);
    if (!s) { s = { els: [this.env.createAudio(BGM_TRACK[id].file), this.env.createAudio(BGM_TRACK[id].file)], cur: 0, gain: 0, xf: null }; this.tracks.set(id, s); }
    return s;
  }

  // 첫 입력 안에서 모든 곡의 오디오를 소리 없이 잠깐 틀었다 멈춤 → 나중에 장소가 바뀔 때 입력 없이도 틀 수 있게
  prime() {
    if (this.primed) return;
    this.primed = true;
    for (const t of BGM_TRACKS) {
      for (const el of this.slot(t.id).els) {
        if (!el.paused) continue;
        el.muted = true;
        let p;
        try { p = el.play(); } catch { p = null; }
        Promise.resolve(p).catch(() => {}).finally(() => { el.muted = false; });
        el.pause();
      }
    }
  }

  // play() 를 부르면 paused 는 바로 false (막히면 다시 true) → 재생 중엔 한 번만 부름
  start(el) {
    if (!el.paused) return;
    let p;
    try { p = el.play(); } catch { p = Promise.reject(); }
    Promise.resolve(p).catch((e) => { if (e?.name === 'NotAllowedError') { this.unlocked = false; this.primed = false; } }); // 자동 재생 정책에 막히면 다음 입력 때 다시 (pause 로 끊긴 AbortError 는 무시)
  }

  tick(dt) {
    const hidden = this.env.hidden();
    this.vis = toward(this.vis, hidden ? 0 : 1, dt / HIDE_FADE);
    this.duck = toward(this.duck, this.duckTarget, dt / DUCK_FADE);
    this.master = toward(this.master, this.settings.on ? 1 : 0, dt / TOGGLE_FADE);
    const wanted = this.unlocked ? this.track : null;
    if (wanted) this.slot(wanted);
    for (const [id, s] of this.tracks) {
      const want = id === wanted ? 1 : 0;
      s.gain = toward(s.gain, want, dt / BGM_FADE);
      const silent = (s.gain <= 0 && !want) || (hidden && this.vis <= 0) || (!this.settings.on && this.master <= 0);
      if (silent) { for (const el of s.els) if (!el.paused) el.pause(); s.xf = null; continue; } // 자리는 그대로 기억
      let el = s.els[s.cur];
      // 반복: 끝나기 LOOP_XFADE 초 전 다른 쪽을 처음부터 키움
      if (!s.xf && Number.isFinite(el.duration) && el.duration > LOOP_XFADE * 4 && el.currentTime >= el.duration - LOOP_XFADE) {
        const o = 1 - s.cur;
        s.els[o].currentTime = 0;
        s.xf = { from: s.cur, t: 0 };
        s.cur = o; el = s.els[o];
      }
      const base = this.settings.volume * s.gain * this.duck * this.vis * this.master;
      if (s.xf) {
        s.xf.t = Math.min(1, s.xf.t + dt / LOOP_XFADE);
        const out = s.els[s.xf.from];
        out.volume = base * (1 - s.xf.t);
        el.volume = base * s.xf.t;
        if (s.xf.t >= 1) { out.pause(); s.xf = null; }
      } else el.volume = base;
      this.start(el);
    }
  }
}
