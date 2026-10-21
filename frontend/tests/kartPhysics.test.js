import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KART_PHYSICS, KART_TUNING, DRIFT, BOOST, SURFACES, SIM_HZ, TRACK_SHAPE, validateConfig, toKmh, fromKmh, steerCurve } from '../src/game/minigames/kartConfig.js';
import { buildStraight, buildTrack } from '../src/game/minigames/kartTrack.js';
import { createKart, stepKart, speedOf, forwardSpeed, boostForCharge, grantBoost, PHASE } from '../src/game/minigames/kartPhysics.js';
import { createRace, stepRace, runRace, FixedStep, checksum, kartSummary } from '../src/game/minigames/kartRace.js';
import { scriptedPlayer } from '../src/game/minigames/kartAI.js';
import { rng } from '../src/game/rng.js';

const straight = buildStraight(800);
const wide = buildStraight(800, { ...TRACK_SHAPE, halfRoad: 60, wall: 80 }); // 드리프트 fixture: 넓은 아스팔트 마당
const deg = (r) => (r * 180) / Math.PI;
const T = (sec) => Math.round(sec * SIM_HZ); // 초 → tick

// 곧은 길 위 카트 한 대 (z 축 진행 · lateral 은 x 반대 방향)
function solo({ z = -350, lateral = 0, speed = 0, heading = 0, track = straight, open = false } = {}) {
  if (open) track = wide;
  const k = createKart({ id: 0, isPlayer: true, pose: { x: -lateral, z, heading, index: null } });
  k.velocity.x = Math.sin(heading) * speed; k.velocity.z = Math.cos(heading) * speed;
  const events = [];
  return { k, events, step(input, n = 1, dt = 1 / SIM_HZ) { for (let i = 0; i < n; i++) stepKart(k, input, dt, { track, events }); return k; } };
}
// 시간 기준 조작 trace 를 hz 로 실행 (SIM_HZ oracle · 프레임 독립성)
function runTimed({ hz, seconds, control, setup = {} }) {
  const s = solo(setup), dt = 1 / hz, marks = {};
  for (let i = 0; i < Math.round(seconds * hz); i++) {
    const before = s.events.length;
    s.step(control(i * dt), 1, dt);
    for (const e of s.events.slice(before)) if (marks[e.type] == null) marks[e.type] = (i + 1) * dt;
  }
  return { k: s.k, events: s.events, marks };
}

test('config has every required physics field and boost stays under the speed cap', () => {
  for (const key of ['maxSpeed', 'acceleration', 'brakeForce', 'reverseSpeed', 'lowSpeedSteer', 'highSpeedSteer', 'steerResponse', 'grip', 'offroadGrip', 'mass']) assert.ok(Number.isFinite(KART_PHYSICS[key]) && KART_PHYSICS[key] > 0, key);
  assert.equal(validateConfig(), true);
  assert.throws(() => validateConfig({ ...KART_PHYSICS, grip: 0 }), /grip/);
  // 화면 km/h 와 drift 45km/h 문턱이 같은 변환을 씀
  assert.equal(DRIFT.minSpeed, fromKmh(45));
  assert.equal(Math.round(toKmh(DRIFT.minSpeed)), 45);
  assert.deepEqual(SURFACES.asphalt, { speed: 1, grip: 1 }); assert.deepEqual(SURFACES.curb, { speed: 0.9, grip: 0.85 });
  assert.deepEqual(SURFACES.grass, { speed: 0.45, grip: 0.6 });
});

test('a stopped kart does not rotate in place when steering', () => {
  const s = solo();
  const h0 = s.k.heading;
  s.step({ steer: 1 }, T(2)); s.step({ steer: -1 }, T(2));
  assert.equal(s.k.heading, h0);
  assert.equal(speedOf(s.k), 0);
});

