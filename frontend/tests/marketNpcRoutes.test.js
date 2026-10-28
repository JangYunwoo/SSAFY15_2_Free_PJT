import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MarketNavigation } from '../src/game/marketNavigation.js';
import { MARKET_WALKER_ROUTES, MARKET_STATIONARY_NPCS, MARKET_VISITOR_ROUTES, advanceMarketWalker } from '../src/game/marketNpcRoutes.js';
import { MarketNpcVisitors, MARKET_CROWD_ROUTES, MARKET_CROWD_LOOKS } from '../src/game/marketNpcVisitors.js';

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

test('11 non-worker NPCs include two stationary tank viewers and five new visitors', () => {
  const navigation = new MarketNavigation();
  assert.equal(MARKET_VISITOR_ROUTES.length, 5);
  assert.equal(MARKET_CROWD_ROUTES.length, 11);
  assert.equal(MARKET_CROWD_LOOKS.length, 20);
  assert.equal(new Set(MARKET_CROWD_LOOKS.map((look) => JSON.stringify(look))).size, 20);
  assert.equal(MARKET_CROWD_ROUTES.filter(({ kind }) => kind === 'stationary').length, 2);
  assert.equal(3 + MARKET_CROWD_ROUTES.length, 14);
  assert.equal(new Set(MARKET_VISITOR_ROUTES.map(({ id }) => id)).size, 5);
  for (const { id, points, dwell, gap } of MARKET_VISITOR_ROUTES) {
    assert(points.length >= 2 && points.length <= 4, `${id} has two to four stops`);
    assert(dwell > 0 && gap > 0);
    for (let i = 0; i < points.length; i++) {
      const [x, z] = points[i];
      assert(navigation.canWalk(x, z), `${id} stop ${i} is walkable`);
      if (!i) continue;
      const [fromX, fromZ] = points[i - 1];
      const steps = Math.ceil(Math.hypot(x - fromX, z - fromZ) / 0.1);
      for (let step = 0; step <= steps; step++) {
        const ratio = step / steps;
        assert(navigation.canWalk(fromX + (x - fromX) * ratio, fromZ + (z - fromZ) * ratio),
          `${id} segment ${i - 1}-${i} avoids fixtures`);
      }
    }
  }
});

test('pooling reuses visitors through repeated exits instead of rebuilding avatars', () => {
  for (const pooled of [false, true]) {
    let created = 0, disposed = 0;
    const scene = { add(root) { root.parent = this; } };
    const visitors = new MarketNpcVisitors({ scene, navigation: new MarketNavigation(), pooled,
      createAvatar: () => {
        created++;
        const root = { visible: false, position: { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); } },
          rotation: { y: 0 }, removeFromParent() { this.parent = null; } };
        return { root, animate() {}, dispose() { disposed++; root.removeFromParent(); } };
      },
    });
    assert.equal(visitors.activeCount(), 7, 'four NPCs arrive separately after room load');
    for (let index = 0; index < 11; index++) visitors.enter(index);
    assert.equal(visitors.activeCount(), 11);
    visitors.setVisible(true);
    assert(visitors.slots.every(({ walker }) => walker.avatar.root.visible));
    for (let repeat = 0; repeat < 20; repeat++) for (let index = 0; index < 11; index++) visitors.recycle(index);
    assert.equal(visitors.activeCount(), 11);
    assert.equal(created, pooled ? 20 : 231);
    assert.equal(visitors.stats.reused, pooled ? 211 : 0, 'nine initially idle avatars enter before reuse begins');
    visitors.dispose();
    assert.equal(disposed, created);
  }
});

test('pooled visitors return as a different NPC without exceeding 20 avatars', () => {
  let nextId = 0;
  const scene = { add(root) { root.parent = this; } };
  const visitors = new MarketNpcVisitors({ scene, navigation: new MarketNavigation(), pooled: true,
    createAvatar: () => {
      const root = { visible: false, position: { set() {} }, rotation: { y: 0 }, removeFromParent() { this.parent = null; } };
      return { id: nextId++, root, animate() {}, dispose() { root.removeFromParent(); } };
    },
  });
  assert.equal(nextId, 20, 'all distinct looks are prepared once');
  for (let index = 0; index < visitors.slots.length; index++) visitors.enter(index);
  const firstIds = visitors.slots.map(({ walker }) => walker.avatar.id);
  assert.equal(new Set(firstIds).size, 11, 'active spots do not share one avatar');
  for (let repeat = 0; repeat < 40; repeat++) {
    for (let index = 0; index < visitors.slots.length; index++) {
      const previous = visitors.slots[index].walker.avatar.id;
      assert(visitors.recycle(index));
      assert.notEqual(visitors.slots[index].walker.avatar.id, previous, 'the same visitor must not immediately return to one spot');
    }
    assert.equal(new Set(visitors.slots.map(({ walker }) => walker.avatar.id)).size, 11);
  }
  assert.equal(nextId, 20, 'repeated arrivals must not construct more avatars');
  visitors.dispose();
});

test('crowd exits and returns one at a time while tank viewers stay at their spots', () => {
  const scene = { add(root) { root.parent = this; } };
  const crowd = new MarketNpcVisitors({ scene, navigation: new MarketNavigation(), pooled: true,
    createAvatar: () => {
      const root = { visible: false, position: { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); } },
        rotation: { y: 0 }, removeFromParent() { this.parent = null; } };
      return { root, animate(_dt, _t, options) { this.lastAnimation = options; }, dispose() { root.removeFromParent(); } };
    },
  });
  const retired = new Set(), returned = new Set();
  for (let frame = 0; frame < 600; frame++) {
    const before = crowd.slots.map(({ walker }) => Boolean(walker));
    crowd.update(0.1, frame * 0.1);
    const after = crowd.slots.map(({ walker }) => Boolean(walker));
    const changed = before.flatMap((wasActive, index) => wasActive === after[index] ? [] : [index]);
    assert(changed.length <= 1, 'multiple NPCs must not appear or disappear on one frame');
    for (const index of changed) {
      if (before[index]) retired.add(index);
      else if (retired.has(index)) returned.add(index);
    }
    for (const index of [4, 5]) {
      const { route, walker } = crowd.slots[index];
      if (!walker) continue;
      assert.deepEqual([walker.avatar.root.position.x, walker.avatar.root.position.z], [route.x, route.z]);
      assert.equal(walker.avatar.root.rotation.y, route.yaw);
      if (walker.avatar.lastAnimation && !changed.includes(index)) assert.equal(walker.avatar.lastAnimation.yaw, route.yaw);
    }
  }
  assert.equal(retired.size, 11);
  assert.equal(returned.size, 11);
  crowd.dispose();
});
