// 레이싱 리그 3a 시드 풀 (설계 5-2장). scripts/racing-pool.mjs 가 번들해서 실행.
//   (기본)          티어별 시드 COUNT 개를 굽는다 → shared/racing-seed-pool/<tier>.json
//   CHECK=1         다시 만들어 저장된 풀과 같은지 (checksum · 맵 · 기준 랩타임) — 다르면 exit 1
//   RATE=10000      시드 1..N 생성 + 검사 통과율 (첫 시도 · 50번 안)
//   TIERS=silver,gold · COUNT=500
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { normalizeStats } from 'racing/stats';
import { findTier, TIERS, type TierId } from 'racing/tiers';
import { CARS, customCar } from 'racing/vehicle/cars';
import { sampleCenterline } from 'racing/world/Centerline';
import { RacingLine } from 'racing/world/RacingLine';
import { optimizeRacingLine } from 'racing/world/RacingLineOptimizer';
import { generateTrack, GENERATOR_VERSION, hash, hashString, MAX_ATTEMPTS, tryGenerate } from 'racing/world/TrackGenerator';

declare const POOL_DIR: string;
const SECTORS = 8;
const COUNT = Number(process.env.COUNT ?? 500);
const tiers = process.env.TIERS ? process.env.TIERS.split(',').map((t) => findTier(t)) : TIERS;

export interface PoolEntry {
  seed: number;
  km: number;
  corners: number;
  straight: number;
  /** 티어 기본 차(스탯 40씩) 레이싱 라인 속도 프로필의 이상 랩타임 (s). */
  refLap: number;
  /** 구간 시작점 [x, z] (레이싱 라인 위, 0.1 m). 0번 = 출발선 근처. */
  checkpoints: [number, number][];
  /** 구간마다 이상 시간 (s) — 서버는 여기에 티어 · 스탯 계수를 곱해 최소 시간으로 쓴다. */
  sectorMin: number[];
  /** 맵 점 배열 checksum (FNV-1a). 브라우저가 같은 시드로 만든 맵과 비교. */
  shape: number;
}

const r1 = (x: number) => Math.round(x * 10) / 10 + 0;
const r2 = (x: number) => Math.round(x * 100) / 100 + 0;

function entryFor(seed: number, tier: TierId): PoolEntry {
  const g = generateTrack(seed, tier);
  const t = findTier(tier);
  const car = customCar(CARS.find((c) => c.spec.body === t.body && c.cls === t.cls)!, normalizeStats({}));
  const c = sampleCenterline(g.layout);
  const path = optimizeRacingLine({ points: c.points, rights: c.rights, halfWidth: g.layout.roadWidth / 2 });
  const line = new RacingLine(path, car.physics, { profileOnly: true });
  const n = line.points.length;
  const total = Array.from({ length: n }, (_, i) => line.segmentLength(i)).reduce((a, b) => a + b, 0);
  const checkpoints: [number, number][] = [];
  const sectorMin: number[] = new Array(SECTORS).fill(0);
  let d = 0;
  for (let i = 0; i < n; i++) {
    const k = Math.min(SECTORS - 1, Math.floor((d / total) * SECTORS));
    if (checkpoints.length === k) checkpoints.push([r1(line.points[i].x), r1(line.points[i].z)]);
    sectorMin[k] += line.segmentLength(i) / Math.max(line.speeds[i], 1);
    d += line.segmentLength(i);
  }
  return {
    seed,
    km: r2(g.length / 1000),
    corners: g.corners,
    straight: g.straight,
    refLap: r2(line.idealLapTime),
    checkpoints,
    sectorMin: sectorMin.map(r2),
    shape: hashString(JSON.stringify(g.layout.points)),
  };
}

function bake(tier: TierId) {
  const seeds: PoolEntry[] = [];
  const seen = new Set<number>();
  // 후보 시드: 6자리 숫자를 티어마다 정해진 순서로. 첫 시도에 통과한 시드만 (풀 시드 = 맵을 만든 시드).
  for (let k = 0; seeds.length < COUNT; k++) {
    const seed = 100000 + (hash(k, hashString(tier)) % 900000);
    if (seen.has(seed)) continue;
    seen.add(seed);
    if (!tryGenerate(seed, tier).check.ok) continue;
    seeds.push(entryFor(seed, tier));
  }
  const body = { tier, generator: GENERATOR_VERSION, sectors: SECTORS, count: seeds.length, seeds };
  return { ...body, checksum: hashString(JSON.stringify(body)) };
}

const file = (tier: TierId) => `${POOL_DIR}/${tier}.json`;

if (process.env.RATE) {
  const N = Number(process.env.RATE);
  const rows = [];
  for (const t of tiers) {
    let first = 0, within = 0, attempts = 0;
    for (let s = 1; s <= N; s++) {
      if (tryGenerate(s, t.id).check.ok) first++;
      try {
        attempts += generateTrack(s, t.id).attempts;
        within++;
      } catch { /* 50번 모두 실패 */ }
    }
    rows.push({ tier: t.id, seeds: N, firstTry: `${((first / N) * 100).toFixed(1)}%`, [`within${MAX_ATTEMPTS}`]: `${((within / N) * 100).toFixed(2)}%`, avgAttempts: +(attempts / within).toFixed(2) });
  }
  console.table(rows);
} else if (process.env.CHECK) {
  let ok = true;
  for (const t of tiers) {
    const saved = JSON.parse(readFileSync(file(t.id), 'utf8'));
    const t0 = Date.now();
    const again = bake(t.id);
    const same = again.checksum === saved.checksum && JSON.stringify(again) === JSON.stringify(saved);
    ok &&= same;
    console.log(JSON.stringify({ tier: t.id, count: saved.count, checksum: saved.checksum, same, ms: Date.now() - t0 }));
  }
  if (!ok) {
    console.error('seed pool: 다시 만든 풀이 저장된 풀과 다름 — 생성기를 바꿨으면 GENERATOR_VERSION 을 올리고 npm run racing:pool');
    process.exit(1);
  }
} else {
  mkdirSync(POOL_DIR, { recursive: true });
  for (const t of tiers) {
    const t0 = Date.now();
    const pool = bake(t.id);
    writeFileSync(file(t.id), `${JSON.stringify(pool)}\n`);
    const laps = pool.seeds.map((s) => s.refLap);
    console.log(JSON.stringify({ tier: t.id, count: pool.count, checksum: pool.checksum, refLap: [Math.min(...laps), Math.max(...laps)], ms: Date.now() - t0 }));
  }
}
