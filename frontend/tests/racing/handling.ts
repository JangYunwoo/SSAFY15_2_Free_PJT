// 레이싱 리그 2a: 티어 차 주행 수치 — 최고속도 · 0-60 / 0-100 · 200-0 제동 · 횡 g (F1 레포 scripts/handling.ts 를 옮김)
// + 실버 드리프트: 사이드 브레이크로 물리가 실제로 미끄러지고(각도) 게이지가 차서 부스트가 되는지.
// scripts/racing-handling.mjs 가 번들해서 실행. 티어 최고속도가 shared/racing-tiers.json 목표 ±12% 밖이면 실패.
import { Quaternion, Vector3 } from 'three';
import type { VehicleInput } from 'racing/input/VehicleInput';
import { PhysicsWorld } from 'racing/physics/PhysicsWorld';
import { TIERS } from 'racing/tiers';
import { CARS, type CarDefinition } from 'racing/vehicle/cars';
import { DriftBoost } from 'racing/vehicle/DriftBoost';
import { Vehicle } from 'racing/vehicle/Vehicle';
import { ProceduralTrack } from 'racing/world/Track';
import type { TrackLayout } from 'racing/world/TrackLayout';

const dt = 1 / 60;
const G = 9.81;
const TOLERANCE = 0.12;

/** 20 km straight with a huge road (skidpad circles fit on it). */
const RUNWAY: TrackLayout = {
  id: 'runway', name: 'Runway', roadWidth: 600, runoff: 20, sampleSpacing: 10,
  points: [[0, 10000], [0, -10000], [2000, -10300], [4000, -10000], [4000, 10000], [2000, 10300]],
};

async function rig(car: CarDefinition) {
  const physics = await PhysicsWorld.create(dt);
  new ProceduralTrack(physics, RUNWAY, { treesPerKm: 0 });
  const pose = { position: new Vector3(4000, 1, 9000), quaternion: new Quaternion() };
  const v = new Vehicle(physics, car.physics, car.createVisual(), pose, car.gearbox);
  const tick = (input: Partial<VehicleInput>) => {
    v.fixedUpdate({ throttle: 0, brake: 0, steer: 0, handbrake: 0, ...input }, dt);
    physics.step();
    v.snapshot();
  };
  for (let i = 0; i < 60; i++) tick({});
  return { v, tick, physics };
}

async function measure(car: CarDefinition) {
  const { v, tick, physics } = await rig(car);
  v.straightZone = true;
  let t = 0, t60 = 0, t100 = 0, t120 = 0, last = 0, stall = 0, top = 0;
  while (t < 120 && stall < 4 && v.position.z > -9800) {
    tick({ throttle: 1 });
    top = Math.max(top, v.speedKmh);
    t += dt;
    if (!t60 && v.speedKmh >= 60) t60 = t;
    if (!t100 && v.speedKmh >= 100) t100 = t;
    if (!t120 && v.speedKmh >= 120) t120 = t;
    if (Math.round(t * 60) % 60 === 0) {
      stall = v.speedKmh - last < 0.3 ? stall + 1 : 0;
      last = v.speedKmh;
    }
  }
  physics.world.free();
  // Braking from the lower of 200 / top speed.
  const from = Math.min(200, top - 5);
  const b = await rig(car);
  while (b.v.speedKmh < from) b.tick({ throttle: 1 });
  const p0 = b.v.position.clone();
  while (b.v.speedKmh > 1) b.tick({ brake: 1 });
  const brakeM = b.v.position.distanceTo(p0);
  b.physics.world.free();
  // Skidpad at 60 % of top speed: best stable lateral g over a steering sweep.
  const kmh = Math.round(top * 0.6);
  let lat = 0;
  for (const steer of [0.15, 0.25, 0.35, 0.5, 0.7, 1]) {
    const c = await rig(car);
    c.v.teleport({ position: new Vector3(2000, 1, 0), quaternion: new Quaternion() });
    while (c.v.speedKmh < kmh) c.tick({ throttle: 1 });
    let g = 0, n = 0, lost = false;
    for (let i = 0; i < 300; i++) {
      const err = kmh - c.v.speedKmh;
      c.tick({ throttle: Math.min(Math.max(err * 0.3, 0), 1), brake: err < -4 ? 0.2 : 0, steer });
      if (i >= 180) {
        const lv = c.v.physics.body.linvel();
        g += (Math.abs(c.v.physics.body.angvel().y) * Math.hypot(lv.x, lv.z)) / G;
        n++;
        if (c.v.speedKmh < kmh * 0.9 || c.v.isFlipped()) lost = true;
      }
    }
    c.physics.world.free();
    if (!lost && n) lat = Math.max(lat, g / n);
  }
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return { top: Math.round(top), t60: r1(t60), t100: t100 ? r1(t100) : null, t120: t120 ? r1(t120) : null, brake: `${Math.round(from)}-0 ${Math.round(brakeM)} m`, lat: `${Math.round(lat * 100) / 100} g @${kmh}` };
}

