import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ArcadeItems, ARCADE, boxLayout } from '../src/racing/race/ArcadeItems.ts';

// 레이싱 리그 7단계: 실버 아케이드 아이템 규칙 (순수)
const ring = Array.from({ length: 200 }, (_, i) => ({ x: Math.cos((i / 200) * Math.PI * 2) * 100, y: 0, z: Math.sin((i / 200) * Math.PI * 2) * 100 }));

test('boxes: one every 10m, picked up only once until it respawns', () => {
  const boxes = boxLayout(ring, 6);
  assert.ok(boxes.length >= 61 && boxes.length <= 63, boxes.length);
  for (let i = 1; i < boxes.length; i++) assert.ok(Math.hypot(boxes[i].x - boxes[i - 1].x, boxes[i].z - boxes[i - 1].z) < 13);
  const items = new ArcadeItems(boxes, 2, 7);
  const b = boxes[4];
  const cars = [{ x: b.x, z: b.z, ai: false, place: 2 }, { x: 0, z: 0, ai: true, place: 1 }];
  const ev = items.update(0.016, cars);
  assert.equal(ev.filter((e) => e.t === 'pickup').length, 1);
  assert.ok(items.cars[0].item);
  assert.equal(items.update(0.016, cars).length, 0, 'box is gone and the slot is full');
  items.update(ARCADE.respawn, [{ x: 0, z: 0, ai: false, place: 2 }, cars[1]]);
  assert.equal(b.cooldown, 0);
});

test('same seed → same items', () => {
  const run = () => {
    const boxes = boxLayout(ring, 6), items = new ArcadeItems(boxes, 1, 42), got = [];
    for (const b of boxes) { items.cars[0].item = null; items.update(0.016, [{ x: b.x, z: b.z, ai: false, place: 1 }]); got.push(items.cars[0].item); }
    return got;
  };
  assert.deepEqual(run(), run());
});

test('missile chases the car ahead: spins it, or a shield blocks it once', () => {
  const items = new ArcadeItems([], 2, 1);
  const cars = [{ x: 0, z: 0, ai: false, place: 2 }, { x: 30, z: 0, ai: false, place: 1 }];
  items.cars[0].item = 'missile';
  assert.equal(items.use(0, cars).item, 'missile');
  let hit = null;
  for (let i = 0; i < 120 && !hit; i++) hit = items.update(1 / 60, cars).find((e) => e.t === 'hit');
  assert.equal(hit.car, 1);
  assert.ok(items.cars[1].spin > 0);
  items.cars[1].spin = 0; items.cars[1].shield = ARCADE.shieldTime; items.cars[0].item = 'missile'; items.use(0, cars);
  let blocked = null;
  for (let i = 0; i < 120 && !blocked; i++) blocked = items.update(1 / 60, cars).find((e) => e.t === 'blocked');
  assert.ok(blocked); assert.equal(items.cars[1].spin, 0); assert.equal(items.cars[1].shield, 0);
});

test('AI uses its item after a short wait, but the leader keeps a missile', () => {
  const items = new ArcadeItems([], 2, 1);
  items.cars[0].item = 'booster'; items.cars[0].aiWait = 0.5;
  items.cars[1].item = 'missile'; items.cars[1].aiWait = 0;
  const cars = [{ x: 0, z: 0, ai: true, place: 2 }, { x: 5, z: 0, ai: true, place: 1 }];
  for (let i = 0; i < 60; i++) items.update(1 / 60, cars);
  assert.equal(items.cars[0].item, null); assert.ok(items.cars[0].boost > 0);
  assert.equal(items.cars[1].item, 'missile');
});

test('spike punctures tyres; empty Shift repair clears persistent slip state', () => {
  const items = new ArcadeItems([], 2, 4);
  const cars = [{ x: 0, z: 0, ai: false, place: 2 }, { x: 20, z: 0, ai: false, place: 1 }];
  items.cars[0].item = 'spike';
  assert.equal(items.use(0, cars).item, 'spike');
  cars[1].x = 0;
  const puncture = items.update(0.016, cars).find((e) => e.t === 'puncture');
  assert.equal(puncture.car, 1);
  assert.equal(items.cars[1].punctured, true);
  assert.deepEqual(items.useOrRepair(1, cars), { t: 'repair', car: 1 });
  assert.equal(items.cars[1].punctured, false);
});

test('mortar drops exactly ten shells ahead and a blast spins its victim', () => {
  const items = new ArcadeItems([], 2, 8);
  const cars = [{ x: 0, z: 0, ai: false, place: 2 }, { x: 30, z: 0, ai: false, place: 1 }];
  items.cars[0].item = 'mortar';
  assert.equal(items.use(0, cars).item, 'mortar');
  assert.equal(items.mortars.length, ARCADE.mortarCount);
  const first = items.mortars[0];
  cars[1].x = first.x; cars[1].z = first.z;
  let hit = null;
  for (let i = 0; i < 120 && !hit; i++) hit = items.update(1 / 60, cars).find((e) => e.t === 'hit' && e.weapon === 'mortar');
  assert.equal(hit.car, 1);
  assert.ok(items.cars[1].spin > 0);
});
