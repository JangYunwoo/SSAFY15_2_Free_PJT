// 레이싱 리그 2b 밸런스 검증: 대표 스탯 분배 10개를 같은 AI 운전으로 혼자 달려 랩타임 비교 (설계 4-2장).
// 통과: 어느 분배도 (티어 · 맵) 평균 랩타임보다 2% 넘게 빠르지 않음. scripts/racing-balance.mjs 가 번들해서 실행.
//   TRACKS=monza,spa  맵 목록: F1 서킷 id · 서울 코스 `seoul-namsan` (3b) · `tier` 그 티어 실제 맵 전부 · `seed:123` 그 티어 랜덤 맵 · `pool:20` 그 티어 시드 풀 앞 20개 (3a)
//   TIERS=silver,gold 티어 목록 (기본 전부) · LAPS=1
import { readFileSync } from 'node:fs';
import { PhysicsWorld } from 'racing/physics/PhysicsWorld';
import { AIDriver } from 'racing/race/AIDriver';
import { RaceManager, type Racer } from 'racing/race/RaceManager';
import { normalizeStats, type StatId, type Stats } from 'racing/stats';
import { findTier, TIERS } from 'racing/tiers';
import { CARS, customCar } from 'racing/vehicle/cars';
import { Vehicle } from 'racing/vehicle/Vehicle';
import { RacingLine } from 'racing/world/RacingLine';
import { racingLineFor } from 'racing/world/RacingLineOptimizer';
import { ProceduralTrack } from 'racing/world/Track';
import { generateTrack } from 'racing/world/TrackGenerator';
import type { TrackLayout } from 'racing/world/TrackLayout';
import { layoutForId, readMaps } from './trackFiles';
import type { TierId } from 'racing/tiers';

declare const POOL_DIR: string;
const dt = 1 / 60;
const LIMIT = 0.02;
const LAPS = Number(process.env.LAPS ?? 1);

const ids: StatId[] = ['topSpeed', 'acceleration', 'cornering', 'braking', 'control'];
const one = (id: StatId): Stats => normalizeStats(Object.fromEntries(ids.map((k) => [k, k === id ? 60 : 35])));
const two = (a: StatId, b: StatId): Stats => normalizeStats(Object.fromEntries(ids.map((k) => [k, k === a || k === b ? 60 : 80 / 3])));
/** 균형 · 각 스탯 몰빵 5 · 2개 몰빵 4. */
const DISTS: [string, Stats][] = [
  ['균형', normalizeStats({})],
  ...ids.map((id) => [`${id} 몰빵`, one(id)] as [string, Stats]),
  ['최고속도+가속', two('topSpeed', 'acceleration')],
  ['코너링+제동', two('cornering', 'braking')],
  ['최고속도+코너링', two('topSpeed', 'cornering')],
  ['가속+제어', two('acceleration', 'control')],
];

function layoutsFor(id: string, tier: TierId): [string, TrackLayout][] {
  if (id.startsWith('seed:')) return [[id, generateTrack(Number(id.slice(5)), tier).layout]];
  if (id.startsWith('pool:')) {
    const pool = JSON.parse(readFileSync(`${POOL_DIR}/${tier}.json`, 'utf8')) as { seeds: { seed: number }[] };
    return pool.seeds.slice(0, Number(id.slice(5))).map(({ seed }) => [`seed:${seed}`, generateTrack(seed, tier).layout]);
  }
  if (id === 'tier') return readMaps().tiers[tier].map((t) => [t, layoutForId(t)]);
  return [[id, layoutForId(id)]];
}

async function lap(layout: TrackLayout, path: [number, number][] | null, carId: string, stats: Stats) {
  const physics = await PhysicsWorld.create(dt);
  const track = new ProceduralTrack(physics, layout, { treesPerKm: 0 });
  const car = customCar(CARS.find((c) => c.id === carId)!, stats);
  const p = path ?? racingLineFor(track);
  const line = new RacingLine(p, car.physics, { heights: track.heightsFor(p) });
  const v = new Vehicle(physics, car.physics, car.createVisual(), track.gridPose(0), car.gearbox);
  v.physics.aeroInAir = track.elevated;
  const ai = new AIDriver(v, line, track, { pace: 0.97, lane: 0, aggression: 0.5 });
  const racer: Racer = { name: 'CAR', vehicle: v, ai, isPlayer: true, progress: 0, lastIndex: 0, finished: false, finishTime: 0, color: 0 };
  const race = new RaceManager(track, [racer], LAPS);
  const HOLD = { throttle: 0, brake: 1, steer: 0, handbrake: 1 };
  const limit = (track.length * LAPS) / 8 + 60;
  let t = 0;
  while (t < limit && !racer.finished) {
    v.fixedUpdate(race.frozen ? HOLD : ai.update(dt, [v]), dt);
    physics.step();
    v.snapshot();
    if ((v.isFlipped() && v.physics.speed < 3) || track.isOutOfBounds(v.position) || ai.unstuckCount >= 3) {
      v.teleport(track.getResetPose(v.position)); ai.resetState(); ai.unstuckCount = 0; race.resync(racer);
    }
    race.update(dt);
    t += dt;
  }
  physics.world.free();
  return { time: racer.finished ? racer.finishTime : NaN, path: p };
}

