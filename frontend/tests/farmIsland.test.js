import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T, WK, ZN, NX, NZ, HX, HZ, W, GANGWON_ISLAND, onGangwonIsland, GANGDONG_PIER_TARGET } from '../src/game/seoulMap.js';
import { RIVER_D } from '../src/game/mapConst.js';
import { isNortheastSeaTile } from '../src/game/gangwonNav.js';
import { FARM_ISLAND, FARM_PIER, FARM_PLAZA, FARM_PLOT_SITES, FARM_PLOT_W, FARM_PLOT_D, onFarmIsland, isFarmSeaTile } from '../src/game/farmIsland.js';
import { islandPierLayout } from '../src/game/islandPier.js';
import { cabPlaces } from '../src/game/cabDestinations.js';
import { groundMasks, surfacePassable } from '../src/game/terrainSurface.js';

const m = new SeoulMap();
const at = (x, z) => { const [tx, tz] = m.t(x, z); return m.i(tx, tz); };
const { x, z, rx, rz } = FARM_ISLAND;

test('whole-island ownership reuses the existing eight fields without adding land', async () => {
  const { farmCell, FARM_ISLAND_PARCEL_CODE } = await import('../src/game/farmIsland.js');
  assert.equal(FARM_ISLAND_PARCEL_CODE, 'FARMISLAND');
  const cells = Array.from({length:12},(_,slot)=>farmCell(FARM_ISLAND_PARCEL_CODE,slot));
  assert.equal(new Set(cells.map(c=>`${c.x},${c.z}`)).size,12);
  for (const cell of cells) {
    assert.equal(m.tile[at(cell.x,cell.z)],T.SOIL);
    assert.ok(FARM_PLOT_SITES.some(site=>Math.abs(cell.x-site.x)<FARM_PLOT_W/2 && Math.abs(cell.z-site.z)<FARM_PLOT_D/2));
  }
  for (const invalid of [-1,12,0.5,NaN]) assert.equal(farmCell(FARM_ISLAND_PARCEL_CODE,invalid),null);
});

test('farm island sits in the southeast open sea, clear of Gangwon Island and the map edge', () => {
  assert.deepEqual({ x, z, rx, rz }, { x: 255, z: 60, rx: 30, rz: 27 });
  assert.ok(NX - HX - (x + rx) >= 6, 'east coast keeps open water at the map edge');
  assert.ok(NZ - HZ - (z + rz) >= 6, 'south coast keeps open water at the map edge');
  assert.ok((z - rz) - (GANGWON_ISLAND.z + GANGWON_ISLAND.rz) >= 12, 'a sea lane separates it from Gangwon Island');
  for (const [px, pz] of [[x, z], [x - rx + 1, z], [x, z + rz - 1]]) assert.equal(onGangwonIsland(px, pz), false);
});

test('every island tile is land and the shore just outside stays open sea', () => {
  for (let pz = Math.floor(z - rz); pz <= z + rz; pz++) for (let px = Math.floor(x - rx); px <= x + rx; px++) {
    const cx = px + 0.5, cz = pz + 0.5, k = at(cx, cz);
    if (onFarmIsland(cx, cz)) { assert.notEqual(m.tile[k], T.WATER, `island ${cx},${cz}`); assert.equal(m.wk[k], WK.NONE); }
  }
  for (const [px, pz] of [[x, z - rz - 2], [x, z + rz + 2], [x - rx - 2, z], [x + rx + 2, z]]) {
    assert.equal(m.tile[at(px, pz)], T.WATER, `shore ${px},${pz}`);
    assert.equal(m.wk[at(px, pz)], WK.OUT);
  }
});

