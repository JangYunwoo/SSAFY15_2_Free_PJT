import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORLD_DECOR_CELL,
  WorldCellActivationIndex,
  worldCellBounds,
  worldCellEdgeDistance,
  worldCellKey,
} from '../src/game/worldCells.js';

test('world decorations share 48-unit cells, including negative coordinates', () => {
  assert.equal(WORLD_DECOR_CELL, 48);
  assert.equal(worldCellKey(47.9, 0), '0,0');
  assert.equal(worldCellKey(48, -0.1), '1,-1');
});

test('cell bounds preserve visibility based on nearest edge', () => {
  const bounds = worldCellBounds([{ x: 0, z: 0 }, { x: 48, z: 0 }]);
  assert.deepEqual(bounds.center, [24, 0]);
  assert.equal(bounds.radius, 24);
  assert.equal(worldCellEdgeDistance(40, bounds.radius), 16);
  assert.equal(worldCellEdgeDistance(10, bounds.radius), 0);
});

test('empty cell bounds remain safe', () => {
  assert.deepEqual(worldCellBounds([]), { center: [0, 0], radius: 0 });
});

test('activation index updates only nearby render cells and reports cells that left range', () => {
  const mesh = (x, z, far = 125, radius = 0) => ({ userData: { c: [x, z], far, radius } });
  const near = mesh(0, 0);
  const adjacent = mesh(WORLD_DECOR_CELL * 2, 0, 70);
  const distant = mesh(WORLD_DECOR_CELL * 10, 0);
  const index = new WorldCellActivationIndex();
  index.rebuild([near, adjacent, distant]);

  const first = index.select(0, 0);
  assert.equal(first.changed, true);
  assert.ok(first.active.includes(near));
  assert.ok(first.active.includes(adjacent));
  assert.ok(!first.active.includes(distant));
  assert.ok(first.inactive.includes(distant));

  const sameCell = index.select(WORLD_DECOR_CELL - 0.01, 0);
  assert.equal(sameCell.changed, false);
  assert.equal(sameCell.active, first.active);
  assert.equal(index.select(1, 1), sameCell, 'steady frames reuse the selection result');

  const moved = index.select(WORLD_DECOR_CELL * 10, 0);
  assert.ok(moved.active.includes(distant));
  assert.ok(moved.inactive.includes(near));
});

test('activation index refreshes the same cell when lookout range changes', () => {
  const nearby = { userData: { c: [0, 0] } };
  const lookoutOnly = { userData: { c: [WORLD_DECOR_CELL * 6, 0] } };
  const index = new WorldCellActivationIndex();
  index.rebuild([nearby, lookoutOnly]);

  assert.ok(!index.select(0, 0, 1).active.includes(lookoutOnly));
  const lookout = index.select(0, 0, 1.8);
  assert.equal(lookout.changed, true);
  assert.ok(lookout.active.includes(lookoutOnly));
});