const trackIds = (process.env.TRACKS ?? 'monza').split(',').map((s) => s.trim()).filter(Boolean);
const tiers = process.env.TIERS ? process.env.TIERS.split(',').map((t) => findTier(t)) : TIERS;
let ok = true;
const summary: Record<string, unknown>[] = [];

// MODELS=1: 같은 클래스 모델끼리 (레이싱 경험 4단계 · 성향 차이만): 기본 분배로 맵마다 같은 AI 운전.
//  통과 = 어느 모델도 맵 평균보다 평균 1% 넘게 빠르지 않고, 맵이 둘 이상이면 모든 맵에서 1등인 모델이 없음 (장단점 교환).
const MODEL_LIMIT = 0.01;
if (process.env.MODELS) {
  for (const tier of tiers) {
    const seen = new Set<string>();
    const models = CARS.filter((c) => c.spec.body === tier.body && c.cls === tier.cls).filter((c) => {
      const key = c.spec.glb ?? (c.spec.body === 'kart' ? 'kart' : c.id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (models.length < 2) continue;
    const rel = new Map<string, number[]>(models.map((m) => [m.id, []]));
    const wins = new Map<string, number>(models.map((m) => [m.id, 0]));
    let tracks = 0;
    for (const [id, layout] of trackIds.flatMap((t) => layoutsFor(t, tier.id))) {
      let path: [number, number][] | null = null;
      const times: number[] = [];
      for (const m of models) {
        const r = await lap(layout, path, m.id, normalizeStats({}));
        path = r.path;
        times.push(r.time);
      }
      if (times.some((x) => !Number.isFinite(x))) { ok = false; summary.push({ tier: tier.name, track: id, pass: false, note: '완주 못 함' }); continue; }
      tracks++;
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      models.forEach((m, i) => rel.get(m.id)!.push(times[i] / avg));
      // 1등 = 다음 차보다 0.05초 넘게 빠를 때만 (같으면 아무도 1등 아님)
      const order = times.map((t, i) => [t, i] as const).sort((a, b) => a[0] - b[0]);
      if (order[1][0] - order[0][0] > 0.05) wins.set(models[order[0][1]].id, wins.get(models[order[0][1]].id)! + 1);
      summary.push({ tier: tier.name, track: id, ...Object.fromEntries(models.map((m, i) => [m.spec.brand, +times[i].toFixed(2)])) });
    }
    for (const m of models) {
      const xs = rel.get(m.id)!;
      const mean = xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
      const pass = mean >= 1 - MODEL_LIMIT && !(tracks > 1 && wins.get(m.id) === tracks);
      ok &&= pass;
      summary.push({ tier: tier.name, model: m.spec.brand, vsMean: `${((1 - mean) * 100).toFixed(2)}% 빠름`, wins: `${wins.get(m.id)}/${tracks}`, pass });
    }
  }
  console.table(summary);
  if (!ok) { console.error(`model balance: 어떤 모델이 평균보다 ${MODEL_LIMIT * 100}% 넘게 빠르거나 모든 맵 1등 · 완주 못 함`); process.exit(1); }
  process.exit(0);
}

for (const tier of tiers) {
  const carId = CARS.find((c) => c.spec.body === tier.body && c.cls === tier.cls)!.id;
  for (const [id, layout] of trackIds.flatMap((t) => layoutsFor(t, tier.id))) {
    let path: [number, number][] | null = null;
    const times: number[] = [];
    for (const [, stats] of DISTS) {
      const r = await lap(layout, path, carId, stats);
      path = r.path;
      times.push(r.time);
    }
    const valid = times.filter((x) => Number.isFinite(x));
    const avg = valid.reduce((a, b) => a + b, 0) / valid.length;
    const rows = DISTS.map(([name], i) => ({ name, time: times[i], gain: (avg - times[i]) / avg }));
    const best = rows.reduce((a, b) => (b.gain > a.gain ? b : a));
    const worst = rows.reduce((a, b) => (b.gain < a.gain ? b : a));
    const pass = valid.length === times.length && best.gain <= LIMIT;
    ok &&= pass;
    summary.push({ tier: tier.name, track: id, avg: +avg.toFixed(2), best: `${best.name} ${(best.gain * 100).toFixed(2)}%`, worst: `${worst.name} ${(worst.gain * 100).toFixed(2)}%`, pass });
    if (process.env.DEBUG) console.table(rows.map((r) => ({ ...r, time: +r.time.toFixed(2), gain: `${(r.gain * 100).toFixed(2)}%` })));
  }
}
console.table(summary);
if (!ok) {
  console.error(`balance: 어떤 분배가 평균보다 ${LIMIT * 100}% 넘게 빠르거나 완주 못 함`);
  process.exit(1);
}
