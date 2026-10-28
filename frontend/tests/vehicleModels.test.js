import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { Car, DEFAULT_TEMPLATE, wallSlideKeep } from '../src/game/car.js';
import { EX, T } from '../src/game/seoulMap.js';
import { BODY_CLASSES, fallbackModels, GRADES, nextGoal, physicsFor, statDiff, statsFor, STARTER } from '../src/game/vehicleModels.js';
import { TRAVEL_SCALE, WALK_SPEED } from '../src/game/movementSpeed.js';

const MIGRATIONS = new URL('../../backend/src/main/resources/db/migration/', import.meta.url);
const seedSql = () => readFileSync(new URL(readdirSync(MIGRATIONS).find((f) => /__vehicle_models\.sql$/.test(f)), MIGRATIONS), 'utf8');

test('OPEN common keeps the current default car physics (same driving feel)', () => {
  for (const [k, v] of Object.entries(DEFAULT_TEMPLATE.physics)) assert.equal(BODY_CLASSES.OPEN.physics[k], v, k);
  assert.equal(BODY_CLASSES.OPEN.physics.durability, 100);
});

test('fallback models match the spec §3.3 physics and §5.3 stats', () => {
  const by = Object.fromEntries(fallbackModels().map((m) => [m.modelCode, m]));
  assert.equal(Object.keys(by).length, 10);
  const p = (code) => by[code].physics;
  assert.deepEqual([p('sports-premium').maxSpeed, p('sports-premium').boostSpeed, p('sports-premium').accel, p('sports-premium').brake], [13, 18.72, 1.53, 22]);
  assert.deepEqual([p('suv-premium').maxSpeed, p('suv-premium').boostSpeed, p('suv-premium').brake], [10.712, 15.6, 18.36]);
  assert.deepEqual(statsFor(BODY_CLASSES.KEI.physics), { speed: 95, accel: 125, brake: 110, steer: 126, offroad: 103, durability: 85 });
  assert.equal(by[STARTER].price, 0);
  assert.equal(by['open-premium'].price, 4800);
  for (const m of Object.values(by)) assert.ok(m.physics.boostSpeed <= 25, m.modelCode);
});

test('the frontend fallback table and the server seed (V41) agree model by model', () => {
  const sql = seedSql();
  const rows = [...sql.matchAll(/\('([a-z]+-[a-z]+)',\s*'([A-Z]+)',\s*'([A-Z]+)',\s*'[^']+',\s*'(\{[^']*\})'/g)]
    .filter(([, , , grade]) => grade === 'COMMON' || grade === 'PREMIUM');
  assert.equal(rows.length, 10);
  const by = Object.fromEntries(fallbackModels().map((m) => [m.modelCode, m]));
  for (const [, code, cls, grade, tuning] of rows) {
    const m = by[code];
    assert.ok(m, code);
    assert.equal(m.bodyClass, cls); assert.equal(m.grade.code, grade);
    assert.deepEqual(m.physics, physicsFor(BODY_CLASSES[cls].physics, JSON.parse(tuning)), code);
  }
  // 차종 기본 physics 도 같은 값
  for (const [, code, json] of sql.matchAll(/\('([A-Z]+)',\s*'[^']+',\s*'[^']+',\s*'(\{[^']+\})'/g)) assert.deepEqual(JSON.parse(json), BODY_CLASSES[code].physics, code);
});

test('next goal: same class next grade (skipping owned), then another class common, then none', () => {
  const ms = fallbackModels();
  const own = (...codes) => ms.map((m) => ({ ...m, owned: m.starter || codes.includes(m.modelCode) }));
  let g = nextGoal(own(), STARTER, 1000);
  assert.equal(g.model.modelCode, 'open-premium');
  assert.equal(g.remaining, 3800);
  assert.equal(g.days, 6);
  g = nextGoal(own('open-premium'), 'open-premium', 5000);
  assert.equal(g.model.modelCode, 'kei-common');
  assert.equal(g.remaining, 0);
  assert.equal(nextGoal(ms.map((m) => ({ ...m, owned: true })), STARTER, 0), null);
});

test('three tiers keep cars faster than walking and reserve the fastest tune for the F1 reward', () => {
  const by = Object.fromEntries(fallbackModels().map((m) => [m.modelCode, m]));
  const basic = by[STARTER].physics.maxSpeed * TRAVEL_SCALE;
  const premium = by['sports-premium'].physics.maxSpeed * TRAVEL_SCALE;
  const f1 = physicsFor(BODY_CLASSES.SPORTS.physics, { speed: GRADES.ELITE.budget[0], accel: GRADES.ELITE.budget[1] }).maxSpeed * TRAVEL_SCALE;
  assert.ok(basic > WALK_SPEED);
  assert.ok(premium > basic);
  assert.ok(f1 > premium);
});

test('stat diff shows gains and losses against the current model', () => {
  const by = Object.fromEntries(fallbackModels().map((m) => [m.modelCode, m]));
  const d = statDiff(by['suv-common'], by[STARTER]);
  assert.equal(d.offroad, 50);
  assert.equal(d.speed, -6);
  assert.equal(d.durability, 30);
});

// ---------- 내구도: 벽에 대고 미끄러질 때 남는 속도 ----------
test('durability 100 keeps the existing wall slide (0.9); tougher classes lose less speed', () => {
  assert.equal(wallSlideKeep(100), 0.9);
  assert.equal(wallSlideKeep(undefined), 0.9);
  assert.ok(wallSlideKeep(130) > 0.9 && wallSlideKeep(85) < 0.9);
  // 오른쪽(x > 0.6)이 벽인 곳을 비스듬히 달리면 z 로만 미끄러진다
  const scrape = (physics) => {
    const world = { scene: new THREE.Scene(), interactables: [], map: { expressAt: () => EX.NONE, tileAt: () => T.ROAD, roadSpeedAt: () => true, t: () => [0, 0], inb: () => false },
      canDrive: (x) => x < 0.6, clearOfColliders: () => true, groundY: () => 0 };
    const car = new Car(world); car.sync = () => {};
    car.setTemplate({ ...DEFAULT_TEMPLATE, physics: { ...DEFAULT_TEMPLATE.physics, ...physics } });
    car.place(0, 0, 0.3); car.enter(); car.v = 8;
    for (let i = 0; i < 30; i++) car.update(1 / 60, i / 60, new Set(['KeyW']));
    return car.pos.z;
  };
  assert.ok(scrape({ durability: 130 }) > scrape({ durability: 100 }));
  assert.ok(scrape({ durability: 100 }) > scrape({ durability: 85 }));
});
