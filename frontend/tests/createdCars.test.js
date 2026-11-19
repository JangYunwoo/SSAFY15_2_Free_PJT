import test from 'node:test';
import assert from 'node:assert/strict';
import { CreatedCarPicker, PICK_ATTEMPTS } from '../src/game/createdCars.js';
import { seeded } from '../src/game/companionPlay.js';

const items = (n) => Array.from({ length: n }, (_, i) => ({ id: `L${i}`, vehicleAssetId: `A${i}`, name: `차${i}`, creatorNickname: `만든이${i}`, status: 'ACTIVE' }));
function picker({ list = items(6), detail = async (id) => ({ id, status: 'ACTIVE', drawnPreview: id.endsWith('1') ? { mesh: {}, look: {} } : null, previewUrl: 'u' }),
  build = async (d) => ({ model: d.id }), rng = seeded(1) } = {}) {
  let listed = 0;
  const p = new CreatedCarPicker({ list: async () => { listed++; return list; }, detail, build, rng });
  return { p, listed: () => listed };
}

test('picks a created car from the public listings (name and maker kept, model built)', async () => {
  const { p } = picker();
  const car = await p.pick();
  assert.match(car.listingId, /^L\d$/);
  assert.equal(car.name, `차${car.listingId.slice(1)}`);
  assert.equal(car.creator, `만든이${car.listingId.slice(1)}`);
  assert.deepEqual(car.model, { model: car.listingId });
});

test('several residents get different cars while there are enough candidates', async () => {
  const { p } = picker({ rng: seeded(5) });
  const busy = new Set();
  for (let i = 0; i < 6; i++) { const c = await p.pick(busy); assert.ok(!busy.has(c.listingId), 'no repeat'); busy.add(c.listingId); }
  assert.ok(await p.pick(busy), 'when all are busy it may share rather than fall back to the default car');
});

test('no candidates: null, never a default car reported as a created one', async () => {
  const { p } = picker({ list: [] });
  assert.equal(await p.pick(), null);
  assert.equal(await p.count(), 0);
});

test('removed, private, broken or unloadable cars are dropped and another is tried, a bounded number of times', async () => {
  let details = 0;
  const { p } = picker({
    list: items(10),
    detail: async (id) => { details++; if (id === 'L3') throw Object.assign(new Error('gone'), { status: 404 }); return { id, status: id === 'L4' ? 'SOLD' : 'ACTIVE' }; },
    build: async (d) => (d.id === 'L5' ? null : d.id === 'L6' ? Promise.reject(new Error('load')) : { m: d.id }),
    rng: () => 0.35, // always takes the item ~35% into the remaining pool
  });
  const car = await p.pick();
  assert.ok(car && !['L3', 'L4', 'L5', 'L6'].includes(car.listingId), `a working car: ${car?.listingId}`);
  assert.ok(details <= PICK_ATTEMPTS);
  const all = picker({ list: items(8), build: async () => null });
  assert.equal(await all.p.pick(), null, 'all broken → null after the attempt limit');
  assert.equal(await all.p.count(), 8 - PICK_ATTEMPTS, 'failed ones are not offered again');
});

test('the listing is fetched once and reused (not per frame / per pick)', async () => {
  const { p, listed } = picker();
  await Promise.all([p.pick(), p.pick(), p.pick()]);
  await p.pick();
  assert.equal(listed(), 1);
});

test('a listing that fails to load does not break the picker', async () => {
  const p = new CreatedCarPicker({ list: async () => { throw new Error('offline'); }, detail: async () => ({}), build: async () => ({}) });
  assert.equal(await p.pick(), null);
});
