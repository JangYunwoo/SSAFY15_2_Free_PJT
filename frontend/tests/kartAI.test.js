import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KART_PHYSICS, KART_TUNING, SIM_HZ, AI, DIFFICULTIES } from '../src/game/minigames/kartConfig.js';
import { runRace, kartSummary } from '../src/game/minigames/kartRace.js';
import { createRoster, createDriver, decide, scriptedPlayer, AI_ROSTER, catchUpFactor } from '../src/game/minigames/kartAI.js';
import { speedOf } from '../src/game/minigames/kartPhysics.js';
import { rng } from '../src/game/rng.js';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

// 고정 seed 경기: 플레이어(kart 0)는 스크립트, AI 3대. lane rotation = 출발 칸을 seed 마다 돌림
function race(seed, difficulty = 'NORMAL', { collisions = true, watch = null } = {}) {
  const roster = createRoster({ difficulty, rng: rng(seed * 7919) });
  const controllers = [scriptedPlayer(rng(seed)), ...roster.map((ai) => (k, r) => decide(ai, k, r, r.karts[0]))];
  const stats = { maxSpeed: 0, maxStep: 0, outside: 0, stuckLeft: 0 };
  const stuck = new Map();
  const { race: r } = runRace({ seed, controllers, collisions, gridOrder: [0, 1, 2, 3].map((_, i) => (i + seed) % 4), onTick(rc) {
    for (const k of rc.karts) {
      if (k.isPlayer || k.race.finished) continue;
      const step = Math.hypot(k.position.x - k.prevPosition.x, k.position.z - k.prevPosition.z);
      if (!rc.events.some((e) => e.tick === rc.tick && e.type === 'recover' && e.kart === k.id)) stats.maxStep = Math.max(stats.maxStep, step);
      stats.maxSpeed = Math.max(stats.maxSpeed, speedOf(k));
      if (Math.abs(k.lateral) > rc.track.shape.wall + 1e-3) stats.outside++;
      // stuck: throttle>0.5 · speed<0.2 · 3초 누적 이동 < 0.25m
      const s = stuck.get(k.id) || { t: 0, x: k.position.x, z: k.position.z };
      if (speedOf(k) < 0.2 && Math.hypot(k.position.x - s.x, k.position.z - s.z) < 0.25) s.t += rc.dt; else Object.assign(s, { t: 0, x: k.position.x, z: k.position.z });
      stuck.set(k.id, s);
    }
    watch?.(rc);
  } });
  for (const s of stuck.values()) if (s.t >= 3) stats.stuckLeft++;
  return { race: r, roster, stats };
}

test('AI returns only an intent and never moves the kart itself', () => {
  const { race: r } = runRace({ seed: 1, maxTicks: 10, controllers: [] });
  const k = r.karts[1], before = JSON.stringify({ p: k.position, v: k.velocity, h: k.heading });
  const ai = createDriver({ difficulty: 'NORMAL', personality: 'technician', rng: rng(1) });
  const intent = decide(ai, k, r, r.karts[0]);
  assert.deepEqual(Object.keys(intent).sort(), ['boost', 'brake', 'drift', 'recover', 'steer', 'throttle']);
  assert.equal(JSON.stringify({ p: k.position, v: k.velocity, h: k.heading }), before);
  assert.throws(() => createDriver({ personality: 'technician' }), /rng/);
});

test('three personalities share one physics config, collider and top speed', () => {
  const { race: r } = runRace({ seed: 3, maxTicks: 1, controllers: [] });
  for (const k of r.karts) assert.equal(k.cfg, KART_PHYSICS);
  assert.deepEqual(AI_ROSTER, ['technician', 'bully', 'drifter']);
  // 난이도 표: reaction 180/120/80ms · target 0.84/0.92/1.00 · noise ±0.025/±0.015/±0.005
  assert.deepEqual(['BEGINNER', 'NORMAL', 'EXPERT'].map((d) => [DIFFICULTIES[d].reaction, DIFFICULTIES[d].speedFactor, DIFFICULTIES[d].steerNoise]),
    [[0.18, 0.84, 0.025], [0.12, 0.92, 0.015], [0.08, 1.0, 0.005]]);
  const ais = createRoster({ difficulty: 'EXPERT', rng: rng(1) });
  assert.deepEqual(ais.map((a) => a.reactionTicks), Array(3).fill(Math.round(0.08 * SIM_HZ)));
});

