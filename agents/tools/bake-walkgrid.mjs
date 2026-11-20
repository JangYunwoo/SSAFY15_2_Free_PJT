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
const { seaFishingSpot } = await import(pathToFileURL(join(FRONT, 'game', 'seaFishingShore.js')).href);

const WALK_TILES = new Set([T.ROAD, T.PATH, T.PLAZA, T.BRIDGE]);
const HAN_BRIDGE = 1;
const LANDMARK_PAD = 0.5; // 명소 건물 둘레에서 이만큼 더 떨어져 걷게

const map = new SeoulMap();
const ter = terrain(map, LANDMARKS);
const deck = bridgeDeckSpans(map).heightAt;
// 걷는 높이: 한강 다리는 상판 높이 · 그 밖은 언덕 높이 (city.js world.groundY 와 같음)
const groundY = (i, x, z) => (map.tile[i] === T.BRIDGE ? deck(i, x, z) : ter.heightAt(x, z));
const center = (i) => ({ x: (i % NX) - HX + 0.5, z: Math.floor(i / NX) - HZ + 0.5 });
const inLandmark = (x, z) => LANDMARKS.some((l) => Math.abs(x - l.x) < l.hw + LANDMARK_PAD && Math.abs(z - l.z) < l.hd + LANDMARK_PAD);
// 63빌딩 동쪽 작은 도로 다리. 전체 하천 다리를 넣으면 고립된 다리 덩어리까지
// 주 이동망에 합쳐져 시장·집 경로가 달라진다. 실제 도로 다리인 이 칸만 더한다.
const isB63RoadBridge = (i) => {
  if (map.bkind[i] !== 2 || map.roadClass[i] <= 0 || map.footOnly[i]) return false;
  const { x, z } = center(i);
  return x >= -29.5 && x <= -28.5 && z >= 74.5 && z <= 78.5;
};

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

// 주 이동 덩어리를 정한 뒤 63빌딩 다리만 이어 붙인다. 앞 단계에서 작은 다리를
// 먼저 섞으면 서로 고립된 구역이 연결돼 '가장 큰 덩어리' 자체가 바뀔 수 있다.
for (let i = 0; i < ok.length; i++) if (isB63RoadBridge(i)) comp[i] = main;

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

// 걷기 칸에서 조금 떨어진 문(노량진 수산시장 등)까지 곧은 샛길을 이어 준다: 지나는 칸이 모두 땅(물 · 명소 건물 아님)이면 걷기 칸으로
const markWalk = (i) => {
  if (comp[i] === main) return;
  comp[i] = main;
  bits[i >> 3] |= 1 << (i & 7);
  cells++;
  const { x, z } = center(i);
  const h = groundY(i, x, z);
  if (Math.abs(h) > 0.01) heights[i] = +h.toFixed(2);
};
function connect(to, maxR = 30) {
  const tx = Math.floor(to.x + HX), tz = Math.floor(to.z + HZ);
  let from = null, bd = Infinity;
  for (let dz = -maxR; dz <= maxR; dz++) for (let dx = -maxR; dx <= maxR; dx++) {
    const j = (tz + dz) * NX + (tx + dx);
    if (comp[j] !== main) continue;
    const d = Math.hypot(dx, dz);
    if (d < bd) { bd = d; from = center(j); }
  }
  if (!from) return null;
  const n = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.25), line = [];
  for (let k = 0; k <= n; k++) {
    const x = from.x + (to.x - from.x) * k / n, z = from.z + (to.z - from.z) * k / n;
    const i = Math.floor(z + HZ) * NX + Math.floor(x + HX);
    if (map.tile[i] === T.WATER || inLandmark(x, z)) return null;
    line.push(i);
  }
  // 대각선 칸 이음새가 끊기지 않게 좌우 한 칸씩 같이
  for (const i of line) { markWalk(i); markWalk(i + 1); markWalk(i + NX); }
  return center(line.at(-1));
}

// 장보기: 노량진 수산시장 (물고기 팔기 — 서버는 shop:noryangjin 안에서만 판매를 받는다)
const markets = [];
for (const id of ['noryangjin']) {
  const l = LANDMARKS.find((m) => m.id === id);
  if (!l) continue;
  // 문 방향(door 벡터)으로 건물 둘레 여유 바로 바깥 자리
  const len = Math.hypot(l.door[0], l.door[1]) || 1, ux = l.door[0] / len, uz = l.door[1] / len;
  const door = { x: l.x + ux * (l.hw + LANDMARK_PAD + 0.6), z: l.z + uz * (l.hd + LANDMARK_PAD + 0.6) };
  const at = connect(door);
  if (at) markets.push({ id, place: `shop:${id}`, x: at.x, z: at.z, lx: l.x, lz: l.z });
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

// 낚시 자리: 한강 · 바다 물가 (브라우저 seaFishingSpot 과 같은 규칙: 땅 칸 · 물 가장자리 1.8 안). 다리 상판 위는 뺌.
//  서로 12 이상 떨어진 자리만 남긴다. dx, dz: 물 쪽 방향 (그쪽을 보고 던짐)
const fishSpots = [];
for (let i = 0; i < ok.length; i++) {
  if (comp[i] !== main || map.tile[i] === T.BRIDGE) continue;
  const { x, z } = center(i);
  const f = seaFishingSpot(map, x, z);
  if (!f || f.blocked) continue;
  if (fishSpots.some((o) => Math.hypot(o.x - x, o.z - z) < 12)) continue;
  fishSpots.push({ x, z, dx: +f.dx.toFixed(3), dz: +f.dz.toFixed(3), water: f.water });
}

const out = {
  version: 1,
  note: 'agents/tools/bake-walkgrid.mjs 로 만듦. 손으로 고치지 않는다',
  nx: NX, nz: NZ, hx: HX, hz: HZ,
  cells,
  bits: Buffer.from(bits).toString('base64'),
  heights,
  spots,
  markets,
  fishSpots,
};
mkdirSync(join(HERE, '..', 'data'), { recursive: true });
writeFileSync(join(HERE, '..', 'data', 'walkgrid.json'), JSON.stringify(out) + '\n');
console.log(`걷기 칸 ${cells} · 높이 있는 칸 ${Object.keys(heights).length} · 가 볼 곳 ${spots.length} (${spots.map((s) => s.id).join(', ')})`);
console.log(`시장 ${markets.map((m) => `${m.id}(${m.x}, ${m.z})`).join(', ') || '없음'} · 낚시 자리 ${fishSpots.length} (한강 ${fishSpots.filter((f) => f.water === 'han').length} · 바다 ${fishSpots.filter((f) => f.water === 'sea').length})`);
