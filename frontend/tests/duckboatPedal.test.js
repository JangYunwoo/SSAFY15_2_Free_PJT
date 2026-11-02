import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RULES, L, HW, MAX_V, DRAG, pedalTarget, tapRate, tapKick, approach, aiTarget, botSkill, botMisses, itemLayout } from '../src/game/minigames/duckboatPedal.js';
import shared from '../../shared/duckboat-race.json' with { type: 'json' };
import { rng } from '../src/game/rng.js';

const DT = 1 / 60;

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

test('1초에 2~7번 누를 때 유저 평균 속도 vs 봇 평균 속도 (6척, 200판)', () => {
  const rows = table([2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7]);
  console.log('\n 회/초 | 유저 평균 | 봇 평균 | 가장 빠른 봇 | 평균 순위 | 1등 확률');
  for (const x of rows) console.log(` ${String(x.rate).padEnd(4)} | ${x.me.toFixed(2).padStart(8)} | ${x.bot.toFixed(2).padStart(6)} | ${x.best.toFixed(2).padStart(11)} | ${x.rank.toFixed(2).padStart(8)} | ${(x.win * 100).toFixed(0).padStart(5)}%`);
  const at = (r) => rows.find((x) => x.rate === r);
  // 3회/초 = 봇 평균과 비슷 (±6%), 평균 2등 안팎
  assert.ok(Math.abs(at(3).me / at(3).bot - 1) < 0.06 && at(3).rank < 2.5, `3회/초 ${at(3).me} vs ${at(3).bot}, ${at(3).rank}위`);
  // 6~7회/초 = 봇 평균보다 조금 빠름
  assert.ok(at(6).me > at(6).bot * 1.02 && at(7).me > at(7).bot * 1.05 && at(7).me < MAX_V);
  // 1초 2번은 봇보다 느려서 뒤, 4번부터는 거의 1등
  assert.ok(at(2).me < at(2).bot && at(2).rank > 4 && at(4).rank < 1.3);
});

test('규칙은 shared/duckboat-race.json 한 곳 (멀티 서버와 같은 숫자)', () => {
  assert.equal(RULES, shared);
  assert.equal(L, RULES.course.length); assert.equal(HW, 7);
  assert.ok(Math.abs(MAX_V - shared.maxSpeed * shared.speed * shared.userPower) < 1e-9);
  assert.ok(shared.maxTapsPerSecond >= 10, '사람이 낼 수 있는 연타(7~8번)는 서버가 버리지 않게');
});

test('부표 배치: 같은 시드면 똑같고, 다른 시드면 달라짐 · 모두 물길 안', () => {
  const a = itemLayout(1234), b = itemLayout(1234), c = itemLayout(99);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  for (const it of a) {
    assert.ok(Math.abs(it.x) <= HW - RULES.items.xMargin + 1e-9 && it.z < 0 && it.z > -L);
    assert.ok(['buoy', 'boost', 'whirl', 'box', 'fake'].includes(it.kind) && (it.kind === 'buoy') === (['buoy', 'log'].includes(it.look)));
  }
  assert.equal(a.filter((it) => it.kind === 'whirl').length, RULES.whirl.count);
  assert.equal(a.filter((it) => it.kind === 'box' || it.kind === 'fake').length, RULES.box.rows * RULES.box.perRow);
  const base = a.filter((it) => it.kind === 'buoy' || it.kind === 'boost'), share = base.filter((it) => it.kind === 'buoy').length / base.length;
  assert.ok(base.length > 20 && share > 0.4 && share < 0.85, `장애물 ${base.length}개 중 ${share}`);
});

test('봇이 못 피하는 부표는 다섯 개 중 하나쯤', () => {
  let miss = 0, n = 0;
  for (const it of itemLayout(7)) for (let i = 1; i < 6; i++) { n++; if (botMisses(it.z, i)) miss++; }
  assert.ok(miss / n > 0.1 && miss / n < 0.3, `${miss}/${n}`);
});
