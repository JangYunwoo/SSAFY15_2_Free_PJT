import test from 'node:test';
import assert from 'node:assert/strict';
import { canTradeHere } from '../src/game/marketShop.js';
import { loadMarketView } from '../src/api/marketView.js';

test('trade access requires the matching shop interior, including direct engine calls', () => {
  for (const [kind, shop] of [['car', 'cardealer'], ['furniture', 'furniture'], ['top', 'boutique']]) {
    assert.equal(canTradeHere('interior', shop, kind), true);
    for (const mode of ['world', 'title', 'make', 'mini']) assert.equal(canTradeHere(mode, shop, kind), false);
    for (const other of ['home', 'wardrobe', 'clinic', 'cardealer', 'furniture', 'boutique'].filter((s) => s !== shop)) assert.equal(canTradeHere('interior', other, kind), false);
  }
  assert.equal(canTradeHere('interior', 'home', 'unknown'), false);
});

test('browse and buy remain available when the separate earnings API is unavailable', async () => {
  const seen = [];
  const client = Object.fromEntries(['templates', 'wallet', 'read', 'earnings', 'sales', 'purchases', 'designs', 'licenses', 'targets', 'listings'].map((key) => [key, async () => {
    seen.push(key); if (key === 'earnings') throw new Error('earnings offline');
    return key === 'listings' ? { items: [{ id: 'chair' }], nextCursor: null } : [];
  }]));
  const view = await loadMarketView(client, 'market', { category: 'FURNITURE' });
  assert.equal(view.listed.items[0].id, 'chair');
  assert.equal(seen.includes('earnings'), false); assert.equal(seen.includes('designs'), false);
  await assert.rejects(loadMarketView(client, 'earn', {}), /earnings offline/);
});
