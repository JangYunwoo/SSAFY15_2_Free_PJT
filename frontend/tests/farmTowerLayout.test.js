import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOT_SITES, LOT_W, LOT_D, LOT_GAP, LOTS_PER_FLOOR, LOT_CELL_COLS, LOT_CELL_ROWS, TERRACE, ELEVATOR, EXIT_GATE, lotCell, floorOf, indexOnFloor, towerElevatorFloors } from '../src/game/farmTowerLayout.js';
import { FARM_RULES } from '../src/data/catalog.js';

const inside = (r, x, z) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;

test('lot numbers map to floors and seats exactly like the server (CropCatalog.FarmRules)', () => {
  assert.equal(LOTS_PER_FLOOR, FARM_RULES.lotsPerFloor);
  assert.equal(LOTS_PER_FLOOR, 16);
  assert.equal(LOT_SITES.length, LOTS_PER_FLOOR, 'one seat per lot on a floor');
  assert.deepEqual([1, 16, 17, 32, 33].map(floorOf), [1, 1, 2, 2, 3]);
  assert.deepEqual([1, 16, 17, 34].map(indexOnFloor), [1, 16, 1, 2]);
  assert.equal(LOT_CELL_COLS * LOT_CELL_ROWS, FARM_RULES.maxPlots, 'a lot has room for every expandable cell');
});

test('sixteen lots sit on the terrace with a walkable path between every pair', () => {
  for (const s of LOT_SITES) {
    assert.ok(s.x - LOT_W / 2 > TERRACE.x0 + 1 && s.x + LOT_W / 2 < TERRACE.x1 - 1, `lot ${s.index} inside the terrace (x)`);
    assert.ok(s.z - LOT_D / 2 > ELEVATOR.spot.z + 0.5 && s.z + LOT_D / 2 < EXIT_GATE.spawn.z - 0.5, `lot ${s.index} clear of the elevator and the gate`);
  }
  for (let i = 0; i < LOT_SITES.length; i++) for (let j = i + 1; j < LOT_SITES.length; j++) {
    const a = LOT_SITES[i], b = LOT_SITES[j];
    assert.ok(Math.abs(a.x - b.x) >= LOT_W + LOT_GAP - 1e-9 || Math.abs(a.z - b.z) >= LOT_D + LOT_GAP - 1e-9, `lots ${a.index} and ${b.index} keep a path`);
  }
  assert.ok(LOT_SITES[0].z < LOT_SITES[15].z && LOT_SITES[0].x < LOT_SITES[3].x, 'seat 1 is next to the elevator (north-west), seats run west to east');
});

test('the elevator door spot, the exit gate and the arrival spot are on the walkable terrace', () => {
  for (const [name, p] of [['elevator', ELEVATOR.spot], ['gate', EXIT_GATE], ['spawn', EXIT_GATE.spawn]]) {
    assert.ok(inside(TERRACE, p.x, p.z), `${name} on the terrace`);
    assert.ok(!inside(ELEVATOR, p.x, p.z), `${name} outside the elevator block`);
  }
  assert.ok(ELEVATOR.spot.z - ELEVATOR.z1 < 1.4, 'E reaches the elevator door from its spot');
});

test('every expandable cell of a lot sits inside it, never overlaps, and the first row faces the camera', () => {
  for (const s of LOT_SITES) {
    const cells = Array.from({ length: FARM_RULES.maxPlots }, (_, slot) => lotCell(s.index, slot));
    for (const c of cells) assert.ok(Math.abs(c.x - s.x) < LOT_W / 2 && Math.abs(c.z - s.z) < LOT_D / 2, `lot ${s.index} cell inside`);
    assert.equal(new Set(cells.map((c) => `${c.x.toFixed(2)},${c.z.toFixed(2)}`)).size, FARM_RULES.maxPlots);
    assert.ok(cells[0].z > cells[8].z, 'row 0 is the front (south) row');
  }
  assert.equal(lotCell(0, 0), null);
  assert.equal(lotCell(17, 0), null);
  assert.equal(lotCell(1, FARM_RULES.maxPlots), null);
});

test('elevator buttons list every floor top-down and mark the floors with my lots', () => {
  assert.deepEqual(towerElevatorFloors(3, [2, 40]), [
    { floor: 3, note: '🌱 내 텃밭' }, { floor: 2, note: '' }, { floor: 1, note: '🌱 내 텃밭' },
  ]);
  assert.deepEqual(towerElevatorFloors(0), [{ floor: 1, note: '입구' }]);
});
