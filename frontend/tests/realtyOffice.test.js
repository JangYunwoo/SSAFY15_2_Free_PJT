import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, LANDMARKS, T, ZN } from '../src/game/seoulMap.js';
import { REALTY_OFFICE, REALTY_DOOR, REALTY_YARD } from '../src/game/realtyOfficeSite.js';
import { PROPERTY_LOTS, propertyLotBounds } from '../src/data/propertyLots.js';
import { RESIDENCES } from '../src/data/residences.js';
import { groundMasks, surfacePassable } from '../src/game/terrainSurface.js';

const m = new SeoulMap();
const at = (x, z) => { const [tx, tz] = m.t(x, z); return m.i(tx, tz); };
const { x, z, w, d } = REALTY_OFFICE;

test('the realty office stands on open grass clear of landmarks, property lots and residences', () => {
  for (let pz = z - d / 2 - 1; pz <= z + d / 2 + 2; pz += 0.5) for (let px = x - w / 2 - 1; px <= x + w / 2 + 1; px += 0.5) {
    const k = at(px, pz);
    assert.equal(m.tile[k], T.GRASS, `grass at ${px},${pz}`);
    assert.equal(m.zone[k], ZN.NONE, `no landmark/park/forest at ${px},${pz}`);
  }
  for (const L of LANDMARKS) assert.ok(Math.abs(L.x - x) > L.hw + w / 2 + 2 || Math.abs(L.z - z) > L.hd + d / 2 + 2, `clear of ${L.id}`);
  for (const lot of PROPERTY_LOTS) { const b = propertyLotBounds(lot); assert.ok(b.x1 < x - w / 2 - 2 || b.x0 > x + w / 2 + 2 || b.z1 < z - d / 2 - 2 || b.z0 > z + d / 2 + 2, `clear of ${lot.parcelCode}`); }
  for (const r of RESIDENCES) assert.ok(Math.hypot(r.x - x, r.z - z) > 10, `clear of ${r.code}`);
});

test('the door faces south toward a road a few steps away, and both door spots are walkable', () => {
  const { land, stream } = groundMasks(m);
  assert.ok(REALTY_DOOR.z > z + d / 2 && REALTY_DOOR.retZ > REALTY_DOOR.z);
  for (const pz of [REALTY_DOOR.z, REALTY_DOOR.retZ]) assert.equal(surfacePassable(m, land, stream, REALTY_DOOR.x, pz, 0.3, false), true);
  let road = Infinity;
  for (let pz = z - 12; pz <= z + 12; pz += 0.5) for (let px = x - 12; px <= x + 12; px += 0.5) if (m.tile[at(px, pz)] === T.ROAD) road = Math.min(road, Math.hypot(px - REALTY_DOOR.x, pz - REALTY_DOOR.retZ));
  assert.ok(road > 3 && road < 10, `road ${road.toFixed(1)} away: close to walk to, far from roadside decor`);
});

test('the front yard: flowering bushes on both sides, a gap in the front shrubs, stepping stones from the door to the road', () => {
  const { land, stream } = groundMasks(m), Y = REALTY_YARD;
  for (const side of [-1, 1]) {
    const row = Y.bushes.filter((b) => Math.sign(b.x) === side);
    assert.ok(row.length >= 3 && row.every((b) => Math.abs(b.x) > w / 2), `bushes beside the ${side < 0 ? 'west' : 'east'} wall`);
    assert.ok(Math.max(...row.map((b) => b.z + b.k)) >= Y.shrubZ - 0.55 * Y.shrubK - 0.2, 'side bushes reach the front shrub line (no empty corner)');
  }
  const gap = [Math.max(...Y.shrubs.filter(([, x1]) => x1 <= 0).map(([, x1]) => x1)), Math.min(...Y.shrubs.filter(([x0]) => x0 >= 0).map(([x0]) => x0))];
  for (const [sx, , r] of Y.stones) assert.ok(sx - r > gap[0] && sx + r < gap[1], 'stones pass through the shrub gap');
  const zs = Y.stones.map(([, sz]) => sz);
  assert.ok(zs[0] - (REALTY_DOOR.z - z) < 1.2, 'first stone right in front of the door');
  for (let i = 1; i < zs.length; i++) assert.ok(zs[i] - zs[i - 1] < 0.8, 'stones close enough to step on');
  assert.equal(m.tile[at(x, z + zs.at(-1) + 1)], T.ROAD, 'last stone sits just before the road');
  for (const [sx, sz] of Y.stones) {
    assert.equal(m.tile[at(x + sx, z + sz)], T.GRASS, `stone on grass at ${sz}`);
    assert.equal(surfacePassable(m, land, stream, x + sx, z + sz, 0.3, false), true);
    for (const b of Y.bushes) assert.ok(Math.hypot(b.x - sx, b.z - sz) > 1.2 * b.k + 0.3, 'no bush on the path');
  }
});
