import { BGM_TRACK, BGM_TRACKS } from './bgmTracks.js';

// ============================================================
//  🎵 장소별 배경음악 (곡 목록: bgmTracks.js)
//  - 페이지에 플레이어는 하나뿐 (getBgm · 엔진을 다시 만들어도 같은 플레이어 · 예전 것이 남아 있으면 정리)
//  - 장소가 바뀌면 지금 곡을 다 줄여 멈춘 다음에 새 곡을 키움 (각 BGM_FADE 초 · 두 곡이 겹쳐 들리지 않게)
//    멈춘 곡은 받아 둔 소리 데이터까지 내려놓음 (다시 오면 처음부터) · 같은 곡 장소끼리는 끊지 않고 이어서
//  - 끊김 없는 반복: 곡마다 <audio> 둘을 번갈아 씀 · 끝나기 LOOP_XFADE 초 전에 다른 쪽을 처음부터 (짧게 겹침)
//  - 브라우저 정책: 첫 클릭 · 키 입력 뒤에 재생 (막히면 다음 입력 때 다시)
//    오디오는 입력 처리 안에서 한 번 재생해 둔 것만 나중에 마음대로 틀 수 있음 (모바일 사파리 등) → 첫 입력 때 모든 곡의 오디오를 만들어 깨워 둠
//  - 탭을 떠나면 줄이며 멈추고 돌아오면 다시 · 탭을 닫거나 페이지를 떠나면(pagehide) 바로 전부 멈춤
//  - 피로 방지: 같은 장소에 BGM_FATIGUE.fadeFrom 초 머물면 서서히 줄여 BGM_FATIGUE.offAt 초에 꺼짐 (켜기 설정은 그대로)
//    장소가 바뀌면(같은 곡이어도) 원래 음량으로 · 시간도 새로 · 쉬는 중에 음악 버튼을 누르면 다시
//  - 설정(켜기 · 음량)은 이 브라우저에 저장 (hudScale.js · npcVoice.js 와 같이 기기별)
// ============================================================
export const BGM_FADE = 1.5;     // 장소가 바뀔 때 줄이기 · 키우기 (초)
export const LOOP_XFADE = 0.3;   // 반복할 때 끝 · 처음을 겹치는 길이 (초 · 길면 같은 곡 두 개처럼 들림)
export const HIDE_FADE = 0.5;    // 탭을 떠날 때 · 돌아올 때 (초)
export const TOGGLE_FADE = 0.5;  // 음악 켜기 · 끄기 · 피로 방지에서 되살아날 때 (초)
// 피로 방지 (초): 한 장소에 머문 시간이 fadeFrom 부터 줄기 시작해 offAt 에 꺼짐
//  확인할 때만 짧게: 개발 서버 주소에 ?bgmFatigue=10,15
export const BGM_FATIGUE = Object.freeze({ fadeFrom: 120, offAt: 180 });
export const DEFAULT_BGM = Object.freeze({ on: true, volume: 0.5 });
const PREF = 'seoulisland.bgm';
const TICK = 0.05;

// 섬 곡을 트는 큰 구역 (world.areaName)
const ISLAND_AREAS = new Set(['강원 아일랜드', '농장섬', '바다']);

// 지금 있는 곳 → 곡 id (null: 배경음악 없음)
//  우선순위: 첫 튜토리얼(신규 · 다시 보기) > 미니게임(끔) > 레이싱 센터 > 카지노 > 건물 안 > 운전 · 동승 > 강원 아일랜드 클럽 > 섬 · 바다 > 마을
//  inClub: 강원 아일랜드 야외 클럽 플로어 둘레 (gangwonClub.js) · 'club' 곡이 목록에 있을 때만 (곡 파일을 받기 전엔 섬 곡 그대로)
export function bgmTrackFor({ mode, interiorKind, driving, riding, taxi, seaFishing, area, tutorial, inClub } = {}) {
  if (tutorial) return 'tutorial';
  if (mode === 'mini') return null;
  if (mode === 'racing') return 'driving';
  if (mode === 'interior') return interiorKind === 'casino' ? 'casino' : 'lounge';
  if (mode === 'world') {
    if (driving || riding) return 'driving';
    if (inClub && BGM_TRACK.club) return 'club';
    if (taxi || seaFishing || ISLAND_AREAS.has(area)) return 'island';
  }
  return 'town';
}

