import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_V, DRAG, pedalTarget, tapRate, tapKick, approach, aiTarget, botSkill } from '../src/game/minigames/duckboatPedal.js';
import { rng } from '../src/game/rng.js';

const L = 220, DT = 1 / 60;

// 부표·물살·충돌 없이 곧은 물길 레이스 — duckboat.js step() 과 같은 순서 (목표까지 가속 → 저항)
// 유저는 1초에 rate 번, 간격을 ±jitter 만큼 흔들어 누름 (사람 손처럼 불규칙)
function race(rate, seed, { n = 6, jitter = 0.2 } = {}) {
  const r = rng(seed);
  const me = { z: 0, v: 0, taps: [], next: 0.3, done: 0 };
  const bots = Array.from({ length: n - 1 }, (_, k) => ({ z: 0, v: 0, skill: botSkill(r(), k === 0), wob: r() * 6, done: 0 }));
  let t = 0;
  while (t < 70 && (!me.done || bots.some((b) => !b.done))) {
    t += DT;
    if (!me.done && t >= me.next) { me.taps.push(t); me.v = tapKick(me.v, me.taps, t); me.next = t + (1 / rate) * (1 + (r() * 2 - 1) * jitter); }
    for (const b of bots) if (!b.done) b.v = approach(b.v, aiTarget(b.skill, b.wob, t, me.z - b.z, false), DT);
    if (!me.done) me.v = approach(me.v, pedalTarget(tapRate(me.taps, t)), DT);
    for (const b of [me, ...bots]) {
      if (b.done) continue;
      b.v *= Math.exp(-DRAG * DT); b.z += b.v * DT;
      if (b.z >= L) b.done = t;
    }
  }
  const rank = 1 + bots.filter((b) => b.done && b.done < (me.done || Infinity)).length;
  const botAvg = bots.reduce((s, b) => s + L / (b.done || 70), 0) / bots.length;
  return { meAvg: L / (me.done || 70), botAvg, best: Math.max(...bots.map((b) => L / (b.done || 70))), rank };
}

function table(rates, runs = 200) {
  return rates.map((rate) => {
    const rs = Array.from({ length: runs }, (_, i) => race(rate, 1000 + i));
    const avg = (f) => rs.reduce((s, x) => s + f(x), 0) / runs;
    return { rate, me: avg((x) => x.meAvg), bot: avg((x) => x.botAvg), best: avg((x) => x.best), rank: avg((x) => x.rank), win: avg((x) => (x.rank === 1 ? 1 : 0)) };
  });
}

test('연타 빠르기 측정: 일정한 박자는 그 빠르기 그대로, 멈추면 떨어짐', () => {
  const taps = [];
  for (let i = 0; i < 10; i++) taps.push(i * 0.2);
  assert.ok(Math.abs(tapRate(taps, 1.81) - 5) < 1e-6);
  assert.ok(tapRate(taps, 2.3) < 3);            // 0.5초 손 뗌 → 3회/초 아래
  assert.equal(tapRate(taps, 3.0), 0);          // 1초 넘게 안 누름
});

test('목표 속도 곡선: 단조 증가, MAX_V 넘지 않음', () => {
  let prev = -1;
  for (let r = 0; r <= 14; r += 0.25) { const v = pedalTarget(r); assert.ok(v >= prev && v <= MAX_V); prev = v; }
  assert.equal(pedalTarget(20), MAX_V);
});

test('유저가 멈추면 배도 서서히 멈춤', () => {
  let v = 7; const taps = [0];
  for (let t = 0; t < 4; t += DT) { v = approach(v, pedalTarget(tapRate(taps, t + 2)), DT); v *= Math.exp(-DRAG * DT); }
  assert.ok(v < 0.5);
});

test('1초에 3~7번 누를 때 유저 평균 속도 vs 봇 평균 속도 (6척, 200판)', () => {
  const rows = table([3, 3.5, 4, 4.5, 5, 6, 7]);
  console.log('\n 회/초 | 유저 평균 | 봇 평균 | 가장 빠른 봇 | 평균 순위 | 1등 확률');
  for (const x of rows) console.log(` ${String(x.rate).padEnd(4)} | ${x.me.toFixed(2).padStart(8)} | ${x.bot.toFixed(2).padStart(6)} | ${x.best.toFixed(2).padStart(11)} | ${x.rank.toFixed(2).padStart(8)} | ${(x.win * 100).toFixed(0).padStart(5)}%`);
  const at = (r) => rows.find((x) => x.rate === r);
  // 3.5~4.5회/초 = 봇 평균과 비슷 (±6%)
  for (const r of [3.5, 4, 4.5]) assert.ok(Math.abs(at(r).me / at(r).bot - 1) < 0.06, `${r}회/초 ${at(r).me} vs ${at(r).bot}`);
  // 6~7회/초 = 봇 평균보다 조금 빠름
  assert.ok(at(6).me > at(6).bot * 1.02 && at(7).me > at(7).bot * 1.05 && at(7).me < MAX_V);
  // 3회/초는 봇보다 느림
  assert.ok(at(3).me < at(3).bot);
  // 순위: 천천히 누르면 뒤, 빠르게 누르면 앞
  assert.ok(at(3).rank > 3.5 && at(7).rank < 2);
});
