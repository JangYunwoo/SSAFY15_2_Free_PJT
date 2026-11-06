import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T, WK, ZN, NX, NZ, HX, HZ, W, GANGWON_ISLAND, GANGWON_PIER, onGangwonIsland, GANGDONG_PIER_TARGET } from '../src/game/seoulMap.js';
import { RIVER_D } from '../src/game/mapConst.js';
import { isNortheastSeaTile } from '../src/game/gangwonNav.js';
import { FARM_ISLAND, FARM_PIER, FARM_PLAZA, FARM_TOWER, FARM_TOWER_YARD, FARM_TOWER_DOOR, FARM_SHOP, FARM_SHOP_YARD, FARM_SHOP_DOOR, FARMER_SPOT, onFarmIsland, onFarmRiver, isFarmSeaTile } from '../src/game/farmIsland.js';
import { islandPierLayout } from '../src/game/islandPier.js';
import { cabPlaces } from '../src/game/cabDestinations.js';
import { groundMasks, surfacePassable } from '../src/game/terrainSurface.js';

const m = new SeoulMap();
const at = (x, z) => { const [tx, tz] = m.t(x, z); return m.i(tx, tz); };
const { x, z, rx, rz } = FARM_ISLAND;

test('the legacy whole-island parcel code stays known for owners who bought it before V68', async () => {
  // V68 부터 섬 전체는 새로 팔지 않고, 이미 산 주민의 밭은 농장 빌딩 1번 자리에 보인다 (밭 8구역은 섬에서 사라짐)
  const { FARM_ISLAND_PARCEL_CODE } = await import('../src/game/farmIsland.js');
  assert.equal(FARM_ISLAND_PARCEL_CODE, 'FARMISLAND');
});

test('farm island sits in the southeast open sea, clear of Gangwon Island and the map edge', () => {
  assert.deepEqual({ x, z, rx, rz }, { x: 255, z: 60, rx: 30, rz: 27 });
  assert.ok(NX - HX - (x + rx) >= 6, 'east coast keeps open water at the map edge');
  assert.ok(NZ - HZ - (z + rz) >= 6, 'south coast keeps open water at the map edge');
  assert.ok((z - rz) - (GANGWON_ISLAND.z + GANGWON_ISLAND.rz) >= 12, 'a sea lane separates it from Gangwon Island');
  for (const [px, pz] of [[x, z], [x - rx + 1, z], [x, z + rz - 1]]) assert.equal(onGangwonIsland(px, pz), false);
});

test('every island tile off the river is land and the shore just outside stays open sea', () => {
  for (let pz = Math.floor(z - rz); pz <= z + rz; pz++) for (let px = Math.floor(x - rx); px <= x + rx; px++) {
    const cx = px + 0.5, cz = pz + 0.5, k = at(cx, cz);
    if (onFarmIsland(cx, cz) && !onFarmRiver(cx, cz)) { assert.notEqual(m.tile[k], T.WATER, `island ${cx},${cz}`); assert.equal(m.wk[k], WK.NONE); }
  }
  for (const [px, pz] of [[x, z - rz - 2], [x, z + rz + 2], [x - rx - 2, z], [x + rx + 2, z]]) {
    assert.equal(m.tile[at(px, pz)], T.WATER, `shore ${px},${pz}`);
    assert.equal(m.wk[at(px, pz)], WK.OUT);
  }
});

test('the plaza, the farm tower yard and the path from the pier are painted as laid out', () => {
  const px = (FARM_PLAZA.x0 + FARM_PLAZA.x1) / 2, pz = (FARM_PLAZA.z0 + FARM_PLAZA.z1) / 2;
  assert.equal(m.tile[at(px, pz)], T.PLAZA);
  assert.equal(m.zone[at(px, pz)], ZN.LANDMARK, 'no trees grow on the plaza');
  const { x0, x1, z0, z1 } = FARM_TOWER_YARD;
  for (const [cx, cz] of [[FARM_TOWER.x, FARM_TOWER.z], [x0 + 0.5, z0 + 0.5], [x1 - 0.5, z1 - 0.5]]) {
    assert.equal(m.tile[at(cx, cz)], T.PLAZA, `yard ${cx},${cz}`);
    assert.equal(m.zone[at(cx, cz)], ZN.LANDMARK, 'no trees grow around the tower');
  }
  for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
    assert.ok(Math.hypot((cx - x) / rx, (cz - z) / rz) < 0.85, 'the yard sits inside the sandy beach');
  }
  assert.ok(FARM_TOWER.x - FARM_TOWER.w / 2 > x0 && FARM_TOWER.x + FARM_TOWER.w / 2 < x1, 'tower fits the yard');
  assert.ok(FARM_TOWER.z - FARM_TOWER.d / 2 > z0 && FARM_TOWER.z + FARM_TOWER.d / 2 < z1);
  assert.ok(FARM_PLAZA.z1 <= z0, 'the plaza stays north of the tower yard');
  assert.equal(m.tile[at(x, z - rz + 4)], T.PATH, 'path leads in from the pier');
  for (let s = 0; s < 8; s++) assert.notEqual(m.tile[at(x + 9 + s, z + 6)], T.SOIL, 'no outdoor soil plots any more');
});

