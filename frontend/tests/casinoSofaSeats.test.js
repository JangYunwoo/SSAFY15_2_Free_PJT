import assert from 'node:assert/strict';
import { test } from 'node:test';
import { casinoSofaSeats, sofaSeatAvailable, sofaStandSpot } from '../src/game/casinoSofaSeats.js';
import { CASINO_DESIGN_LOUNGE, DECO_LOUNGE_SHIFT_X } from '../src/game/casinoDesign.js';
import { casinoColliderDistance } from '../src/game/casinoInterior.js';

test('sofa spots follow the six cushions and the shifted deco lounge', () => {
  const palace = casinoSofaSeats('palace'), deco = casinoSofaSeats('deco');
  assert.equal(deco.length, 6);
  assert.equal(new Set(deco.map(spot => spot.id)).size, 6);
  assert.deepEqual(casinoSofaSeats('salon'), palace);
  assert.deepEqual(casinoSofaSeats(null), []);
  assert.deepEqual(casinoSofaSeats('unknown'), []);
  deco.forEach((spot, index) => {
    assert.ok(Math.abs(spot.seat.x - palace[index].seat.x - DECO_LOUNGE_SHIFT_X) < 1e-8);
    assert.equal(spot.seat.seatTop, .695);
    assert.equal(palace[index].seat.seatTop, .775);
    assert.equal(spot.seat.yaw, index < 3 ? Math.PI : 0);
  });
});

test('all sofa approaches stay outside furniture including the middle coffee table pinch', () => {
  for (const design of ['palace', 'salon', 'deco']) {
    const shift = design === 'deco' ? DECO_LOUNGE_SHIFT_X : 0;
    const furniture = CASINO_DESIGN_LOUNGE.map(collider => collider.shape === 'circle'
      ? { ...collider, x: collider.x + shift }
      : { ...collider, x0: collider.x0 + shift, x1: collider.x1 + shift });
    for (const spot of casinoSofaSeats(design)) {
      assert.ok(furniture.every(collider => casinoColliderDistance(collider, spot.x, spot.z) >= .35), `${design} ${spot.id} approach is walkable`);
      assert.ok(furniture.some(collider => casinoColliderDistance(collider, spot.seat.x, spot.seat.z) === 0), 'sitting point stays on the sofa');
      assert.deepEqual(spot.seat.front, [spot.x, spot.z]);
    }
  }
});

test('occupied cushions cannot be selected but distant residents do not block sitting', () => {
  const seat = casinoSofaSeats('deco')[0].seat;
  assert.equal(sofaSeatAvailable(seat), true);
  assert.equal(sofaSeatAvailable(seat, [[seat.x, seat.z]]), false);
  assert.equal(sofaSeatAvailable(seat, [[seat.x + 1, seat.z]]), true);
});

test('standing prefers the saved position and falls back to the clear sofa approach', () => {
  const seat = casinoSofaSeats('deco')[1].seat, saved = [0, 12];
  assert.deepEqual(sofaStandSpot(seat, saved, () => true), saved);
  assert.deepEqual(sofaStandSpot(seat, saved, (x, z) => x !== saved[0] || z !== saved[1]), seat.front);
  assert.deepEqual(sofaStandSpot(seat, saved, () => true, [saved]), seat.front);
  assert.deepEqual(sofaStandSpot(seat, null, () => true), seat.front);
});

test('standing never returns a blocked fallback or an occupied exit', () => {
  const seat = casinoSofaSeats('deco')[1].seat;
  assert.equal(sofaStandSpot(seat, null, () => false), null);
  assert.equal(sofaStandSpot(seat, null, (x, z) => x === seat.front[0] && z === seat.front[1], [seat.front]), null);
});
