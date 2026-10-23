import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, LANDMARKS, T, ZN } from '../src/game/seoulMap.js';
import { REALTY_OFFICE, REALTY_DOOR } from '../src/game/realtyOfficeSite.js';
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
