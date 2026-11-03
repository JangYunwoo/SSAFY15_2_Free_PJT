import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORLD_DECOR_CELL,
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