test('a player can walk from the pier landing through the plaza to the farm tower door', () => {
  const { land, stream } = groundMasks(m);
  const { land: [lx, lz] } = islandPierLayout(FARM_PIER);
  assert.equal(surfacePassable(m, land, stream, lx, lz, 0.3, false), true, 'pier landing');
  for (let pz = lz; pz <= FARM_TOWER_DOOR.z; pz += 1) assert.equal(surfacePassable(m, land, stream, x, pz, 0.3, false), true, `spine path at z ${pz}`);
  assert.equal(surfacePassable(m, land, stream, FARM_TOWER_DOOR.x, FARM_TOWER_DOOR.retZ, 0.3, false), true, 'standing spot outside the door');
  assert.ok(FARM_TOWER_DOOR.z < FARM_TOWER.z - FARM_TOWER.d / 2 && FARM_TOWER_DOOR.retZ < FARM_TOWER_DOOR.z, 'door spot is in front of the north wall');
  assert.equal(surfacePassable(m, land, stream, x, z - rz - 2, 0.3, false), false, 'the sea stays impassable on foot');
});

test('farm pier begins at the north shore while the visible taxi stays in place', () => {
  const edge = z - rz;
  const { shore, dir, mooredAt } = FARM_PIER;
  const { deckEnd, rect, boatAt, stand, land: landing } = islandPierLayout(FARM_PIER);
  assert.equal(dir, -1, 'the pier faces the sea to the north');
  assert.equal(shore, edge + 0.5, 'the deck begins on the last land tile');
  assert.deepEqual(rect, { x0: x - 0.85, x1: x + 0.85, z0: deckEnd, z1: edge + 1 });
  assert.ok(deckEnd < edge - 2, 'most of the deck projects over water');
  assert.ok(onFarmIsland(...landing) && stand[1] > deckEnd && stand[1] < edge);
  const { land: landMask, stream } = groundMasks(m);
  assert.equal(surfacePassable(m, landMask, stream, ...landing, 0.3, false), true, 'the island path reaches the deck');
  assert.equal(surfacePassable(m, landMask, stream, ...stand, 0.3, false, [rect]), true, 'the boarding spot stays walkable');
  assert.deepEqual(mooredAt, [x + 1.35, edge - 0.9], 'the visible taxi remains at its original position');
  assert.equal(m.tile[at(...mooredAt)], T.WATER);
  assert.equal(m.tile[at(...boatAt)], T.WATER, 'the boarding boat starts in open water');
});
test('a water taxi can sail from the river to the farm pier through the northeast lane', () => {
  const hanDeck = (k) => m.tile[k] === T.BRIDGE && m.bkind[k] === 1; // 배는 한강 다리 밑으로 지나감 (gangwonNav.boatWater 와 같게 · 천호대교가 북동 물길을 가로지름)
  const canSail = (k) => hanDeck(k) || (m.tile[k] === T.WATER && (m.wk[k] === WK.HAN || m.wk[k] === WK.STREAM || isNortheastSeaTile(m, k) || isFarmSeaTile(m, k)));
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
  // 섬 가운데 줄(z)에서 동글서울 동쪽 해안 바로 앞 바다부터 섬 서쪽 해안까지 막힌 칸이 없어야 함
  let px = W(75);
  while (m.wk[at(px, z)] !== WK.OUT) px += 1;
  for (; px < x - rx; px += 1) {
    const k = at(px, z);
    if (m.tile[k] === T.WATER) assert.equal(isFarmSeaTile(m, k) || isNortheastSeaTile(m, k), true, `sea ${px},${z}`);
  }
});

