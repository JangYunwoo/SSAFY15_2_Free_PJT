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
let t = 0;
while (t < limit && !racers.every((r) => r.finished)) {
  for (const r of racers) r.vehicle.fixedUpdate(race.frozen ? HOLD : r.ai!.update(dt, vehicles), dt);
  physics.step();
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
console.log(JSON.stringify({ track: layout.name, km: +(track.length / 1000).toFixed(2), finished: done.length, cars: CARS, winner: +best.toFixed(1) }));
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
