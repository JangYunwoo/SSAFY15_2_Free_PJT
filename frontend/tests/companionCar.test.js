import test from 'node:test';
import assert from 'node:assert/strict';
import { carFollowStep, CAR_FOLLOW_GAP } from '../src/game/companionCar.js';

const drive = (user, trail, me, steps, dt, move) => {
  let maxJump = 0;
  for (let i = 0; i < steps; i++) { move(user, i); const before = me; me = carFollowStep(me, user, trail, dt); if (before) maxJump = Math.max(maxJump, Math.hypot(me.x - before.x, me.z - before.z)); }
  return { me, maxJump };
};

test('follows behind on the road the user drove, keeping the gap', () => {
  const user = { x: 0, z: 0, h: 0, speed: 15 }, trail = [];
  const { me } = drive(user, trail, null, 300, 0.05, (u) => { u.z += 15 * 0.05; });
  const d = Math.hypot(user.x - me.x, user.z - me.z);
  assert.ok(d > CAR_FOLLOW_GAP * 0.7 && d < CAR_FOLLOW_GAP * 2, `gap ${d}`);
  assert.ok(Math.abs(me.x) < 0.5, 'stays on the driven line');
});

test('a sharp turn is taken along the driven path, not cutting across', () => {
  const user = { x: 0, z: 0, h: 0, speed: 12 }, trail = [];
  // north 60m, then east 60m (an L-shaped road)
  let { me } = drive(user, trail, null, 100, 0.05, (u) => { u.z += 0.6; });
  ({ me } = drive(user, trail, me, 100, 0.05, (u, i) => { u.h = Math.PI / 2; u.x += 0.6; }));
  // the follower must have gone through the corner area, never deep inside the L
  assert.ok(!(me.x > 5 && me.z < 50), `not cutting the corner: ${me.x.toFixed(1)},${me.z.toFixed(1)}`);
});

test('stopping and reversing toward it: it waits / backs off instead of overlapping, without big jumps', () => {
  const user = { x: 0, z: 0, h: 0, speed: 10 }, trail = [];
  let { me } = drive(user, trail, null, 200, 0.05, (u) => { u.z += 0.5; });
  const r = drive(user, trail, me, 120, 0.05, (u) => { u.speed = -3; u.z -= 0.15; });
  me = r.me;
  assert.ok(Math.hypot(user.x - me.x, user.z - me.z) > CAR_FOLLOW_GAP * 0.4, 'no overlap');
  assert.ok(r.maxJump < 2.5, `smooth: ${r.maxJump}`);
});

test('AI 동행 주민은 따로 제작 차를 타고 따라오지 않는다 (내 차에 3초 뒤 탐 · 서버)', async () => {
  const { readFileSync } = await import('node:fs');
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /const want = !!\(me && c\?\.car && c\.kind !== 'agent' && !companionRiding\(\)\);/);
});