test('30FPS and 60FPS render rates give the same straight distance in 10 seconds (fixed step)', () => {
  const dist = (fps) => {
    const s = solo(), stepper = new FixedStep(SIM_HZ);
    for (let f = 0; f < 10 * fps; f++) stepper.advance(1 / fps, () => s.step({ throttle: 1 }));
    return s.k.position.z - -350;
  };
  const d30 = dist(30), d60 = dist(60);
  assert.ok(d60 > 100, `kart should travel far: ${d60}`);
  assert.ok(Math.abs(d30 - d60) / d60 <= 0.03, `30fps ${d30} vs 60fps ${d60}`);
  assert.ok(Math.abs(d30 - d60) < 1e-6, 'both render rates converge to identical fixed-step results');
});

test('top speed approach is monotonic without big jumps and never exceeds maxSpeed', () => {
  const s = solo(); let prev = 0, maxJump = 0;
  for (let i = 0; i < 8 * SIM_HZ; i++) {
    s.step({ throttle: 1 });
    const v = forwardSpeed(s.k);
    assert.ok(v >= prev - 1e-9, `speed dropped at tick ${i}`);
    maxJump = Math.max(maxJump, v - prev); prev = v;
  }
  assert.ok(maxJump <= (KART_PHYSICS.acceleration / SIM_HZ) * 1.001, `largest step ${maxJump}`);
  assert.ok(prev > KART_PHYSICS.maxSpeed * 0.97 && prev <= KART_PHYSICS.maxSpeed, `reached ${prev}`);
});

test('brake slows first, then reverses; reversing steers the opposite way', () => {
  const s = solo({ speed: 10 });
  let sawStop = false;
  for (let i = 0; i < 3 * SIM_HZ; i++) { s.step({ brake: 1 }); const v = forwardSpeed(s.k); if (Math.abs(v) <= KART_TUNING.stopSpeed) sawStop = true; if (v < -0.5) assert.ok(sawStop, 'reverse only after stopping'); }
  assert.ok(forwardSpeed(s.k) < -1 && forwardSpeed(s.k) >= -KART_PHYSICS.reverseSpeed - 1e-9, `reversing at ${forwardSpeed(s.k)}`);
  const fwd = solo({ speed: 3 }); fwd.step({ throttle: 0.2, steer: 1 }, T(0.5));
  const rev = solo(); rev.step({ brake: 1 }, 2 * SIM_HZ); const h0 = rev.k.heading; rev.step({ brake: 1, steer: 1 }, 30);
  assert.ok(fwd.k.heading < 0, 'forward right steer turns right (heading decreases)');
  assert.ok(rev.k.heading > h0, 'reverse right steer rotates the body the other way');
});

test('high-speed steering yaw is limited by lateral acceleration', () => {
  const s = solo({ speed: KART_PHYSICS.maxSpeed });
  s.step({ throttle: 1 }, T(0.08));
  for (let i = 0; i < 60; i++) {
    const h = s.k.heading; s.step({ throttle: 1, steer: 1 });
    const yaw = Math.abs(s.k.heading - h) * SIM_HZ, v = Math.abs(forwardSpeed(s.k));
    assert.ok(yaw <= Math.min(KART_PHYSICS.lowSpeedSteer, KART_TUNING.maxLateralAccel / Math.max(v, 1)) + 1e-6, `yaw ${yaw} at ${v}`);
  }
});

test('grass slows gradually toward its target speed and asphalt grip returns after leaving it', () => {
  const s = solo({ speed: KART_PHYSICS.maxSpeed, lateral: 5 }); // 잔디 위에서 최고 속도로 진입
  let prev = speedOf(s.k);
  for (let i = 0; i < 3 * SIM_HZ; i++) {
    s.step({ throttle: 1 });
    const v = speedOf(s.k);
    assert.equal(s.k.surface, 'grass');
    assert.ok(prev - v <= 0.6, `no instant stop (${prev} → ${v})`);
    prev = v;
  }
  assert.ok(Math.abs(prev - KART_PHYSICS.maxSpeed * SURFACES.grass.speed) < 0.6, `settles near grass target ${prev}`);
  const back = solo({ speed: prev, lateral: 0 });
  back.step({ throttle: 1 }, 6 * SIM_HZ);
  assert.equal(back.k.surface, 'asphalt');
  assert.ok(speedOf(back.k) > KART_PHYSICS.maxSpeed * 0.95);
  const curb = solo({ lateral: 3.3 }); curb.step({ throttle: 1 }, 1);
  assert.equal(curb.k.surface, 'curb');
});