test('Gangwon pier begins at the south shore and extends into open water', () => {
  const { x, z, rz } = GANGWON_ISLAND, edge = z + rz;
  const { shore, dir } = GANGWON_PIER;
  const { deckEnd, rect, boatAt, stand, land } = islandPierLayout(GANGWON_PIER);
  assert.equal(dir, 1, 'the pier faces the sea to the south');
  assert.equal(shore, edge - 0.5, 'the deck begins on the last land tile');
  assert.deepEqual(rect, { x0: x - 0.85, x1: x + 0.85, z0: edge - 1, z1: deckEnd });
  assert.ok(deckEnd > edge + 2, 'most of the wooden deck projects over water');
  assert.ok(onGangwonIsland(...land) && stand[1] < deckEnd && stand[1] > edge);
  const { land: landMask, stream } = groundMasks(m);
  assert.equal(surfacePassable(m, landMask, stream, ...land, 0.3, false), true, 'the island path reaches the deck');
  assert.equal(surfacePassable(m, landMask, stream, ...stand, 0.3, false, [rect]), true, 'the boarding spot stays walkable');
  assert.deepEqual(GANGWON_PIER.mooredAt, [x + 1.35, edge + 0.9], 'the visible taxi remains at its original position');
  assert.equal(m.tile[at(...GANGWON_PIER.mooredAt)], T.WATER);
  assert.equal(m.tile[at(...boatAt)], T.WATER, 'the boarding boat still starts in open water');
});

test('regular taxi search includes the farm island and mainland piers', () => {
  const places = cabPlaces({
    landmarkPins: [{ name: '농장섬', x, z: z - 10 }, { name: '서울 은행', x: 0, z: 0 }],
    interactables: [], stations: [],
    piers: [{ name: '농장섬', land: islandPierLayout(FARM_PIER).land }, { name: '강동', land: GANGDONG_PIER_TARGET }],
  });
  assert.deepEqual(places.map((place) => place.name), ["농장섬","서울 은행","농장섬 선착장","강동 선착장"]);
});

test('the farm shop sits east of the entrance dirt road with its door facing the road', () => {
  const { land, stream } = groundMasks(m);
  const { x0, x1, z0, z1 } = FARM_SHOP_YARD;
  for (const [cx, cz] of [[FARM_SHOP.x, FARM_SHOP.z], [x0 + 0.5, z0 + 0.5], [x1 - 0.5, z1 - 0.5]]) {
    assert.equal(m.tile[at(cx, cz)], T.PLAZA, `shop yard ${cx},${cz}`);
    assert.equal(m.zone[at(cx, cz)], ZN.LANDMARK, 'no trees grow around the shop');
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) assert.ok(Math.hypot((FARM_SHOP.x + sx * FARM_SHOP.w / 2 - x) / rx, (FARM_SHOP.z + sz * FARM_SHOP.d / 2 - z) / rz) < 0.9, 'the shop sits inside the shore');
  for (const [cx, cz] of [[x0, z0], [x0, z1], [x1, z0], [x1, z1]]) assert.ok(onFarmIsland(cx, cz), 'the shop yard is island ground');
  assert.ok(FARM_SHOP.x - FARM_SHOP.w / 2 > x + 1.5 && FARM_SHOP_DOOR.x < FARM_SHOP.x - FARM_SHOP.w / 2 && FARM_SHOP_DOOR.retX < FARM_SHOP_DOOR.x, 'door on the road-facing (west) wall');
  assert.ok(FARM_SHOP_YARD.x0 > x + 1.5, 'the yard stays off the dirt road');
  assert.ok(FARM_SHOP.z + FARM_SHOP.d / 2 < FARM_PLAZA.z0, 'the shop stays north of the plaza (by the pier road)');
  for (const [px, pz] of [[FARM_SHOP_DOOR.x, FARM_SHOP_DOOR.z], [FARM_SHOP_DOOR.retX, FARM_SHOP_DOOR.z]]) assert.equal(surfacePassable(m, land, stream, px, pz, 0.3, false), true, 'door spots are walkable');
});

test('the farmer stands on the walkable plaza clear of the tower', () => {
  const { land, stream } = groundMasks(m);
  assert.equal(surfacePassable(m, land, stream, FARMER_SPOT.x, FARMER_SPOT.z, 0.3, false), true, 'farmer stands on walkable plaza');
  assert.equal(m.tile[at(FARMER_SPOT.x, FARMER_SPOT.z)], T.PLAZA);
  assert.ok(Math.hypot(FARMER_SPOT.x - FARM_TOWER_DOOR.x, FARMER_SPOT.z - FARM_TOWER_DOOR.z) > 4, 'talking to the farmer never grabs the tower door');
  assert.ok(Math.hypot(FARMER_SPOT.x - FARM_SHOP_DOOR.x, FARMER_SPOT.z - FARM_SHOP_DOOR.z) > 4, 'or the shop door');
});