test('the plaza, eight soil plots and the paths between them are painted as laid out', () => {
  assert.equal(FARM_PLOT_SITES.length, 8);
  assert.deepEqual(FARM_PLOT_SITES.map((p) => p.parcelCode), ['01', '02', '03', '04', '05', '06', '07', '08'].map((n) => `FARMISLAND-F${n}`));
  const px = (FARM_PLAZA.x0 + FARM_PLAZA.x1) / 2, pz = (FARM_PLAZA.z0 + FARM_PLAZA.z1) / 2;
  assert.equal(m.tile[at(px, pz)], T.PLAZA);
  assert.equal(m.zone[at(px, pz)], ZN.LANDMARK, 'no trees grow on the plaza');
  for (const p of FARM_PLOT_SITES) {
    for (const [dx, dz] of [[0, 0], [-FARM_PLOT_W / 2 + 1, -FARM_PLOT_D / 2 + 1], [FARM_PLOT_W / 2 - 1, FARM_PLOT_D / 2 - 1]]) {
      assert.equal(m.tile[at(p.x + dx, p.z + dz)], T.SOIL, `${p.parcelCode} ${dx},${dz}`);
    }
    // 밭은 모래 해변(가장자리 15%) 안쪽에 있어야 함
    for (const [cx, cz] of [[p.x - FARM_PLOT_W / 2, p.z - FARM_PLOT_D / 2], [p.x + FARM_PLOT_W / 2, p.z + FARM_PLOT_D / 2], [p.x - FARM_PLOT_W / 2, p.z + FARM_PLOT_D / 2], [p.x + FARM_PLOT_W / 2, p.z - FARM_PLOT_D / 2]]) {
      assert.ok(Math.hypot((cx - x) / rx, (cz - z) / rz) < 0.85, `${p.parcelCode} corner inside the beach`);
    }
  }
  for (let i = 0; i < FARM_PLOT_SITES.length; i++) for (let j = i + 1; j < FARM_PLOT_SITES.length; j++) {
    const a = FARM_PLOT_SITES[i], b = FARM_PLOT_SITES[j];
    assert.ok(Math.abs(a.x - b.x) >= FARM_PLOT_W || Math.abs(a.z - b.z) >= FARM_PLOT_D, `${a.parcelCode} and ${b.parcelCode} overlap`);
  }
  assert.equal(m.tile[at(x, z - rz + 4)], T.PATH, 'path leads in from the pier');
  assert.equal(m.tile[at(x, z + 6.5)], T.PATH, 'path runs between the plot rows');
});

test('a player can walk from the pier landing through the plaza to every plot', () => {
  const { land, stream } = groundMasks(m);
  const { land: [lx, lz] } = islandPierLayout(FARM_PIER);
  assert.equal(surfacePassable(m, land, stream, lx, lz, 0.3, false), true, 'pier landing');
  for (let pz = lz; pz <= z + 12; pz += 1) assert.equal(surfacePassable(m, land, stream, x, pz, 0.3, false), true, `spine path at z ${pz}`);
  for (const p of FARM_PLOT_SITES) assert.equal(surfacePassable(m, land, stream, p.x, p.z, 0.3, false), true, p.parcelCode);
  assert.equal(surfacePassable(m, land, stream, x, z - rz - 2, 0.3, false), false, 'the sea stays impassable on foot');
});

test('a water taxi can sail from the river to the farm pier through the northeast lane', () => {
  const canSail = (k) => m.tile[k] === T.WATER && (m.wk[k] === WK.HAN || m.wk[k] === WK.STREAM || isNortheastSeaTile(m, k) || isFarmSeaTile(m, k));
  const { boatAt: [bx, bz], deckEnd } = islandPierLayout(FARM_PIER);
  assert.ok(deckEnd < z - rz, 'deck reaches past the north shore into the sea');
  const start = at(W(80), W(10) + RIVER_D), goal = at(bx, bz);
  assert.ok(canSail(start));
  assert.ok(canSail(goal), 'boat spot in front of the pier is sailable');
  assert.equal(isFarmSeaTile(m, at(-100, -80)), false, 'the rest of the open sea stays closed');
  assert.equal(isFarmSeaTile(m, at(x, z)), false, 'island land is not sea');
  const seen = new Uint8Array(NX * NZ), q = [start]; seen[start] = 1;
  for (let i = 0; i < q.length && !seen[goal]; i++) {
    const k = q[i], tx = k % NX, tz = Math.floor(k / NX);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (!m.inb(tx + dx, tz + dz)) continue;
      const next = m.i(tx + dx, tz + dz);
      if (!seen[next] && canSail(next)) { seen[next] = 1; q.push(next); }
    }
  }
  assert.equal(seen[goal], 1, 'a boat can reach the farm dock');
});

