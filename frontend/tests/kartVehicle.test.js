import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { normalizeAppearance, buildRaceBody, APPLIED_FIELDS, PRESERVED_FIELDS, KART_LOOK } from '../src/game/minigames/kartVehicle.js';
import { KART_PHYSICS, KART_TUNING } from '../src/game/minigames/kartConfig.js';
import { createRace } from '../src/game/minigames/kartRace.js';
import { startRecord, requestBody, KartRecorder, REQUEST_FIELDS } from '../src/game/minigames/kartRecord.js';
import { KartEffects, EFFECT_CAPS, CameraRig } from '../src/game/minigames/kartPresentation.js';

const glbLike = () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(4, 1.5, 2), new THREE.MeshBasicMaterial())); return g; };
const neverTimer = { setTimer: () => 0, clearTimer: () => {} };

test('appearance snapshot keeps the contract shape and separates applied from preserved fields', () => {
  const s = normalizeAppearance({ vehicleId: 42, bodyColor: '#AABBCC', secondaryColor: 'red', parts: [{ id: 'spoiler' }], decals: [1], modelUrl: 'https://x/y.glb', extra: 1 });
  assert.deepEqual(Object.keys(s), ['vehicleId', 'bodyColor', 'secondaryColor', 'finish', 'wheelId', 'parts', 'decals', 'modelUrl']);
  assert.equal(s.vehicleId, '42'); assert.equal(s.bodyColor, '#aabbcc'); assert.equal(s.secondaryColor, null);
  assert.deepEqual(s.parts, [{ id: 'spoiler' }]);
  assert.deepEqual(normalizeAppearance(null), { vehicleId: null, bodyColor: null, secondaryColor: null, finish: null, wheelId: null, parts: [], decals: [], modelUrl: null });
  assert.ok(!APPLIED_FIELDS.some((f) => PRESERVED_FIELDS.includes(f)));
  assert.deepEqual([...APPLIED_FIELDS, ...PRESERVED_FIELDS].sort(), Object.keys(s).sort(), '14단계: 모든 필드를 어느 경로에선가 적용');
});

test('no data or no model starts with the procedural kart immediately', async () => {
  const a = await buildRaceBody(null), b = await buildRaceBody({ vehicleId: 'v1', bodyColor: '#123456' });
  assert.equal(a.source, 'fallback'); assert.equal(a.reason, 'no-data');
  assert.equal(b.source, 'fallback'); assert.equal(b.reason, 'no-model'); assert.deepEqual(b.applied, ['bodyColor']);
  assert.ok(b.body.isGroup && b.body.children.length > 0);
});

test('GLB load failure falls back to the default kart', async () => {
  const r = await buildRaceBody({ vehicleId: 'v', modelUrl: 'u' }, { load: () => Promise.reject(new Error('404')), ...neverTimer });
  assert.equal(r.source, 'fallback'); assert.equal(r.reason, '404');
});

test('a model slower than the 3 second budget is abandoned and never swapped in later', async () => {
  let resolveLate, fire;
  const late = new Promise((res) => { resolveLate = res; });
  const p = buildRaceBody({ vehicleId: 'v', modelUrl: 'u' }, { load: () => late, timeoutMs: 3000, setTimer: (fn, ms) => { assert.equal(ms, 3000); fire = fn; return 1; }, clearTimer: () => {} });
  fire();
  const r = await p;
  assert.equal(r.source, 'fallback'); assert.equal(r.reason, 'timeout');
  resolveLate(glbLike());
  await late;
  assert.equal(r.source, 'fallback', 'result object is not mutated by the late model');
});

test('a loaded model is wrapped for the race and fitted into the kart box; physics and collider stay identical', async () => {
  const cached = glbLike();
  const r = await buildRaceBody({ vehicleId: 'v', modelUrl: 'u', bodyColor: '#ff0000' }, { load: async () => cached.clone(true), ...neverTimer });
  assert.equal(r.source, 'model');
  assert.equal(cached.parent, null, 'cached original is not reparented');
  const size = new THREE.Box3().setFromObject(r.body).getSize(new THREE.Vector3());
  assert.ok(size.x <= KART_LOOK.width + 0.4 && size.z <= KART_LOOK.length + 0.05, `fits ${size.x}×${size.z}`);
  // 외형과 무관: 레이스의 모든 카트가 같은 config 와 같은 collider 반지름
  const race = createRace({ seed: 1 });
  for (const k of race.karts) assert.equal(k.cfg, KART_PHYSICS);
  assert.equal(KART_TUNING.radius, 0.75);
});

