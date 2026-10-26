// 아주 작은 8비트 효과음 (외부 파일 없이 WebAudio로 생성)
import { prefs } from './prefs.js';

export const SOUND_OFF = 'sound.off'; // 폰 설정에서 효과음 끄기 · 회원은 서버 프로필 설정에 둠
let ac = null;
function ctx() {
  if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
function tone(freq, dur = 0.1, type = 'square', vol = 0.08, slide = 0, delay = 0) {
  if (prefs.get(SOUND_OFF)) return;
  const a = ctx(); if (!a) return;
  const t0 = a.currentTime + delay;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
const silentSlotSpin = () => ({ stopReel() {}, stop() {} });

function slotSpin() {
  if (prefs.get(SOUND_OFF) || !ctx()) return silentSlotSpin();
  // 레버를 당기는 짧은 상승음 뒤에 기계식 릴의 규칙적인 딸깍임을 얹는다.
  tone(170, 0.16, 'sawtooth', 0.035, 210);
  tone(520, 0.05, 'square', 0.025, -180, 0.09);
  let beat = 0;
  let active = true;
  const stopped = new Set();
  const timer = setInterval(() => {
    if (prefs.get(SOUND_OFF)) return;
    tone(520 + (beat++ % 2) * 75, 0.025, 'square', 0.018, -230);
    tone(145, 0.035, 'triangle', 0.012, -50);
  }, 110);
  const stop = () => { if (active) { active = false; clearInterval(timer); } };
  return {
    stopReel(index) {
      if (!active || stopped.has(index)) return;
      stopped.add(index);
      tone(230 - index * 20, 0.11, 'triangle', 0.055, -130);
      tone([440, 523, 659][index] ?? 659, 0.13, 'sine', 0.035, 80, 0.035);
      if (stopped.size === 3) stop();
    },
    stop,
  };
}

export const sfx = {
  unlock: () => ctx(),
  click: () => tone(660, 0.05, 'square', 0.05),
  jump: () => tone(300, 0.15, 'square', 0.05, 400),
  step: () => tone(120 + Math.random() * 30, 0.04, 'triangle', 0.04),
  talk: () => tone(500 + Math.random() * 200, 0.03, 'square', 0.025),
  open: () => { tone(523, 0.08); tone(784, 0.12, 'square', 0.08, 0, 0.08); },
  catch: (combo = 0) => tone(600 + Math.min(combo, 12) * 40, 0.08, 'square', 0.07, 300),
  gold: () => { tone(880, 0.08); tone(1175, 0.08, 'square', 0.08, 0, 0.07); tone(1568, 0.14, 'square', 0.08, 0, 0.14); },
  miss: () => tone(200, 0.12, 'triangle', 0.06, -80),
  hurt: () => tone(160, 0.25, 'sawtooth', 0.09, -100),
  tick: () => tone(440, 0.1, 'square', 0.06),
  go: () => tone(880, 0.25, 'square', 0.07),
  end: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.15, 'square', 0.07, 0, i * 0.1)); },
  coin: () => { tone(988, 0.06); tone(1319, 0.15, 'square', 0.07, 0, 0.06); },
  slotSpin,
  rouletteStart: () => { tone(150, 0.35, 'triangle', 0.04, 280); tone(360, 0.18, 'sine', 0.02, -90, 0.05); },
  roulettePeg: (speed = 1) => {
    const force = Math.max(0, Math.min(1, speed));
    tone(720 + 240 * force, 0.022, 'square', 0.012 + force * 0.005, -300);
    tone(220, 0.04, 'triangle', 0.018 + force * 0.006, -130);
  },
  rouletteStop: (multiplier = 0) => {
    tone(170, 0.1, 'triangle', 0.05, -80);
    if (multiplier > 0) { tone(659, 0.12, 'sine', 0.035, 0, 0.07); tone(988, 0.18, 'sine', 0.025, 0, 0.14); }
    else tone(195, 0.18, 'triangle', 0.045, -110, 0.06);
  },
  // 리듬게임용: 원하는 음 (주파수 Hz, 길이 초)
  note: (freq, dur = 0.25, type = 'square', vol = 0.06) => tone(freq, dur, type, vol),
  drum: (kind = 'kick') => kind === 'kick' ? tone(110, 0.08, 'triangle', 0.09, -60) : tone(1800 + Math.random() * 400, 0.03, 'square', 0.02),
};
