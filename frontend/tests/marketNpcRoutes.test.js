import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MarketNavigation } from '../src/game/marketNavigation.js';
import { MARKET_WALKER_ROUTES, MARKET_STATIONARY_NPCS, advanceMarketWalker } from '../src/game/marketNpcRoutes.js';

test('four market walkers use distinct clear routes with two to four stops', () => {
  const navigation = new MarketNavigation();
  assert.equal(MARKET_WALKER_ROUTES.length, 4);
  assert.equal(new Set(MARKET_WALKER_ROUTES.map(({ id }) => id)).size, 4);
  assert.equal(new Set(MARKET_WALKER_ROUTES.map(({ points }) => JSON.stringify(points))).size, 4);
  assert.deepEqual(MARKET_WALKER_ROUTES.map(({ points }) => points.length), [3, 2, 4, 3]);
  const routeLengths = MARKET_WALKER_ROUTES.map(({ points }) => points.slice(1).reduce((length, [x, z], i) =>
    length + Math.hypot(x - points[i][0], z - points[i][1]), 0));
  assert(Math.max(...routeLengths) - Math.min(...routeLengths) > 2, 'walk distances vary by NPC');
  for (const { id, points } of MARKET_WALKER_ROUTES) {
    assert(points.length >= 2 && points.length <= 4, `${id} has two to four stops`);
    for (let i = 0; i < points.length; i++) {
      const [x, z] = points[i];
      assert(navigation.canWalk(x, z), `${id} stop ${i} is walkable`);
      if (!i) continue;
      const [fromX, fromZ] = points[i - 1];
      const steps = Math.ceil(Math.hypot(x - fromX, z - fromZ) / 0.1);
      for (let step = 0; step <= steps; step++) {
        const ratio = step / steps;
        assert(navigation.canWalk(fromX + (x - fromX) * ratio, fromZ + (z - fromZ) * ratio),
          `${id} segment ${i - 1}-${i} avoids counters and tanks`);
      }
    }
  }
});

test('two stationary market NPCs stand beside the tanks on walkable floor', () => {
  const navigation = new MarketNavigation();
  assert.deepEqual(MARKET_STATIONARY_NPCS.map(({ id }) => id), ['tank-front', 'tank-side']);
  for (const { id, x, z } of MARKET_STATIONARY_NPCS) {
    assert(navigation.canWalk(x, z), `${id} stands on walkable floor`);
  }
});

test('market walkers turn around at route ends and stay on walkable floor', () => {
  const navigation = new MarketNavigation();
  for (const route of MARKET_WALKER_ROUTES) {
    const [x, z] = route.points[0];
    const avatar = { root: { position: { x, y: 0, z, set(nx, ny, nz) { this.x = nx; this.y = ny; this.z = nz; } },
      rotation: { y: 0 } }, animate() {} };
    const walker = { avatar, route, target: 1, direction: 1, wait: 0 };
    let reversed = false;
    for (let i = 0; i < 1800; i++) {
      advanceMarketWalker(walker, 0.1, i * 0.1, navigation);
      assert(navigation.canWalk(avatar.root.position.x, avatar.root.position.z), `${route.id} left walkable floor`);
      if (walker.direction === -1) reversed = true;
    }
    assert(reversed, `${route.id} reached its final stop and reversed`);
  }
});