// 피로 방지의 "장소": 건물 안은 그 건물(층 · 집) · 섬 위는 구 · 섬 · 한강 · 바다 단위(world.placeName) + 탈것을 타고 내릴 때
export function bgmPlaceFor({ mode, interiorPlace, placeName, driving, riding, taxi, seaFishing, tutorial } = {}) {
  if (tutorial) return 'tutorial';
  if (mode === 'interior') return `in:${interiorPlace ?? ''}`;
  if (mode === 'world') return `out:${placeName ?? ''}${driving || riding ? ':car' : taxi ? ':boat' : seaFishing ? ':fish' : ''}`;
  return mode ?? '';
}

// 머문 시간 → 피로 방지 음량 배율 (1 → 0)
export function fatigueLevel(t, { fadeFrom, offAt } = BGM_FATIGUE) {
  if (t <= fadeFrom) return 1;
  if (t >= offAt) return 0;
  return 1 - (t - fadeFrom) / (offAt - fadeFrom);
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

// 개발 서버에서만: ?bgmFatigue=10,15 → 피로 방지 시간을 짧게
function devFatigue() {
  if (!import.meta.env?.DEV || typeof location === 'undefined') return null;
  const m = /^(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/.exec(new URLSearchParams(location.search).get('bgmFatigue') || '');
  return m && +m[2] > +m[1] ? { fadeFrom: +m[1], offAt: +m[2] } : null;
}

function browserEnv() {
  const doc = globalThis.document, base = import.meta.env?.BASE_URL ?? '/';
  const off = [];
  const on = (target, type, fn, opt) => { target.addEventListener(type, fn, opt); off.push(() => target.removeEventListener(type, fn, opt)); };
  return {
    storage: globalThis.localStorage,
    url: (file) => new URL(`${base}${file}`, location.href).href,
    createAudio: (url) => { const a = new Audio(url); a.preload = 'none'; return a; }, // 틀 때 받음 (처음에 17MB 를 다 받지 않게)
    hidden: () => !!doc?.hidden,
    now: () => performance.now() / 1000,
    onGesture: (fn) => { for (const t of ['pointerdown', 'keydown', 'touchstart']) on(globalThis, t, fn, { capture: true }); },
    onPageHide: (hide, show) => { on(globalThis, 'pagehide', hide); on(globalThis, 'pageshow', show); },
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); off.push(() => clearInterval(id)); },
    fatigue: devFatigue(),
    dispose: () => { while (off.length) off.pop()(); },
  };
}

export class BgmPlayer {
  constructor({ publish = () => {}, env = browserEnv() } = {}) {
    this.env = env;
    this.publish = publish;
    this.settings = loadBgmSettings(env.storage);
    this.fatigue = env.fatigue || BGM_FATIGUE;
    this.track = null;          // 지금 장소의 곡 id
    this.place = null;          // 지금 장소 (피로 방지 시간을 새로 세는 기준)
    this.placeT = 0;            // 이 장소에서 음악이 나온 시간 (초)
    this.tracks = new Map();    // id → { url, els: [audio, audio], cur, gain, fat, xf }
    this.unlocked = false;      // 첫 입력을 받았는지 (브라우저 자동 재생 정책)
    this.halted = false;        // 페이지를 떠남 (pagehide) → 모든 소리 멈춤
    this.master = this.settings.on ? 1 : 0; // 켜기 · 끄기 페이드 (꺼져 있어도 장소 곡은 계속 골라 둠 → 켜면 지금 장소 곡이 바로)
    this.vis = env.hidden() ? 0 : 1;
    this.primed = false;
    env.onGesture(() => { if (!this.unlocked) { this.unlocked = true; this.prime(); this.tick(0); } }); // 입력 처리 안에서 바로 재생 (모바일 사파리)
    env.onPageHide?.(() => this.halt(), () => { this.halted = false; });
    // 숨은 탭은 타이머가 1초에 한 번쯤으로 느려짐 → 실제 흐른 시간으로 (한 번에 0.5초까지)
    let last = env.now?.() ?? 0;
    if (env.setInterval) env.setInterval(() => { const t = env.now(); this.tick(Math.min(0.5, t - last)); last = t; }, TICK * 1000);
    this.push();
  }