// ---------- 결과 저장 ----------
const summary = { dnf: false, finishRank: 2, finishTime: 118.42, bestLapTime: 37.81, completedLaps: 3, checkpointCount: 24, driftCount: 9, boostCount: 12, offroadTime: 1.37, recoveries: 0, penalty: 0, place: 2 };
function fakeServer() {
  // 서버 멱등성 흉내: 같은 key+body → 저장된 응답 + replay · 다른 body → 409
  const rows = new Map(); let coins = 822, ledger = 0; const calls = [];
  return {
    calls, get ledger() { return ledger; }, rows,
    failNext: 0,
    async submit(body, key) {
      calls.push({ body, key });
      if (this.failNext > 0) { this.failNext--; throw Object.assign(new Error('잠시 뒤에'), { status: 503, code: 'RACE_SAVE_UNAVAILABLE' }); }
      const hash = JSON.stringify(body), hit = rows.get(key) || [...rows.values()].find((r) => r.body.raceId === body.raceId);
      if (hit) { if (hit.hash !== hash) throw Object.assign(new Error('conflict'), { status: 409, code: 'IDEMPOTENCY_CONFLICT' }); return { ...hit.res, replay: true }; }
      const awarded = body.dnf ? 0 : [120, 80, 50, 30][body.finishRank - 1] + Math.ceil(Math.max(0, 150 - body.finishTime));
      if (awarded) { coins += awarded; ledger++; }
      const res = { raceId: body.raceId, replay: false, result: { dnf: body.dnf }, reward: { awardedCoins: awarded, totalCoins: coins }, records: {}, createdAt: 'now' };
      rows.set(key, { body, hash, res });
      return res;
    },
  };
}

test('request body carries exactly the 15 contract fields (13 + trackId·mode) and no client createdAt/reward', () => {
  const rec = startRecord({ vehicleId: 'v1', difficulty: 'NORMAL' });
  const body = requestBody(rec, summary, 'MIXED');
  assert.deepEqual(Object.keys(body), REQUEST_FIELDS);
  assert.equal(REQUEST_FIELDS.length, 15);
  assert.equal(body.trackId, 'rookie'); assert.equal(body.mode, 'GRAND_PRIX'); // 예전 경기와 같은 기본값
  for (const f of ['createdAt', 'rewardEligible', 'coins']) assert.ok(!(f in body));
  const dnf = requestBody(rec, { ...summary, dnf: true, finishRank: 2, finishTime: 99, completedLaps: 0, bestLapTime: 30, checkpointCount: 5 }, 'KEYBOARD');
  assert.equal(dnf.finishRank, null); assert.equal(dnf.finishTime, null); assert.equal(dnf.bestLapTime, null);
  assert.match(rec.raceId, /^[0-9a-f-]{36}$/); assert.notEqual(rec.raceId, rec.key);
});

test('member save: finalize once, one server call, server reward is authoritative', async () => {
  const server = fakeServer(), changes = [];
  const recorder = new KartRecorder({ api: server, member: true, onChange: (r) => changes.push(r.state) });
  const rec = startRecord({ vehicleId: null, difficulty: 'EXPERT' });
  recorder.finalize(rec, summary, 'KEYBOARD');
  recorder.finalize(rec, { ...summary, finishRank: 1 }, 'HAND'); // 두 번째 finalize 는 무시
  await rec.pending;
  assert.equal(server.calls.length, 1); assert.equal(rec.state, 'saved');
  assert.equal(rec.body.finishRank, 2); assert.equal(rec.inputMode, 'KEYBOARD');
  assert.equal(rec.response.reward.awardedCoins, 80 + 32);
  assert.deepEqual(changes, ['saving', 'saved']);
});

test('a retryable failure shows a retry state and the retry reuses raceId, key and body (reward once)', async () => {
  const server = fakeServer(); server.failNext = 1;
  const recorder = new KartRecorder({ api: server, member: true });
  const rec = startRecord({ vehicleId: 'v', difficulty: 'NORMAL' });
  recorder.finalize(rec, summary, 'KEYBOARD');
  await rec.pending;
  assert.equal(rec.state, 'failed'); assert.equal(rec.error.code, 'RACE_SAVE_UNAVAILABLE');
  await recorder.retry(rec);
  assert.equal(rec.state, 'saved');
  await recorder.send(rec); // 응답을 못 받은 척 한 번 더 보내도
  assert.equal(rec.response.replay, true);
  assert.equal(server.calls.length, 3);
  assert.ok(server.calls.every((c) => c.key === rec.key && c.body === rec.body && c.body.raceId === rec.raceId));
  assert.equal(server.ledger, 1, 'one reward ledger row');
  assert.equal(server.rows.size, 1, 'one race record');
});