// ---------- 드리프트 ----------
const driftAt = (speed, steer, opts = {}) => {
  const s = solo({ speed, open: !opts.lateral, ...opts });
  s.step({ throttle: 1, steer, drift: true }, 2);
  return s.k.drift.phase;
};
test('Space on a straight alone never starts a drift', () => {
  const s = solo({ speed: 12, open: true });
  s.step({ throttle: 1, drift: true }, 3 * SIM_HZ);
  assert.equal(s.k.drift.phase, PHASE.NORMAL);
  assert.ok(!s.events.some((e) => e.type === 'driftStart'));
});

test('drift entry needs 45km/h, |steer| ≥ 0.30 and asphalt or curb', () => {
  assert.equal(driftAt(DRIFT.minSpeed - 0.15, 1), PHASE.NORMAL);
  assert.equal(driftAt(DRIFT.minSpeed + 0.15, 1), PHASE.ENTERING);
  assert.equal(driftAt(10, 0.29), PHASE.NORMAL);
  assert.equal(driftAt(10, 0.3), PHASE.ENTERING);
  assert.equal(driftAt(10, -0.3), PHASE.ENTERING);
  assert.equal(driftAt(10, 1, { lateral: 3.3 }), PHASE.ENTERING); // curb
  assert.equal(driftAt(10, 1, { lateral: 5 }), PHASE.NORMAL);   // grass
});

test('charge tiers map to 0.6 / 1.0 / 1.4 second mini boosts', () => {
  assert.equal(boostForCharge(29.9), 0);
  assert.equal(boostForCharge(30), 0.6); assert.equal(boostForCharge(59.9), 0.6);
  assert.equal(boostForCharge(60), 1.0); assert.equal(boostForCharge(89.9), 1.0);
  assert.equal(boostForCharge(90), 1.4); assert.equal(boostForCharge(100), 1.4);
  // 실제로 미끄러져 모은 charge 로 받는 boost
  for (const [hold, want] of [[0.9, 0.6], [1.45, 1.0], [2.0, 1.4]]) {
    const s = solo({ speed: 12, open: true });
    s.step({ throttle: 1, steer: 0.6, drift: true }, Math.round(hold * SIM_HZ));
    const charge = s.k.drift.charge;
    s.step({ throttle: 1, steer: 0 }, 1);
    const ev = s.events.find((e) => e.type === 'driftBoost');
    assert.ok(ev, `hold ${hold}s (charge ${charge.toFixed(1)}) should boost`);
    assert.equal(ev.seconds, want, `hold ${hold}s charge ${charge.toFixed(1)}`);
    assert.ok(Math.abs(s.k.boost.remaining - want) < 0.05);
    assert.equal(s.k.stats.driftCount, 1);
  }
});

test('grass and wall contact cancel the charge with no release boost', () => {
  const g = solo({ speed: 12 });
  g.step({ throttle: 1, steer: 0.6, drift: true }, T(0.5));
  const before = g.k.drift.charge;
  g.k.position.x = -4.2; // 미끄러져 잔디로 나감
  g.step({ throttle: 1, steer: 0.6, drift: true }, 1);
  assert.ok(before > 10, `charge built ${before}`);
  assert.equal(g.k.surface, 'grass');
  assert.equal(g.k.drift.charge, 0);
  g.step({ throttle: 1 }, T(0.05));
  assert.ok(!g.events.some((e) => e.type === 'driftBoost'));
  assert.ok(g.events.some((e) => e.type === 'driftCancel' && e.reason === 'grass'));
  // 벽: 바깥 경계로 미끄러져 들이받음 (잔디를 거치지 않게 벽 바로 앞에서 시작)
  const w = solo({ speed: 12 });
  w.step({ throttle: 1, steer: 0.6, drift: true }, T(0.5));
  const chargeBefore = w.k.drift.charge;
  w.k.position.x = -6.95; w.k.velocity.x = -8; w.k.surface = 'curb';
  w.step({ throttle: 1, steer: 0.6, drift: true }, 1);
  assert.ok(chargeBefore > 10 && w.k.drift.charge === 0, `wall resets charge (${chargeBefore})`);
  assert.ok(w.events.some((e) => e.type === 'wall') && w.events.some((e) => e.reason === 'wall'));
  w.step({ throttle: 1 }, T(0.05));
  assert.ok(!w.events.some((e) => e.type === 'driftBoost'));
});