test('catch-up only scales the AI target by at most ±8%', () => {
  for (const gap of [-100, -5, -1, 0, 0.5, 1, 3, 100]) {
    const f = catchUpFactor(gap);
    assert.ok(f >= 1 - AI.catchUp - 1e-12 && f <= 1 + AI.catchUp + 1e-12, `gap ${gap} → ${f}`);
  }
  assert.equal(catchUpFactor(0.5), 1);
  assert.ok(catchUpFactor(10) > 1 && catchUpFactor(-10) < 1);
});

test('AI uses only the injected rng (global Math.random untouched) and is reproducible', () => {
  const real = Math.random;
  Math.random = () => { throw new Error('Math.random used'); };
  try {
    const a = race(5), b = race(5);
    assert.deepEqual(a.race.karts.map((k) => kartSummary(a.race, k)), b.race.karts.map((k) => kartSummary(b.race, k)));
  } finally { Math.random = real; }
});

test('20 fixed-seed races: all three AI finish, none stuck, no teleport, no speed-cap or boundary violation', () => {
  for (const seed of SEEDS) {
    const { race: r, stats } = race(seed, 'NORMAL');
    for (const k of r.karts.slice(1)) {
      assert.ok(k.race.finished, `seed ${seed} kart ${k.id} did not finish`);
      assert.equal(k.race.checkpointCount, 24);
    }
    assert.equal(stats.stuckLeft, 0, `seed ${seed} stuck`);
    assert.ok(stats.maxSpeed <= KART_TUNING.speedCap + 1e-9, `seed ${seed} speed ${stats.maxSpeed}`);
    assert.ok(stats.maxStep <= (KART_TUNING.speedCap / SIM_HZ) + 1e-6, `seed ${seed} jump ${stats.maxStep}`);
    assert.equal(stats.outside, 0, `seed ${seed} boundary`);
  }
});

test('difficulty ordering over the same 20 seeds: BEGINNER ≥ NORMAL×1.03, NORMAL ≥ EXPERT×1.02, all 60 AI finish', () => {
  const mean = {};
  for (const d of ['BEGINNER', 'NORMAL', 'EXPERT']) {
    let sum = 0, finished = 0;
    for (const seed of SEEDS) {
      const { race: r } = race(seed, d);
      const ai = r.karts.slice(1);
      finished += ai.filter((k) => k.race.finished).length;
      sum += ai.reduce((a, k) => a + k.race.finishTime, 0) / 3;
    }
    assert.equal(finished, 60, `${d} finishers`);
    mean[d] = sum / SEEDS.length;
  }
  assert.ok(mean.BEGINNER >= mean.NORMAL * 1.03, JSON.stringify(mean));
  assert.ok(mean.NORMAL >= mean.EXPERT * 1.02, JSON.stringify(mean));
});

test('with collision and recovery on, AI contact pushes the scripted player onto grass at most once in 20 races', () => {
  let incidents = 0, contacts = 0;
  for (const seed of SEEDS) {
    const open = []; // 플레이어가 길 위에서 AI 와 닿은 tick
    race(seed, 'NORMAL', { watch(rc) {
      const p = rc.karts[0];
      for (const e of rc.events) if (e.tick === rc.tick && e.type === 'kartHit' && (e.a === 0 || e.b === 0) && p.surface !== 'grass') { open.push(rc.tick); contacts++; }
      while (open.length && rc.tick - open[0] > SIM_HZ) open.shift();
      if (open.length && p.surface === 'grass') { incidents++; open.length = 0; }
    } });
  }
  assert.ok(contacts > 0, 'fixture should include some contact');
  assert.ok(incidents <= 1, `player pushed to grass ${incidents} times (${contacts} contacts)`);
});

test('AI corners brake before the bend and drift only where a drift fits', () => {
  const ai = createDriver({ difficulty: 'EXPERT', personality: 'technician', rng: rng(2) });
  const targets = [], drifts = [];
  runRace({ seed: 2, kartCount: 1, playerIds: [], controllers: [(k, r) => { const it = decide(ai, k, r, null); targets.push(ai.plan.target); if (it.drift) drifts.push(k.trackIndex); return it; }] });
  assert.ok(Math.min(...targets) < KART_PHYSICS.maxSpeed * 0.8, 'slows for corners');
  assert.ok(Math.max(...targets) >= KART_PHYSICS.maxSpeed * 0.99, 'full speed on straights');
  assert.ok(drifts.length > 0, 'uses drift somewhere');
  const startStraight = drifts.filter((i) => i < 20 || i > 465).length; // 출발 직선에선 drift 안 함
  assert.equal(startStraight, 0);
});
