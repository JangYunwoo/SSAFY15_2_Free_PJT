// 주행 검증 코스 (5단계): 20개 모델을 실제 Car.update 로 달린다. 가짜 world = 평지, 노면 함수만 바꿈
//  직선 · 골목(급커브) · 비포장 · 광장 · 혼합. vehicleDriving.test.js 와 수치 표 뽑기가 같이 씀
import * as THREE from 'three';
import { Car, DEFAULT_TEMPLATE } from '../src/game/car.js';
import { ACTOR, EX, T } from '../src/game/seoulMap.js';
import { TRAVEL_SCALE } from '../src/game/movementSpeed.js';
import { fallbackModels, CLASS_ORDER } from '../src/game/vehicleModels.js';

export const K = ACTOR * TRAVEL_SCALE; // 템플릿 속도 1 → 월드 u/s
export const MODELS = fallbackModels();
export const BY = Object.fromEntries(MODELS.map((m) => [m.modelCode, m]));
export const code = (cls, grade) => `${cls.toLowerCase()}-${grade.toLowerCase()}`;
export const keysOf = (...k) => new Set(k);

export function world({ surface = () => 'road', walls = [] } = {}) {
  const clear = (x, z, r) => walls.every((c) => Math.hypot(x - c.x, z - c.z) >= c.r + r);
  return {
    scene: new THREE.Scene(), interactables: [],
    map: { t: () => [0, 0], inb: () => false, expressAt: () => EX.NONE, tileAt: () => T.ROAD,
      surfaceAt: (x, z) => surface(x, z), roadSpeedAt: (x, z) => surface(x, z) !== 'offroad' },
    canDrive: (x, z, r) => clear(x, z, r), clearOfColliders: (x, z, r) => clear(x, z, r), groundY: () => 0, canWalk: () => true,
  };
}
export function carOf(modelCode, opts) {
  const car = new Car(world(opts), { template: { ...DEFAULT_TEMPLATE, physics: BY[modelCode].physics } });
  car.sync = () => {};
  return car;
}

// 정지 출발 → 직선 dist(u). surface(z) 로 구간 노면
export function straightTime(mc, { dist = 100, fps = 60, turbo = true, surface = () => 'road' } = {}) {
  const car = carOf(mc, { surface: (x, z) => surface(z) }), dt = 1 / fps, keys = turbo ? keysOf('KeyW', 'ShiftLeft') : keysOf('KeyW');
  let t = 0;
  while (car.pos.z < dist && t < 200) { car.update(dt, t, keys); t += dt; }
  return t;
}
// 혼합 코스 300u: 차도 90 → 광장 45 → 차도 60 → 비포장 45 → 차도 60 (스펙 §6.7)
const MIXED = [['road', 90], ['plaza', 45], ['road', 60], ['offroad', 45], ['road', 60]];
const mixedSurface = (z) => { let acc = 0; for (const [s, len] of MIXED) { acc += len; if (z < acc) return s; } return 'road'; };
export const mixedTime = (mc, opts = {}) => straightTime(mc, { dist: 300, surface: mixedSurface, ...opts });

// 골목 코스: 짧은 직선 6u 7개 사이에 반경 1.6u 유턴 6번 (터보 없이). 운전자는 커브 전에 반경을 지킬 속도까지 브레이크
export function alleyTime(mc, { fps = 60, straights = 7, len = 6, radius = 1.6 } = {}) {
  const car = carOf(mc), P = BY[mc].physics, dt = 1 / fps;
  const vTurn = Math.min(P.maxSpeed, (radius * P.steer) / K); // 반경 = K·v/steer (v ≥ 3 t/s)
  let t = 0;
  for (let s = 0; s < straights; s++) {
    let run = 0;
    while (run < len && t < 300) {
      const stop = (K * (car.v * car.v - vTurn * vTurn)) / (2 * P.brake);
      const keys = run + stop >= len && car.v > vTurn ? keysOf('KeyS') : keysOf('KeyW');
      const p0 = car.pos.clone(); car.update(dt, t, keys); t += dt; run += car.pos.distanceTo(p0);
    }
    if (s === straights - 1) break;
    const turnKey = s % 2 ? 'KeyA' : 'KeyD', h0 = car.heading;
    while (Math.abs(car.heading - h0) < Math.PI && t < 300) {
      car.update(dt, t, car.v < vTurn ? keysOf('KeyW', turnKey) : keysOf(turnKey)); t += dt;
    }
  }
  return t;
}
export function to95(mc, fps = 60) {
  const car = carOf(mc), dt = 1 / fps, lim = BY[mc].physics.maxSpeed; let t = 0;
  while (car.v < lim * 0.95 && t < 60) { car.update(dt, t, keysOf('KeyW')); t += dt; }
  return t;
}
export function stopDistance(mc, fps = 60) {
  const car = carOf(mc), dt = 1 / fps; car.v = BY[mc].physics.maxSpeed; let t = 0;
  while (car.v > 0 && t < 10) { car.update(dt, t, keysOf('KeyS')); t += dt; }
  return car.pos.z;
}
export function minRadius(mc) {
  const car = carOf(mc), dt = 1 / 120; let a = 0, b = 0;
  for (let i = 0; i < 1200; i++) { car.v = 2.5; car.update(dt, i * dt, keysOf('KeyD')); a = Math.min(a, car.pos.x); b = Math.max(b, car.pos.x); }
  return (b - a) / 2;
}
// 같은 등급 5차종 중 fn 값(시간)이 가장 작은 차종
export const winner = (grade, fn) => CLASS_ORDER.map((c) => [c, fn(code(c, grade))]).sort((x, y) => x[1] - y[1])[0][0];
