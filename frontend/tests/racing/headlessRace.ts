// 레이싱 리그 0a 스모크: 화면 없이 F1 차 + AI 가 몬차 3랩 완주 (scripts/racing-smoke.mjs 가 번들해서 실행)
// import 의 'racing/' 은 번들할 때 frontend/src/racing (또는 비교용 F1 레포 src) 로 바뀐다.
import { readFileSync } from 'node:fs';
import { PhysicsWorld } from 'racing/physics/PhysicsWorld';
import { AIDriver } from 'racing/race/AIDriver';
import { RaceManager, type Racer } from 'racing/race/RaceManager';
import { findCar } from 'racing/vehicle/cars';
import { Vehicle } from 'racing/vehicle/Vehicle';
import { RacingLine } from 'racing/world/RacingLine';
import { racingLineFor } from 'racing/world/RacingLineOptimizer';
import { ProceduralTrack } from 'racing/world/Track';
import { generateTrack } from 'racing/world/TrackGenerator';
import { applyCircuitSpecifics, parseTumCsv, PIT_LANE, PIT_SIDE, type TrackLayout } from 'racing/world/TrackLayout';
import type { TierId } from 'racing/tiers';
import { ArcadeItems, ARCADE, boxLayout, type CarView } from 'racing/race/ArcadeItems';
import { layoutForId } from './trackFiles';

declare const DATA_DIR: string;
declare const TRACKS_DIR: string;
const CARS = 4, LAPS = Number(process.env.LAPS ?? 3), dt = 1 / 60;

// SEED=123 TIER=silver: 몬차 대신 랜덤 맵 (3a). TRACK=seoul-namsan: 서울 코스 · 다른 F1 서킷 (3b).
let layout: TrackLayout;
if (process.env.TRACK) {
  layout = layoutForId(process.env.TRACK);
} else if (process.env.SEED) {
  layout = generateTrack(Number(process.env.SEED), (process.env.TIER ?? 'diamond') as TierId).layout;
} else {
  layout = parseTumCsv('monza', 'Monza', readFileSync(`${DATA_DIR}/Monza.csv`, 'utf8'));
  applyCircuitSpecifics(layout);
  layout.pitSide = PIT_SIDE.monza;
  layout.pitLane = PIT_LANE.monza;
  layout.minTimeLine = (JSON.parse(readFileSync(`${DATA_DIR}/Monza_mintime.json`, 'utf8')) as { path: [number, number][] }).path;
}