test('tapping Space repeatedly cannot farm boosts (minimum valid time + release cooldown)', () => {
  const s = solo({ speed: 12, open: true });
  for (let i = 0; i < 40; i++) { s.step({ throttle: 1, steer: 0.6, drift: true }, T(0.1)); s.step({ throttle: 1, steer: 0.6 }, T(0.05)); }
  assert.equal(s.events.filter((e) => e.type === 'driftBoost').length, 0);
  // release 직후에는 cooldown 동안 다시 들어가지 못함
  const c = solo({ speed: 12, open: true });
  c.step({ throttle: 1, steer: 0.6, drift: true }, T(1)); c.step({ throttle: 1, steer: 0.6 }, 1);
  c.step({ throttle: 1, steer: 0.6, drift: true }, Math.floor(DRIFT.releaseCooldown * SIM_HZ) - 2);
  assert.notEqual(c.k.drift.phase, PHASE.ENTERING); assert.notEqual(c.k.drift.phase, PHASE.SLIDING);
  c.step({ throttle: 1, steer: 0.6, drift: true }, T(0.1));
  assert.ok([PHASE.ENTERING, PHASE.SLIDING].includes(c.k.drift.phase), 'after the cooldown a new drift may start');
});

test('counter-steer reduces slip angle and holding full lock too long spins', () => {
  const slipAfter = (steer) => { const s = solo({ speed: 12, open: true }); s.step({ throttle: 1, steer: 1, drift: true }, T(0.5)); s.step({ throttle: 1, steer, drift: true }, T(0.5)); return s.k.drift.slip; };
  const held = slipAfter(1), counter = slipAfter(-0.6);
  assert.ok(counter < held - 0.15, `counter ${deg(counter).toFixed(1)}° < held ${deg(held).toFixed(1)}°`);
  const s = solo({ speed: 12, open: true }); let spun = false;
  for (let i = 0; i < 6 * SIM_HZ && !spun; i++) { s.step({ throttle: 1, steer: 1, drift: true }); spun = s.k.drift.phase === PHASE.SPIN; }
  assert.ok(spun, 'full-lock drift eventually spins');
  assert.equal(s.k.drift.charge, 0);
  s.step({ throttle: 1 }, Math.ceil(DRIFT.spinTime * SIM_HZ) + 2);
  assert.equal(s.k.drift.phase, PHASE.NORMAL);
  assert.ok(!s.events.some((e) => e.type === 'driftBoost'));
});

test('pad and drift boosts refresh to the larger remaining time instead of stacking', () => {
  const s = solo();
  grantBoost(s.k, BOOST.padTime); grantBoost(s.k, 0.6);
  assert.equal(s.k.boost.remaining, BOOST.padTime);
  grantBoost(s.k, 1.4); assert.equal(s.k.boost.remaining, 1.4);
  for (let i = 0; i < 10; i++) grantBoost(s.k, 1.4);
  assert.ok(s.k.boost.remaining <= BOOST.maxRemaining);
  assert.equal(BOOST.stack, 'refresh-max');
  // 부스터 중에도 speedCap 을 넘지 않음
  const f = solo({ speed: 14 }); for (let i = 0; i < 200; i++) { grantBoost(f.k, 1.4); f.step({ throttle: 1 }); assert.ok(speedOf(f.k) <= KART_TUNING.speedCap + 1e-9); }
});

