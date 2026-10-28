// 5단계: 차종 × 등급 20개 모델을 실제 Car.update 로 달려 역할·공정성을 고정한다 (성능 스펙 §3·§4·§6)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Car, DEFAULT_TEMPLATE } from '../src/game/car.js';
import { CAR_TURBO_MULTIPLIER, MAX_MOVEMENT_STEP, carSpeedLimit, surfaceMultiplier } from '../src/game/movementSpeed.js';
import { statsFor, DRAWABLE_GRADE_ORDER, CLASS_ORDER, STARTER } from '../src/game/vehicleModels.js';
import { K, MODELS, BY, code, keysOf, world, straightTime, mixedTime, alleyTime, to95, stopDistance, minRadius, winner } from './driveCourses.js';

test('surface multipliers: road 1, plaza per class, offroad per class (old road flag still works)', () => {
  const p = BY['sports-common'].physics;
  assert.equal(surfaceMultiplier(p, 'road'), 1);
  assert.equal(surfaceMultiplier(p, 'plaza'), 0.8);
  assert.equal(surfaceMultiplier(p, 'offroad'), 0.35);
  assert.equal(surfaceMultiplier({ offroad: 0.5 }, 'plaza'), 1); // plaza 없는 옛 템플릿
  assert.equal(carSpeedLimit(p, { road: false }), carSpeedLimit(p, { surface: 'offroad' }));
  assert.equal(carSpeedLimit(p, { turbo: true, surface: 'plaza' }), p.boostSpeed * CAR_TURBO_MULTIPLIER * 0.8);
});

test('every model: top speed, 0→95%, stopping distance and turning radius follow the shop formulas', () => {
  for (const m of MODELS) {
    const p = m.physics, mc = m.modelCode;
    assert.ok(Math.abs(to95(mc) - Math.log(20) / p.accel) < 0.06, `${mc} 0→95%`);
    const d = stopDistance(mc), formula = (K * p.maxSpeed ** 2) / (2 * p.brake);
    assert.ok(d <= formula && d > formula * 0.9, `${mc} stop ${d} vs ${formula}`);
    assert.ok(Math.abs(minRadius(mc) - (3 * K) / p.steer) < 0.03, `${mc} radius`);
    // 상점 막대는 같은 physics 에서 계산
    assert.deepEqual(m.stats, statsFor(p), mc);
  }
});

test('30 / 60 / 120 fps give the same course times within 3% and the same rankings', () => {
  for (const grade of ['COMMON']) {
    const rank = (fps) => CLASS_ORDER.map((c) => [c, mixedTime(code(c, grade), { fps })]).sort((a, b) => a[1] - b[1]).map(([c]) => c);
    for (const c of CLASS_ORDER) {
      const mc = code(c, grade), base = mixedTime(mc), alley = alleyTime(mc);
      for (const fps of [30, 120]) {
        assert.ok(Math.abs(mixedTime(mc, { fps }) - base) / base < 0.03, `${mc} mixed @${fps}`);
        assert.ok(Math.abs(alleyTime(mc, { fps }) - alley) / alley < 0.03, `${mc} alley @${fps}`);
      }
    }
    assert.deepEqual(rank(30), rank(60), grade);
    assert.deepEqual(rank(120), rank(60), grade);
  }
});

test('each class wins its own course at every grade; OPEN is never last on the mixed course', () => {
  for (const grade of DRAWABLE_GRADE_ORDER) {
    assert.equal(winner(grade, (mc) => straightTime(mc)), 'SPORTS', `${grade} straight`);
    assert.equal(winner(grade, (mc) => alleyTime(mc)), 'KEI', `${grade} alley`);
    assert.equal(winner(grade, (mc) => straightTime(mc, { surface: () => 'offroad' })), 'SUV', `${grade} offroad`);
    assert.equal(winner(grade, (mc) => mixedTime(mc)), 'SEDAN', `${grade} mixed`);
    const mixed = CLASS_ORDER.map((c) => mixedTime(code(c, grade)));
    assert.ok(mixed[0] < Math.max(...mixed), `${grade} OPEN is the slowest on the mixed course`);
  }
  // SPORTS 는 광장에서 SEDAN 보다 느림 (광장 배율이 실제 주행에 적용됨)
  assert.ok(straightTime('sports-common', { surface: () => 'plaza' }) > straightTime('sedan-common', { surface: () => 'plaza' }));
});

test('grades help but never decide: PREMIUM is at most 15% faster than the free car on the mixed course', () => {
  const base = mixedTime(STARTER);
  for (const m of MODELS) assert.ok(base / mixedTime(m.modelCode) <= 1.15, m.modelCode);
  for (const c of CLASS_ORDER) {
    const t = DRAWABLE_GRADE_ORDER.map((g) => mixedTime(code(c, g)));
    for (let i = 1; i < t.length; i++) assert.ok(t[i] <= t[i - 1] + 1e-9, `${c} grade ${DRAWABLE_GRADE_ORDER[i]} is not slower`);
  }
});

test('fastest model at turbo with the slowest frame (dt 0.05) cannot tunnel through the thinnest pillar', () => {
  for (const m of MODELS) {
    const car = new Car(world({ walls: [{ x: 0, z: 20, r: 0.12 }] }), { template: { ...DEFAULT_TEMPLATE, physics: m.physics } }); car.sync = () => {};
    car.v = m.physics.boostSpeed * CAR_TURBO_MULTIPLIER;
    const frame = car.v * K * 0.05;
    assert.ok(frame / Math.ceil(frame / MAX_MOVEMENT_STEP) <= MAX_MOVEMENT_STEP);
    for (let i = 0; i < 100; i++) car.update(0.05, i * 0.05, keysOf('KeyW', 'ShiftLeft'));
    assert.ok(car.pos.z < 20, `${m.modelCode} passed through the pillar`);
  }
});

test('all models share the collision size, so the free car reaches every road the others do', () => {
  for (const m of MODELS) assert.equal(m.physics.size, undefined, m.modelCode);
  // 기본 차가 1.0u 폭 직선 골목(양옆 기둥 줄)을 지나감
  const walls = [];
  for (let z = -2; z < 12; z += 0.2) walls.push({ x: -0.5 - 0.12, z, r: 0.12 }, { x: 0.5 + 0.12, z, r: 0.12 });
  const car = new Car(world({ walls }), { template: { ...DEFAULT_TEMPLATE, physics: BY[STARTER].physics } }); car.sync = () => {};
  for (let i = 0; i < 240; i++) car.update(1 / 60, i / 60, keysOf('KeyW'));
  assert.ok(car.pos.z > 10);
});