  push() {
    const m = { on: this.settings.on, volume: this.settings.volume, track: this.track, resting: this.resting };
    if (this.pushed && Object.keys(m).every((k) => m[k] === this.pushed[k])) return;
    this.pushed = m;
    this.publish(m);
  }

  // 피로 방지로 꺼져 쉬는 중 (켜기 설정은 켜짐 그대로)
  get resting() { return this.settings.on && !!this.track && BGM_TRACK[this.track].fatigue !== false && this.placeT >= this.fatigue.offAt; }

  // 장소 곡 고르기 · place 가 바뀌면 피로 방지 시간을 새로 (같은 곡이면 끊지 않고 이어서)
  play(id, place = id) {
    if (place !== this.place) { this.place = place; this.placeT = 0; }
    // fresh 곡(튜토리얼)을 새로 고르면: 떠나며 줄어드는 중이었어도 내려놓고 처음부터
    if (id !== this.track && BGM_TRACK[id]?.fresh) { const s = this.tracks.get(id); if (s?.gain > 0) { this.unload(s); s.gain = 0; } }
    this.track = id && BGM_TRACK[id] ? id : null;
    this.push();
  }
  // 음악 버튼 · Shift+M: 쉬는 중이면 다시 틀고(시간 새로) · 아니면 켜기/끄기
  toggle() {
    if (this.resting) { this.placeT = 0; this.push(); return; }
    this.setOn(!this.settings.on);
  }
  setOn(on) {
    if (on && !this.settings.on) this.placeT = 0; // 다시 켜면 원래 음량부터
    this.settings = { ...this.settings, on: !!on }; saveBgmSettings(this.settings, this.env.storage); this.push();
  }
  setVolume(v) {
    const previous = this.settings.volume;
    this.settings = normalizeBgmSettings({ ...this.settings, volume: v });
    saveBgmSettings(this.settings, this.env.storage);
    this.push();
    if (this === globalThis[KEY] && this.settings.volume !== previous) {
      for (const listener of volumeListeners) listener();
    }
  }
  // 지금 소리가 나는 곡 수 (개발 확인용)
  audible() { return [...this.tracks.values()].filter((s) => s.els.some((el) => !el.paused && el.volume > 0)).length; }

