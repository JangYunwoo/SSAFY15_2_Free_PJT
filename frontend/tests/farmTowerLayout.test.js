import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOT_SITES, LOT_W, LOT_D, LOTS_PER_FLOOR, LOT_CELL_COLS, LOT_CELL_ROWS, lotCell, floorOf, indexOnFloor, towerElevatorFloors } from '../src/game/farmTowerLayout.js';
import { FARM_RULES } from '../src/data/catalog.js';

const HALF = { x: 4.6, z: 3.6 }; // interior.js HOME_HALF
const WALK = { x: HALF.x - 0.35, z0: -HALF.z + 0.35 };

test('lot numbers map to floors and seats exactly like the server (CropCatalog.FarmRules)', () => {
  assert.equal(LOTS_PER_FLOOR, FARM_RULES.lotsPerFloor);
  assert.equal(LOTS_PER_FLOOR, LOT_SITES.length, 'one seat per lot on a floor');
  assert.deepEqual([1, 4, 5, 8, 9, 12, 13].map(floorOf), [1, 1, 2, 2, 3, 3, 4]);
  assert.deepEqual([1, 2, 3, 4, 5, 10].map(indexOnFloor), [1, 2, 3, 4, 1, 2]);
  assert.equal(LOT_CELL_COLS * LOT_CELL_ROWS, FARM_RULES.maxPlots, 'a lot has room for every expandable cell');
});

test('four lots fit the room without overlapping, the elevator or the front exit', () => {
  for (const s of LOT_SITES) {
    assert.ok(s.x - LOT_W / 2 >= -WALK.x && s.x + LOT_W / 2 <= 3.0, `lot ${s.index} leaves the right wall clear for the elevator`);
    assert.ok(s.z - LOT_D / 2 >= WALK.z0 - 0.1 && s.z + LOT_D / 2 <= 2.2, `lot ${s.index} leaves the front walkway clear`);
  }
  for (let i = 0; i < LOT_SITES.length; i++) for (let j = i + 1; j < LOT_SITES.length; j++) {
    const a = LOT_SITES[i], b = LOT_SITES[j];
    assert.ok(Math.abs(a.x - b.x) >= LOT_W + 0.2 || Math.abs(a.z - b.z) >= LOT_D + 0.2, `lots ${a.index} and ${b.index} keep an aisle`);
  }
});

test('twelve cells per lot sit inside it, never overlap, and the first row faces the camera', () => {
  for (const s of LOT_SITES) {
    const cells = Array.from({ length: 12 }, (_, slot) => lotCell(s.index, slot));
    for (const c of cells) assert.ok(Math.abs(c.x - s.x) < LOT_W / 2 && Math.abs(c.z - s.z) < LOT_D / 2, `lot ${s.index} cell inside`);
    assert.equal(new Set(cells.map((c) => `${c.x.toFixed(2)},${c.z.toFixed(2)}`)).size, 12);
    assert.ok(cells[0].z > cells[8].z, 'row 0 is the front row');
  }
  assert.equal(lotCell(0, 0), null);
  assert.equal(lotCell(5, 0), null);
  assert.equal(lotCell(1, 12), null);
});

test('elevator buttons list every floor top-down and mark the floors with my lots', () => {
  assert.deepEqual(towerElevatorFloors(3, [2, 9]), [
    { floor: 3, note: '🌱 내 텃밭' }, { floor: 2, note: '' }, { floor: 1, note: '🌱 내 텃밭' },
  ]);
  assert.deepEqual(towerElevatorFloors(0), [{ floor: 1, note: '입구' }]);
});
