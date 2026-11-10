import test from 'node:test';
import assert from 'node:assert/strict';
import { licenseCurbTiles, curbTilePositions } from '../src/game/licenseCurbTiles.js';
import { COURSE, pointWidth } from '../src/game/licenseYard.js';

const close = (a, b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-7, `${a} joins ${b}`);

test('inside and outside curb tiles follow their own arc lengths with shared corners and alternating colors', () => {
  const lengths = [];
  for (const side of [-1, 1]) {
    const tiles = licenseCurbTiles(COURSE, { side, widthAt: pointWidth });
    assert.ok(tiles.length > 100);
    const bands = new Map();
    for (const [i, tile] of tiles.entries()) {
      assert.ok(tile.length > 0 && tile.length < 0.46);
      assert.ok(tile.corners.flat().every(Number.isFinite));
      bands.set(tile.index, (bands.get(tile.index) || 0) + tile.length);
      const previous = tiles[(i + tiles.length - 1) % tiles.length];
      close(previous.corners[3], tile.corners[0]);
      close(previous.corners[2], tile.corners[1]);
      if (previous.index !== tile.index) assert.notEqual(previous.index % 2, tile.index % 2);
    }
    const sizes = [...bands.values()];
    assert.ok(Math.max(...sizes) - Math.min(...sizes) < 1e-7, 'tile lengths remain uniform through bends and the loop seam');
    lengths.push(sizes.reduce((sum, n) => sum + n, 0));
  }
  assert.ok(Math.abs(lengths[0] - lengths[1]) > 1, 'the inner and outer edges have different lengths');
});

test('junction openings remain empty instead of bridging curb tiles across them', () => {
  const points = [[0, 0], [0, 1], [0, 2], [0, 3]];
  const options = { side: 1, widthAt: () => 2, skip: i => i === 1 };
  const tiles = licenseCurbTiles(points, options);
  assert.ok(tiles.length > 0);
  assert.ok(tiles.every(tile => tile.corners.every(([, z]) => z >= 2)));
  assert.deepEqual(licenseCurbTiles(points, { ...options, skip: () => true }), []);
});

test('empty or zero-length paths produce no tiles and invalid tile lengths are rejected', () => {
  const options = { side: -1, widthAt: () => 2 };
  assert.deepEqual(licenseCurbTiles([], options), []);
  assert.deepEqual(licenseCurbTiles([[0, 0], [0, 0]], options), []);
  assert.throws(() => licenseCurbTiles([[0, 0], [0, 1]], { ...options, tileLength: 0 }), RangeError);
});

test('top faces remain visible from above for either polygon winding, including S-bends', () => {
  const square = [[0, 0], [0, 1], [1, 1], [1, 0]];
  const actual = [-1, 1].flatMap(side => licenseCurbTiles(COURSE, { side, widthAt: pointWidth }).map(tile => tile.corners));
  for (const outline of [square, [...square].reverse(), ...actual]) {
    const positions = curbTilePositions(outline);
    assert.equal(positions.length, 36 * 3);
    for (let start = 0; start < 18; start += 9) {
      const ax = positions[start + 3] - positions[start], az = positions[start + 5] - positions[start + 2];
      const bx = positions[start + 6] - positions[start], bz = positions[start + 8] - positions[start + 2];
      assert.ok(az * bx - ax * bz >= -1e-9, 'top triangle normal points upward');
    }
  }
});