  slot(id) {
    let s = this.tracks.get(id);
    if (!s) {
      const url = this.env.url ? this.env.url(BGM_TRACK[id].file) : BGM_TRACK[id].file;
      s = { url, els: [this.env.createAudio(url), this.env.createAudio(url)], cur: 0, gain: 0, fat: 1, xf: null };
      this.tracks.set(id, s);
    }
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
  start(s, el) {
    if (!el.paused) return;
    if (el.unloaded) { el.src = s.url; el.unloaded = false; } // 내려놓았던 곡은 처음부터 다시 받음
    let p;
    try { p = el.play(); } catch { p = Promise.reject(); }
    Promise.resolve(p).catch((e) => { if (e?.name === 'NotAllowedError') { this.unlocked = false; this.primed = false; } }); // 자동 재생 정책에 막히면 다음 입력 때 다시 (pause 로 끊긴 AbortError 는 무시)
  }

  // 장소를 떠나 다 줄어든 곡: 멈추고 받아 둔 소리 데이터까지 내려놓음 (오디오 자체는 깨워 둔 것이라 남김)
  unload(s) {
    for (const el of s.els) {
      if (!el.paused) el.pause();
      if (el.unloaded) continue;
      el.removeAttribute?.('src'); el.load?.(); el.unloaded = true;
    }
    s.cur = 0; s.xf = null; s.fat = 1;
  }

  // 페이지를 떠남: 페이드 없이 바로 전부 멈춤
  halt() {
    this.halted = true;
    for (const s of this.tracks.values()) { s.gain = 0; for (const el of s.els) if (!el.paused) el.pause(); s.xf = null; }
  }

  // 플레이어를 버림 (예전 플레이어 정리): 소리 · 타이머 · 입력 감지 모두 끔
  dispose() {
    this.halt();
    for (const s of this.tracks.values()) this.unload(s);
    this.tracks.clear();
    this.env.dispose?.();
    this.disposed = true;
  }

  tick(dt) {
    if (this.disposed || this.halted) return;
    const hidden = this.env.hidden();
    this.vis = toward(this.vis, hidden ? 0 : 1, dt / HIDE_FADE);
    this.master = toward(this.master, this.settings.on ? 1 : 0, dt / TOGGLE_FADE);
    const wanted = this.unlocked ? this.track : null;
    if (wanted) this.slot(wanted);
    // 피로 방지: 실제로 음악이 나오는 동안만 시간을 셈
    if (wanted && this.settings.on && !hidden) { this.placeT += dt; this.push(); }
    const fatLevel = fatigueLevel(this.placeT, this.fatigue);
    // 다른 곡이 아직 남아 있으면(줄어드는 중) 새 곡은 기다림 → 앞 곡이 다 줄어든 뒤 키움 (겹치지 않게)
    //  (피로 방지로 이미 소리가 없는 곡은 기다리지 않음 → 다른 장소 곡이 바로 원래 음량으로)
    const fading = [...this.tracks].some(([id, s]) => id !== wanted && s.gain > 0 && s.fat > 0);
    for (const [id, s] of this.tracks) {
      const want = id === wanted && !fading ? 1 : 0;
      s.gain = toward(s.gain, want, dt / BGM_FADE);
      // 피로 방지 배율: 줄 때는 시간표대로 · 되살아날 때(장소 이동 · 버튼)는 짧게 키움 · 떠나는 곡은 그대로
      const fl = BGM_TRACK[id].fatigue === false ? 1 : fatLevel; // 튜토리얼 곡은 피로 방지로 줄이지 않음
      if (id === wanted) s.fat = fl < s.fat ? fl : toward(s.fat, fl, dt / TOGGLE_FADE);
      if (s.gain <= 0 && !want) { if (id !== wanted) this.unload(s); else for (const el of s.els) if (!el.paused) el.pause(); continue; }
      const silent = (hidden && this.vis <= 0) || (!this.settings.on && this.master <= 0) || s.fat <= 0;
      if (silent) { for (const el of s.els) if (!el.paused) el.pause(); s.xf = null; continue; } // 자리는 그대로 기억
      let el = s.els[s.cur];
      // 반복: 끝나기 LOOP_XFADE 초 전 다른 쪽을 처음부터 (짧게 겹쳐 틈 없이)
      if (!s.xf && Number.isFinite(el.duration) && el.duration > 10 && el.currentTime >= el.duration - LOOP_XFADE) {
        const o = 1 - s.cur;
        if (s.els[o].unloaded) { s.els[o].src = s.url; s.els[o].unloaded = false; }
        s.els[o].currentTime = 0;
        s.xf = { from: s.cur, t: 0 };
        s.cur = o; el = s.els[o];
      }
      const base = this.settings.volume * (BGM_TRACK[id].level ?? 1) * s.gain * this.vis * this.master * s.fat;
      if (s.xf) {
        s.xf.t = Math.min(1, s.xf.t + dt / LOOP_XFADE);
        const out = s.els[s.xf.from];
        out.volume = base * (1 - s.xf.t);
        el.volume = base * s.xf.t;
        if (s.xf.t >= 1) { out.pause(); s.xf = null; }
      } else el.volume = base;
      this.start(s, el);
    }
  }
}

// 페이지에 하나뿐인 배경음악 플레이어 (엔진을 다시 만들어도 이어서 씀 · 이 파일이 새로 고쳐져 클래스가 바뀌면 예전 것을 정리하고 새로)
const KEY = '__seoulIslandBgm';
const volumeListeners = new Set();
export function getIslandVolume() {
  return (globalThis[KEY]?.settings ?? loadBgmSettings()).volume;
}
export function onIslandVolume(listener) {
  volumeListeners.add(listener);
  return () => volumeListeners.delete(listener);
}

/** 섬 배경음악 음량. 0%는 끄고, 다시 올리면 같은 곡을 바로 켠다. */
export function setIslandMusicVolume(volume) {
  const player = getBgm();
  player.setVolume(volume);
  player.setOn(Number(volume) > 0);
}

export function getBgm({ publish, env } = {}) {
  let p = globalThis[KEY];
  if (p && !(p instanceof BgmPlayer)) { p.dispose?.(); p = null; }
  if (!p || p.disposed) p = globalThis[KEY] = new BgmPlayer({ publish, env });
  else if (publish) { p.publish = publish; p.pushed = null; p.push(); }
  return p;
}
