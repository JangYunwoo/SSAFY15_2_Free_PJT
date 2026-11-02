import { createRace, stepRace, tap, steer, toBot, useItem, STEP } from '../src/game/minigames/duckboatRace.js';

// 입력은 "몇 번째 STEP 직전에" 로 정함 (시간 소수점 차이 없이 화면·서버가 똑같이 읽음)
//  taps: { [boat]: [step, ...] } · steers: [[step, boat, dir], ...] · leave: [[step, boat], ...]
//  feet: [boat, ...] = 그 배는 왼발 · 오른발 번갈아 (리듬) · uses: [[step, boat], ...] = 물대포
const every = (from, to, gap) => { const out = []; for (let k = from; k <= to; k += gap) out.push(k); return out; };
export function goldenScenarios() {
  return [
    { name: 'solo-3tps', seed: 1234, boats: 6, humans: 1, steps: 60 * 40, taps: { 0: every(18, 60 * 40, 20) }, steers: [], leave: [] },
    { name: 'two-humans-steer', seed: 99, boats: 6, humans: 2, steps: 60 * 40, taps: { 0: every(10, 60 * 40, 12), 1: every(15, 60 * 40, 20) },
      steers: [[120, 1, -1], [150, 1, 0], [400, 1, 1], [430, 1, 0], [900, 0, 1], [940, 0, 0]], leave: [] },
    { name: 'rhythm-whirl-cannon', seed: 2024, boats: 6, humans: 2, steps: 60 * 45, taps: { 0: every(12, 60 * 45, 12), 1: every(9, 60 * 45, 14) },
      feet: [0], uses: [[60 * 12, 0], [60 * 20, 1], [60 * 30, 0]], steers: [[200, 0, -1], [230, 0, 0], [700, 1, 1], [760, 1, 0]], leave: [] },
    // 아이템 상자 · 물살 · 유람선 · 굽은 물길 · 막판 구조대: 0번은 아이템을 자주 씀, 1번은 아주 느리게 페달 (구조대가 끌어 줌)
    { name: 'items-current-tow', seed: 31337, boats: 6, humans: 2, steps: 60 * 86, taps: { 0: every(10, 60 * 86, 11), 1: every(30, 60 * 86, 50) },
      uses: every(60 * 3, 60 * 80, 45).flatMap((k) => [[k, 0], [k + 7, 1]]), steers: [[300, 0, 1], [340, 0, 0], [900, 0, -1], [960, 0, 0], [1500, 1, 1], [1600, 1, 0]], leave: [] },
    { name: 'leave-to-bot', seed: 7, boats: 4, humans: 2, steps: 60 * 40, taps: { 0: every(18, 60 * 40, 16), 1: every(18, 60 * 8, 15) }, steers: [], leave: [[60 * 8, 1]] },
  ];
}

const r6 = (v) => Math.round(v * 1e6) / 1e6;
export function runScenario(sc) {
  const race = createRace({ seed: sc.seed, boats: sc.boats, humans: sc.humans });
  const tapAt = new Map();
  for (const [boat, list] of Object.entries(sc.taps)) for (const k of list) { if (!tapAt.has(k)) tapAt.set(k, []); tapAt.get(k).push(+boat); }
  const feet = new Set(sc.feet || []), count = new Map();
  const snaps = [];
  for (let k = 1; k <= sc.steps; k++) {
    for (const [s, i, d] of sc.steers) if (s === k) steer(race, i, d);
    for (const [s, i] of sc.leave) if (s === k) toBot(race, i);
    for (const [s, i] of sc.uses || []) if (s === k) useItem(race, i);
    for (const i of tapAt.get(k) || []) { const n = (count.get(i) || 0) + 1; count.set(i, n); tap(race, i, feet.has(i) ? 1 + (n % 2) : 0); }
    stepRace(race, STEP);
    race.events.length = 0;
    if (k % 300 === 0) snaps.push({ step: k, boats: race.boats.map((b) => [r6(b.x), r6(b.z), r6(b.v)]) });
  }
  return { snaps, finish: race.boats.map((b) => ({ rank: b.rank, t: r6(b.finishT) })), skills: race.boats.map((b) => r6(b.skill)), items: race.items.length };
}
export { STEP };