test('a 409/400 is final, guests never call the server and update the session once', async () => {
  const server = fakeServer();
  const conflict = { submit: async () => { throw Object.assign(new Error('race identity already has a different payload'), { status: 409, code: 'IDEMPOTENCY_CONFLICT' }); } };
  const r1 = startRecord({ difficulty: 'NORMAL' }), rc = new KartRecorder({ api: conflict, member: true });
  rc.finalize(r1, summary, 'KEYBOARD'); await r1.pending;
  assert.equal(r1.state, 'rejected');
  await rc.retry(r1); assert.equal(r1.state, 'rejected');
  let applied = 0;
  const guest = new KartRecorder({ api: server, member: false, guest: { apply: ({ reward }) => { applied += reward; return { best: {}, newBestFinish: true, newBestLap: true }; } } });
  const r2 = startRecord({ difficulty: 'BEGINNER' });
  guest.finalize(r2, summary, 'KEYBOARD'); guest.finalize(r2, summary, 'KEYBOARD');
  assert.equal(r2.state, 'guest'); assert.equal(applied, 112); assert.equal(server.calls.length, 0);
});

// ---------- 표현 계층 ----------
test('effect pools have hard caps and return everything on reset/dispose', () => {
  const scene = new THREE.Scene(), fx = new KartEffects(scene, 4);
  for (let i = 0; i < 500; i++) { fx.puff(0, 0); fx.mark(0, 0, 0); fx.burst(0, 0, 10, 'spark'); fx.burst(0, 0, 10, 'confetti'); }
  assert.equal(fx.smoke.length, EFFECT_CAPS.smoke); assert.equal(fx.skid.length, EFFECT_CAPS.skid);
  assert.ok(fx.active <= EFFECT_CAPS.smoke + EFFECT_CAPS.skid + EFFECT_CAPS.spark + EFFECT_CAPS.confetti);
  const children = scene.children.length;
  fx.reset(); assert.equal(fx.active, 0); assert.equal(scene.children.length, children, 'reset reuses, never adds');
  fx.dispose(); assert.equal(scene.children.length, 0);
});

test('camera follows with springs, widens FOV with speed, offsets for drift and never dips below the ground', () => {
  const cam = new THREE.PerspectiveCamera(55), rig = new CameraRig(cam, 55);
  const view = { x: 0, z: 0, heading: 0, speed: 0, slip: 0 };
  rig.snap(view);
  for (let i = 0; i < 120; i++) rig.update(1 / 60, { ...view, speed: 20 });
  assert.ok(rig.fov > 55 + 4, `fov ${rig.fov}`);
  const before = cam.position.x;
  for (let i = 0; i < 120; i++) rig.update(1 / 60, { ...view, speed: 12, slip: 0.6 });
  assert.notEqual(cam.position.x, before, 'drift shifts the camera sideways');
  rig.pos.set(0, -3, 0.1); rig.apply(view, 0);
  assert.ok(cam.position.y >= 1.2 && Math.hypot(cam.position.x, cam.position.z) >= 3.2 - 1e-9);
  rig.kick(10); const shaken = rig.shakeAmp; rig.update(0.5, view, { shake: false });
  assert.ok(shaken > 0 && rig.shakeAmp < shaken, 'shake decays');
});

test('member: race start leaves a server ticket first, submit waits for it (guest · practice never call start)', async () => {
  const order = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  const api = { start: async (b) => { order.push(['start', b.raceId, b.trackId, b.mode]); await gate; return { raceId: b.raceId }; },
    submit: async (body) => { order.push(['submit', body.raceId]); return { reward: { awardedCoins: 0 } }; } };
  const recorder = new KartRecorder({ api, member: true });
  const rec = startRecord({ difficulty: 'NORMAL', trackId: 'rookie', mode: 'GRAND_PRIX' });
  recorder.start(rec);
  recorder.finalize(rec, summary, 'KEYBOARD');
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(order.map((o) => o[0]), ['start'], 'submit waits until the start ticket is stored');
  release(); await rec.pending;
  assert.deepEqual(order, [['start', rec.raceId, 'rookie', 'GRAND_PRIX'], ['submit', rec.raceId]]);

  const calls = [];
  const spy = { start: async () => { calls.push('start'); }, submit: async () => ({}) };
  new KartRecorder({ api: spy, member: false }).start(startRecord({ difficulty: 'NORMAL' }));
  new KartRecorder({ api: spy, member: true }).start(startRecord({ difficulty: 'NORMAL', mode: 'PRACTICE' }));
  assert.deepEqual(calls, []);
});

test('a failed start is retried once before submitting', async () => {
  const order = [];
  let fail = true;
  const api = { start: async () => { order.push('start'); if (fail) { fail = false; throw new Error('net'); } return {}; }, submit: async () => { order.push('submit'); return {}; } };
  const recorder = new KartRecorder({ api, member: true });
  const rec = startRecord({ difficulty: 'NORMAL' });
  recorder.start(rec);
  recorder.finalize(rec, summary, 'KEYBOARD');
  await rec.pending;
  assert.deepEqual(order, ['start', 'start', 'submit']);
});