test('wall head-on loses much more speed than a scrape and never passes the boundary', () => {
  const hit = (angleDeg) => {
    const a = (angleDeg * Math.PI) / 180, s = solo({ lateral: 5.5, heading: -a, speed: 14 }); // -heading → -x 쪽(바깥 lateral +)
    s.step({ throttle: 1 }, T(0.5));
    for (let i = 0; i < T(0.5); i++) { s.step({ throttle: 1 }); assert.ok(Math.abs(s.k.position.x) <= KART_TUNING.radius + 6.3 + 1e-3); }
    return { speed: speedOf(s.k), wall: s.events.filter((e) => e.type === 'wall') };
  };
  const head = hit(80), scrape = hit(12);
  assert.ok(head.wall.length >= 1 && head.wall[0].headOn);
  assert.ok(scrape.wall.length >= 1 && !scrape.wall[0].headOn);
  assert.ok(head.speed < scrape.speed * 0.6, `head-on ${head.speed.toFixed(2)} vs scrape ${scrape.speed.toFixed(2)}`);
});

test('steering sensitivity uses one gain curve for keyboard and hand', () => {
  assert.equal(steerCurve(0), 0); assert.equal(steerCurve(1, 'normal'), 1);
  assert.ok(steerCurve(1, 'low') < 1 && steerCurve(0.5, 'high') > steerCurve(0.5, 'normal'));
  assert.equal(steerCurve(-1, 'normal'), -1);
  assert.equal(steerCurve(0.6, 'normal'), -steerCurve(-0.6, 'normal'));
});

// ---------- 고정 step · 결정론 ----------
test('fixed step drops long frames, caps catch-up and exposes the interpolation alpha', () => {
  const st = new FixedStep(60), marks = []; let n = 0;
  st.advance(0.3, () => n++, (m) => marks.push(m));
  assert.equal(n, 0); assert.deepEqual(marks, ['pause', 'resume']);
  n = 0; st.advance(0.2, () => n++, (m) => marks.push(m));
  assert.equal(n, 8); assert.equal(marks.at(-1), 'drop'); assert.equal(st.acc, 0);
  n = 0; st.advance(1 / 120, () => n++); assert.equal(n, 0); assert.ok(Math.abs(st.alpha - 0.5) < 1e-9);
  st.pause(); assert.equal(st.advance(0.1, () => n++), 0); st.resume(); assert.equal(st.acc, 0);
});

test('same seed and same input trace give identical checksums twice', () => {
  const run = () => runRace({ seed: 42, kartCount: 1, controllers: [scriptedPlayer(rng(5))] });
  const a = run(), b = run();
  assert.equal(a.trace.checksums.initial, b.trace.checksums.initial);
  assert.deepEqual(a.trace.checksums.periodic, b.trace.checksums.periodic);
  assert.equal(a.trace.checksums.final, b.trace.checksums.final);
  assert.deepEqual(kartSummary(a.race, a.race.karts[0]), kartSummary(b.race, b.race.karts[0]));
  // trace 만으로 다시 돌려도 같음 (controller 없이 기록된 입력 재생)
  const c = runRace({ seed: 42, kartCount: 1, controllers: [], replay: a.trace });
  assert.equal(c.trace.checksums.final, a.trace.checksums.final);
  assert.notEqual(checksum(createRace({ seed: 43 })), checksum(createRace({ seed: 42 })));
});

