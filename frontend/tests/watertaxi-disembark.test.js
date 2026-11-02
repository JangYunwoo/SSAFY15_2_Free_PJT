import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

// Exercise the actual method without importing the renderer's Vite-only world assets.
// @covers frontend/src/game/watertaxi.js
const source = readFileSync(new URL('../src/game/watertaxi.js', import.meta.url), 'utf8');
const method = source.slice(source.indexOf('  nearPier() {'), source.indexOf('  leave(pier) {'));
const Taxi = vm.runInNewContext(`(class { ${method} })`);
const pier = (name, x, z) => ({ name, boatAt: [x, z] });
function nearest(piers, x = 0, z = 0) {
  const taxi = new Taxi();
  taxi.world = { piers };
  taxi.pos = { x, z };
  return taxi.nearPier();
}

test('disembarking accepts slightly distant approaches from every side of the pier', () => {
  const dock = pier('선착장', 10, 20);
  for (const [dx, dz] of [[4.4, 0], [-4.4, 0], [0, 4.4], [0, -4.4], [3, 3]]) {
    assert.equal(nearest([dock], 10 + dx, 20 + dz), dock);
  }
});

test('distant piers remain unavailable, including outside the circular diagonal boundary', () => {
  const dock = pier('선착장', 0, 0);
  assert.equal(nearest([dock], 4.51, 0), null);
  assert.equal(nearest([dock], 3.3, 3.3), null);
  assert.equal(nearest([]), null);
});

test('overlapping disembark ranges still select the closest pier regardless of list order', () => {
  const farther = pier('먼 선착장', 4, 0), closer = pier('가까운 선착장', 0, 2);
  assert.equal(nearest([farther, closer]), closer);
  assert.equal(nearest([closer, farther]), closer);
});