/** Kart at 60 km/h with the silver assists (spin assist eased while drifting, as in RacingSession): steer + handbrake 1.5 s, then release. */
async function drift(car: CarDefinition) {
  const { v, tick, physics } = await rig(car);
  v.teleport({ position: new Vector3(2000, 1, 0), quaternion: new Quaternion() });
  v.physics.tractionControl = 1;
  v.physics.stability = 1;
  while (v.speedKmh < 60) tick({ throttle: 1 });
  const d = new DriftBoost();
  const fwd = new Vector3();
  const q = new Quaternion();
  let maxSlip = 0, boosted = 0, before = 0;
  for (let i = 0; i < 180; i++) {
    const hb = i < 90 ? 1 : 0;
    v.physics.stability = hb ? 0.25 : 1;
    tick({ throttle: 1, steer: i < 90 ? 0.6 : 0, handbrake: hb });
    const body = v.physics.body;
    const lv = body.linvel(), rot = body.rotation();
    fwd.set(0, 0, -1).applyQuaternion(q.set(rot.x, rot.y, rot.z, rot.w));
    const speed = Math.hypot(lv.x, lv.z);
    const slip = speed > 1 ? Math.acos(Math.min(Math.max((lv.x * fwd.x + lv.z * fwd.z) / speed, -1), 1)) : 0;
    maxSlip = Math.max(maxSlip, slip);
    if (i === 90) before = v.speedKmh;
    const a = d.update(dt, slip, speed, hb);
    if (a > 0) {
      const m = body.mass() * a * dt;
      body.applyImpulse({ x: fwd.x * m, y: 0, z: fwd.z * m }, true);
      boosted++;
    }
  }
  const gain = Math.round(v.speedKmh - before);
  physics.world.free();
  return { maxSlipDeg: Math.round((maxSlip * 180) / Math.PI), boosted: boosted > 0, gain };
}

let ok = true;
const rows: Record<string, unknown>[] = [];
for (const tier of TIERS) {
  const car = CARS.find((c) => c.spec.body === tier.body && c.cls === tier.cls)!;
  const m = await measure(car);
  const lo = Math.round(tier.topSpeedKmh * (1 - TOLERANCE));
  const hi = Math.round(tier.topSpeedKmh * (1 + TOLERANCE));
  const pass = m.top >= lo && m.top <= hi && (tier.id !== 'silver' || (m.t100 !== null && m.t100 < 5 && m.t120 !== null && m.t120 < 8));
  ok &&= pass;
  rows.push({ tier: tier.name, car: car.id, target: `${tier.topSpeedKmh} (${lo}~${hi})`, ...m, pass });
}
console.table(rows);
const kart = CARS.find((c) => c.spec.body === 'kart')!;
const dr = await drift(kart);
console.log('silver drift', JSON.stringify(dr));
// Slides (not a straight line) but doesn't spin round.
if (dr.maxSlipDeg < 10 || dr.maxSlipDeg > 80 || !dr.boosted) ok = false;
if (!ok) {
  console.error('handling: out of range');
  process.exit(1);
}