// ---------- SIM_HZ 선택 근거 (120Hz 기준, 60 → 90 순서로 가장 낮은 합격값) ----------
const FIXTURES = {
  straight: { seconds: 6, control: (t) => (t < 4 ? { throttle: 1 } : {}) },
  driftThreshold: { seconds: 4, setup: { speed: 0, open: true }, control: (t) => (t < 2 ? { throttle: 1 } : t < 3.4 ? { throttle: 1, steer: 0.6, drift: true } : { throttle: 1 }) },
  sweptWall: { seconds: 2, setup: { lateral: 4, heading: -1.1, speed: 18 }, control: () => ({ throttle: 1 }) },
};
function pairFixture(hz, kind) {
  const race = createRace({ seed: 1, hz, track: straight, kartCount: 2, playerIds: [0] });
  const [a, b] = race.karts;
  const place = (k, x, z, h, v) => { k.position.x = x; k.position.z = z; k.prevPosition.x = x; k.prevPosition.z = z; k.heading = h; k.velocity.x = Math.sin(h) * v; k.velocity.z = Math.cos(h) * v; k.trackIndex = null; };
  if (kind === 'rear') { place(a, 0, -300, 0, 14); place(b, 0, -294, 0, 6); }
  else { place(a, 1.8, -300, -0.35, 12); place(b, -1.8, -300, 0.35, 12); }
  for (let i = 0; i < Math.round(1.5 * hz); i++) stepRace(race, [{ throttle: 1 }, { throttle: kind === 'rear' ? 0.3 : 1 }]);
  return { race, ids: race.events.filter((e) => e.type === 'kartHit').map((e) => e.id), a, b };
}
function lapFixture(hz) {
  const { race } = runRace({ seed: 9, hz, kartCount: 1, controllers: [scriptedPlayer(rng(9), hz)] });
  const k = race.karts[0];
  return { k, legal: k.race.finished && k.race.checkpointCount === 24, finishTime: k.race.finishTime, laps: k.race.lap, recoveries: k.recovery.count, lateral: k.lateral };
}
function compareHz(hz, ref = 120) {
  const fails = [];
  const tol = (name, a, b) => {
    const dp = Math.hypot(a.k.position.x - b.k.position.x, a.k.position.z - b.k.position.z);
    const dv = Math.hypot(a.k.velocity.x - b.k.velocity.x, a.k.velocity.z - b.k.velocity.z);
    const dh = Math.abs(deg(Math.atan2(Math.sin(a.k.heading - b.k.heading), Math.cos(a.k.heading - b.k.heading))));
    if (dp > 0.15) fails.push(`${name} pos ${dp.toFixed(3)}`); if (dv > 0.1) fails.push(`${name} vel ${dv.toFixed(3)}`); if (dh > 1) fails.push(`${name} heading ${dh.toFixed(2)}`);
  };
  for (const [name, fx] of Object.entries(FIXTURES)) {
    const a = runTimed({ hz, ...fx }), b = runTimed({ hz: ref, ...fx });
    tol(name, a, b);
    const tierA = a.events.find((e) => e.type === 'driftBoost')?.seconds ?? 0, tierB = b.events.find((e) => e.type === 'driftBoost')?.seconds ?? 0;
    if (tierA !== tierB) fails.push(`${name} drift tier ${tierA} vs ${tierB}`);
    if (a.events.filter((e) => e.type === 'wall').length !== b.events.filter((e) => e.type === 'wall').length) fails.push(`${name} wall count`);
    for (const m of ['driftStart', 'driftBoost', 'wall']) if ((a.marks[m] == null) !== (b.marks[m] == null) || (a.marks[m] != null && Math.abs(a.marks[m] - b.marks[m]) > 1 / hz + 1e-9)) fails.push(`${name} ${m} time ${a.marks[m]} vs ${b.marks[m]}`);
  }
  for (const kind of ['rear', 'side']) {
    const a = pairFixture(hz, kind), b = pairFixture(ref, kind);
    if (JSON.stringify(a.ids) !== JSON.stringify(b.ids)) fails.push(`${kind} hit ids ${a.ids} vs ${b.ids}`);
    if (!a.ids.length) fails.push(`${kind} fixture should collide`);
    tol(`${kind}A`, { k: a.a }, { k: b.a }); tol(`${kind}B`, { k: a.b }, { k: b.b });
  }
  const la = lapFixture(hz), lb = lapFixture(ref);
  if (la.legal !== lb.legal || !la.legal) fails.push('lap legality');
  if (la.recoveries !== lb.recoveries || la.laps !== lb.laps) fails.push('lap/recovery count');
  if (Math.abs(la.finishTime - lb.finishTime) > 1 / hz + 1e-9) fails.push(`finish time ${la.finishTime} vs ${lb.finishTime}`);
  if (Math.abs(la.lateral - lb.lateral) > 0.15) fails.push(`finish lateral ${la.lateral} vs ${lb.lateral}`);
  return fails;
}
test('SIM_HZ oracle: the lowest rate matching the 120Hz reference is the configured SIM_HZ', () => {
  const report = {};
  let chosen = 120;
  for (const hz of [60, 90]) { report[hz] = compareHz(hz); if (!report[hz].length) { chosen = hz; break; } }
  assert.equal(chosen, SIM_HZ, `oracle picked ${chosen}: ${JSON.stringify(report)}`);
});