const physics = await PhysicsWorld.create(dt);
const track = new ProceduralTrack(physics, layout, { treesPerKm: 0 });
const car = findCar(process.env.CAR ?? 'f1-ferrari');
const path = racingLineFor(track);
const line = new RacingLine(path, car.physics, { heights: track.heightsFor(path) });
const racers: Racer[] = [];
for (let slot = 0; slot < CARS; slot++) {
  const v = new Vehicle(physics, car.physics, car.createVisual(), track.gridPose(slot), car.gearbox);
  v.physics.aeroInAir = track.elevated;
  const r = Math.sin(slot * 12.9898) * 43758.5453, rand = r - Math.floor(r);
  const ai = new AIDriver(v, line, track, { pace: 0.97 - (slot / CARS) * 0.07 + (rand - 0.5) * 0.04, lane: (rand - 0.5) * 2.4, aggression: rand });
  racers.push({ name: `CAR${slot + 1}`, vehicle: v, ai, isPlayer: slot === 0, progress: 0, lastIndex: 0, finished: false, finishTime: 0, color: 0 });
}
const race = new RaceManager(track, racers, LAPS);
const vehicles = racers.map((r) => r.vehicle);
const HOLD = { throttle: 0, brake: 1, steer: 0, handbrake: 1 };
const limit = (track.length * LAPS) / 12 + 60;
// ITEMS=1: 실버 아케이드 아이템전 (7단계) — 모두 AI 가 아이템을 줍고 씀. 효과는 core/ArcadeMode 와 같은 값
const items = process.env.ITEMS ? new ArcadeItems(boxLayout(track.getCenterline(), track.halfWidth), CARS, 7) : null;
const itemStats = { pickups: 0, uses: 0, hits: 0, blocked: 0 };
const views: CarView[] = racers.map(() => ({ x: 0, z: 0, ai: true, place: 1 }));
const SPIN = { throttle: 0, brake: 0.3, steer: 0, handbrake: 0 };
let t = 0;
while (t < limit && !racers.every((r) => r.finished)) {
  racers.forEach((r, i) => {
    const input = race.frozen ? HOLD : r.ai!.update(dt, vehicles);
    r.vehicle.fixedUpdate(items && items.cars[i].spin > 0 ? SPIN : input, dt);
  });
  physics.step();
  if (items && race.state === 'racing') {
    const order = race.standings();
    racers.forEach((r, i) => Object.assign(views[i], { x: r.vehicle.position.x, z: r.vehicle.position.z, place: order.indexOf(r) + 1 }));
    for (const e of items.update(dt, views)) {
      if (e.t === 'pickup') itemStats.pickups++;
      else if (e.t === 'use') itemStats.uses++;
      else if (e.t === 'blocked') itemStats.blocked++;
      else {
        itemStats.hits++;
        const b = racers[e.car].vehicle.physics.body, lv = b.linvel();
        b.setLinvel({ x: lv.x * ARCADE.hitKeep, y: lv.y, z: lv.z * ARCADE.hitKeep }, true);
        b.setAngvel({ x: 0, y: 7, z: 0 }, true);
      }
    }
    racers.forEach((r, i) => {
      if (items.cars[i].boost <= 0) return;
      const b = r.vehicle.physics.body, q = b.rotation();
      const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y)), m = b.mass() * ARCADE.boostAccel * dt;
      b.applyImpulse({ x: fx * m, y: 0, z: fz * m }, true);
    });
  }
  for (const v of vehicles) v.snapshot();
  for (const r of racers) {
    const v = r.vehicle;
    if ((v.isFlipped() && v.physics.speed < 3) || track.isOutOfBounds(v.position) || r.ai!.unstuckCount >= 3) {
      v.teleport(track.getResetPose(v.position)); r.ai!.resetState(); r.ai!.unstuckCount = 0; race.resync(r);
    }
  }
  race.update(dt);
  t += dt;
}
if (process.env.DEBUG) console.log(race.state, t.toFixed(0), racers.map((r) => `${r.progress}/${(r.vehicle.physics.speed * 3.6).toFixed(0)}kmh`).join(" "));
const done = racers.filter((r) => r.finished);
const best = Math.min(...done.map((r) => r.finishTime));
console.log(JSON.stringify({ track: layout.name, km: +(track.length / 1000).toFixed(2), finished: done.length, cars: CARS, winner: +best.toFixed(1), ...(items ? { items: itemStats } : {}) }));
if (done.length !== CARS) process.exit(1);

// REF_TIER=gold TRACK=seoul-namsan: 기록 서버(4a) 검증 계수 확인 — AI 구간 · 랩이 맵 기준 기록의 몇 배인지 (서버 최소 = 기준 × racing-tiers record)
if (process.env.REF_TIER && process.env.TRACK) {
  const ref = JSON.parse(readFileSync(`${TRACKS_DIR}/refs.json`, 'utf8')).tiers[process.env.REF_TIER][process.env.TRACK] as { refLap: number; sectorMin: number[] };
  const S = ref.sectorMin.length;
  for (const r of done) {
    const ts = r.sectorTimes ?? [];
    let minSector = Infinity, minLap = Infinity;
    ts.forEach((x, i) => {
      minSector = Math.min(minSector, (x - (i ? ts[i - 1] : 0)) / ref.sectorMin[i % S]);
      if (i % S === S - 1) minLap = Math.min(minLap, (x - (i >= S ? ts[i - S] : 0)) / ref.refLap);
    });
    console.log(JSON.stringify({ car: r.name, splits: ts.length, minSectorRatio: +minSector.toFixed(3), minLapRatio: +minLap.toFixed(3) }));
  }
}
