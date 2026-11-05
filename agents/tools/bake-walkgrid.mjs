#!/usr/bin/env node
// ============================================================
//  에이전트 걷기 지도 굽기 → agents/data/walkgrid.json
//
//  게임의 "걸을 수 있나" 판정(world.canWalk)은 3D 건물 충돌체로 만들어져 화면 없이 못 쓴다.
//  그래서 지도 칸(seoulMap) 중 건물이 서지 않는 칸만 쓴다: 차도 · 산책로 · 광장 · 한강 다리 상판 (명소 건물 자리는 뺌).
//  그중 가장 큰 이어진 덩어리 하나만 남긴다 (에이전트가 강 건너 끊긴 곳에 갇히지 않게).
//  운영 서버에는 agents/ 폴더만 가므로 프론트 코드를 실행 중에 읽지 않고, 여기서 한 번 구워 둔다.
//
//  지도가 바뀌면 다시 굽는다:  node agents/tools/bake-walkgrid.mjs
// ============================================================
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const FRONT = join(HERE, '..', '..', 'frontend', 'src');
const { SeoulMap, LANDMARKS, T, NX, NZ, HX, HZ } = await import(pathToFileURL(join(FRONT, 'game', 'seoulMap.js')).href);
const { terrain } = await import(pathToFileURL(join(FRONT, 'game', 'terrainHeight.js')).href);
const { bridgeDeckSpans } = await import(pathToFileURL(join(FRONT, 'game', 'bridgePiers.js')).href);

const WALK_TILES = new Set([T.ROAD, T.PATH, T.PLAZA, T.BRIDGE]);
const HAN_BRIDGE = 1; // map.bkind: 한강 다리 (city.js groundY 와 같은 기준). 다른 다리(철교 등)는 안 걸음
const LANDMARK_PAD = 0.5; // 명소 건물 둘레에서 이만큼 더 떨어져 걷게

const map = new SeoulMap();
const ter = terrain(map, LANDMARKS);
const deck = bridgeDeckSpans(map).heightAt;
// 걷는 높이: 한강 다리는 상판 높이 · 그 밖은 언덕 높이 (city.js world.groundY 와 같음)
const groundY = (i, x, z) => (map.tile[i] === T.BRIDGE ? deck(i, x, z) : ter.heightAt(x, z));
const center = (i) => ({ x: (i % NX) - HX + 0.5, z: Math.floor(i / NX) - HZ + 0.5 });
const inLandmark = (x, z) => LANDMARKS.some((l) => Math.abs(x - l.x) < l.hw + LANDMARK_PAD && Math.abs(z - l.z) < l.hd + LANDMARK_PAD);

const ok = new Uint8Array(NX * NZ);
for (let i = 0; i < ok.length; i++) {
  if (!WALK_TILES.has(map.tile[i])) continue;
  if (map.tile[i] === T.BRIDGE && map.bkind[i] !== HAN_BRIDGE) continue;
  const { x, z } = center(i);
  if (!inLandmark(x, z)) ok[i] = 1;
}

// 이어진 덩어리 (상하좌우)
const comp = new Int32Array(ok.length).fill(-1);
const sizes = [];
for (let s = 0; s < ok.length; s++) {
  if (!ok[s] || comp[s] >= 0) continue;
  const id = sizes.length, stack = [s];
  comp[s] = id;
  let n = 0;
  while (stack.length) {
    const c = stack.pop(); n++;
    const cx = c % NX, cz = (c - cx) / NX;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = cx + dx, z = cz + dz;
      if (x < 0 || z < 0 || x >= NX || z >= NZ) continue;
      const j = z * NX + x;
      if (ok[j] && comp[j] < 0) { comp[j] = id; stack.push(j); }
    }
  }
  sizes.push(n);
}
const main = sizes.indexOf(Math.max(...sizes));

const bits = new Uint8Array(Math.ceil(ok.length / 8));
const heights = {};
let cells = 0;
for (let i = 0; i < ok.length; i++) {
  if (comp[i] !== main) continue;
  bits[i >> 3] |= 1 << (i & 7);
  cells++;
  const { x, z } = center(i);
  const h = groundY(i, x, z);
  if (Math.abs(h) > 0.01) heights[i] = +h.toFixed(2);
}

// 가 볼 만한 곳: 이 덩어리에 붙은 명소 문 앞 (걸어서 닿는 칸으로 맞춤)
const walkable = (x, z) => {
  const tx = Math.floor(x + HX), tz = Math.floor(z + HZ);
  return tx >= 0 && tz >= 0 && tx < NX && tz < NZ && comp[tz * NX + tx] === main;
};
const nearest = (x, z, r = 6) => {
  let best = null, bd = Infinity;
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    const px = Math.floor(x) + dx + 0.5, pz = Math.floor(z) + dz + 0.5;
    if (!walkable(px, pz)) continue;
    const d = Math.hypot(px - x, pz - z);
    if (d < bd) { bd = d; best = { x: px, z: pz }; }
  }
  return best;
};
const spots = [];
for (const l of LANDMARKS) {
  const door = l.door ? { x: l.x + l.door[0], z: l.z + l.door[1] } : { x: l.x, z: l.z + l.hd };
  const p = nearest(door.x, door.z);
  // lx, lz: 명소 가운데 — 도착하면 그쪽을 바라봄 (구경하는 것처럼)
  if (p) spots.push({ id: l.id, x: p.x, z: p.z, lx: l.x, lz: l.z });
}

const out = {
  version: 1,
  note: 'agents/tools/bake-walkgrid.mjs 로 만듦. 손으로 고치지 않는다',
  nx: NX, nz: NZ, hx: HX, hz: HZ,
  cells,
  bits: Buffer.from(bits).toString('base64'),
  heights,
  spots,
};
mkdirSync(join(HERE, '..', 'data'), { recursive: true });
writeFileSync(join(HERE, '..', 'data', 'walkgrid.json'), JSON.stringify(out) + '\n');
console.log(`걷기 칸 ${cells} · 높이 있는 칸 ${Object.keys(heights).length} · 가 볼 곳 ${spots.length} (${spots.map((s) => s.id).join(', ')})`);