test('the sea between Seoul east coast and the farm island stays open all the way across', () => {
  // 섬 가운데 줄(z)에서 서울섬 동쪽 해안 바로 앞 바다부터 섬 서쪽 해안까지 막힌 칸이 없어야 함
  let px = W(75);
  while (m.wk[at(px, z)] !== WK.OUT) px += 1;
  for (; px < x - rx; px += 1) {
    const k = at(px, z);
    if (m.tile[k] === T.WATER) assert.equal(isFarmSeaTile(m, k) || isNortheastSeaTile(m, k), true, `sea ${px},${z}`);
  }
});

test('island pier layout keeps the Gangwon dock exactly where it was', () => {
  const shore = GANGWON_ISLAND.z + GANGWON_ISLAND.rz - 2.5, deckEnd = shore + 3;
  assert.deepEqual(islandPierLayout({ x: GANGWON_ISLAND.x, shore, dir: 1 }), {
    deckEnd,
    rect: { x0: GANGWON_ISLAND.x - 0.85, x1: GANGWON_ISLAND.x + 0.85, z0: shore - 0.5, z1: deckEnd },
    boatAt: [GANGWON_ISLAND.x, deckEnd + 2.0],
    stand: [GANGWON_ISLAND.x, deckEnd - 0.6],
    land: [GANGWON_ISLAND.x, shore - 1],
  });
});

test('regular taxi search hides the farm island but keeps mainland piers', () => {
  const places = cabPlaces({
    landmarkPins: [{ name: '농장섬', x, z: z - 10 }, { name: '서울 은행', x: 0, z: 0 }],
    interactables: [], stations: [],
    piers: [{ name: '농장섬', land: islandPierLayout(FARM_PIER).land }, { name: '강동', land: GANGDONG_PIER_TARGET }],
  });
  assert.deepEqual(places.map((place) => place.name), ['서울 은행', '강동 선착장']);
});

test('plot cells sit inside their parcel, the first row faces the path, and twelve cells never overlap', async () => {
  const { farmCell, FARMER_SPOT } = await import('../src/game/farmIsland.js');
  const { land, stream } = groundMasks(m);
  for (const site of FARM_PLOT_SITES) {
    const cells = Array.from({ length: 12 }, (_, s) => farmCell(site.parcelCode, s));
    for (const c of cells) {
      assert.ok(Math.abs(c.x - site.x) < FARM_PLOT_W / 2 && Math.abs(c.z - site.z) < FARM_PLOT_D / 2, `${site.parcelCode} cell inside`);
      assert.equal(m.tile[at(c.x, c.z)], T.SOIL);
    }
    const pathZ = z + 6.5;
    assert.ok(Math.abs(cells[0].z - pathZ) < Math.abs(cells[8].z - pathZ), `${site.parcelCode} row 0 is nearest the path`);
    const keys = new Set(cells.map((c) => `${c.x.toFixed(2)},${c.z.toFixed(2)}`));
    assert.equal(keys.size, 12);
  }
  assert.equal(farmCell('NOPE', 0), null);
  assert.equal(farmCell(FARM_PLOT_SITES[0].parcelCode, 12), null);
  assert.equal(surfacePassable(m, land, stream, FARMER_SPOT.x, FARMER_SPOT.z, 0.3, false), true, 'farmer stands on walkable plaza');
  assert.equal(m.tile[at(FARMER_SPOT.x, FARMER_SPOT.z)], T.PLAZA);
});
