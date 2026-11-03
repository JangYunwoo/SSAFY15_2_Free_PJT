import test from 'node:test';
import assert from 'node:assert/strict';
import { findWalkingRoute, routeTo, smoothWalkingRoute, walkHeights, WALK_MAX_STEP } from '../src/game/navigation.js';
import { SeoulMap, NX, HX, HZ } from '../src/game/seoulMap.js';
import { groundMasks, surfacePassable } from '../src/game/terrainSurface.js';
import { bridgeDeckSpans, viaductLevels, alongOf } from '../src/game/bridgePiers.js';

// 길 안내가 높이를 따라감: 낮은 바닥에서 난간 너머 높은 상판으로 곧장 오르지 않고 비탈(계단)으로 돌아감
//  20×20 땅 · x > 2 는 높이 1.7 상판 · 그 사이 z > 6 띠(x 0 ~ 2)만 비탈
const OPEN = { width: 20, height: 20, step: 0.5, radius: 0.5 };
const walkAll = (x, z) => Math.abs(x) < 9.5 && Math.abs(z) < 9.5;
const deckY = (x, z) => (x > 2 ? 1.7 : z > 6 && x > 0 ? 1.7 * (x / 2) : 0);
const heightAt = (x, z) => deckY(x, z);
const maxJump = (path, h) => {
  let worst = 0, y = path[0].y ?? h(path[0].x, path[0].z, 0);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05);
    for (let k = 1; k <= n; k++) { const ny = h(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n, y); worst = Math.max(worst, Math.abs(ny - y)); y = ny; }
  }
  return worst;
};

test('without heights the route climbs straight up the wall; with heights it takes the ramp', () => {
  const start = { x: -3, z: 0 }, target = { x: 5, z: 0 };
  const flat = routeTo(walkAll, start, target, { ...OPEN, smooth: true });
  assert.ok(maxJump(flat, heightAt) > 1, 'a flat route steps over the wall');
  const path = routeTo(walkAll, start, target, { ...OPEN, smooth: true, heightAt });
  assert.ok(path, 'still finds a route');
  assert.ok(maxJump(path, heightAt) <= WALK_MAX_STEP / 2, `largest step ${maxJump(path, heightAt).toFixed(2)}`);
  assert.ok(path.some((p) => p.z > 6), 'goes round by the ramp');
  assert.ok(Math.abs(path.at(-1).y - 1.7) < 1e-6, 'ends on the deck height');
});

test('no ramp: the high deck is unreachable instead of a straight climb', () => {
  const wall = (x) => (x > 2 ? 1.7 : 0);
  assert.equal(findWalkingRoute(walkAll, { x: -3, z: 0 }, { x: 5, z: 0 }, { ...OPEN, heightAt: wall }), null);
  assert.equal(walkHeights(walkAll, wall, WALK_MAX_STEP, { x: 1, z: 0 }, 0, { x: 3, z: 0 }), null);
  assert.equal(walkHeights(walkAll, wall, WALK_MAX_STEP, { x: -1, z: 0 }, 0, { x: 1, z: 0 }), 0);
});

test('two levels on one spot: under a viaduct the route stays on the ground', () => {
  // x 0 ~ 4 위로 높이 1.7 고가 (밑은 땅 · 지금 높이 y 에 가까운 층) · 고가 끝 x 4 ~ 7 은 땅까지 비탈
  const level = (x, z, y) => {
    const v = x >= 0 && x < 4 && Math.abs(z) < 1 ? 1.7 : x >= 4 && x < 7 && Math.abs(z) < 1 ? 1.7 * (7 - x) / 3 : null;
    if (v === null) return 0;
    return v <= 0.6 || y > v / 2 ? v : 0;
  };
  const path = routeTo(walkAll, { x: 2, z: -5, y: 0 }, { x: 2, z: 5 }, { ...OPEN, smooth: true, heightAt: level });
  assert.ok(path.every((p) => p.y < 0.01), 'walks under the viaduct');
  assert.ok(maxJump(path, level) <= WALK_MAX_STEP / 2);
  const smooth = smoothWalkingRoute(path, walkAll, null, { heightAt: level });
  assert.ok(maxJump(smooth, level) <= WALK_MAX_STEP / 2);
});

// 실제 지도: 여의도한강공원 나무 데크(수상택시 선착장 앞) → 마포대교 상판. 공원 바닥에서 옆 상판 칸으로 곧장 오르지 않고
//  남쪽 강변도로 쪽 고가 비탈 발치로 돌아서 올라감 (QA: 길 안내가 난간 · 벽을 뚫고 위 도로로 감)
test('Yeouido park to the Mapo bridge deck goes up the ramp, not through the railing', () => {
  const map = new SeoulMap(), { land, stream } = groundMasks(map);
  const canWalk = (x, z) => surfacePassable(map, land, stream, x, z, 0.3, true, []);
  const { decks, heightAt: deckAt, isB } = bridgeDeckSpans(map);
  const groundY = (x, z) => { const tx = Math.floor(x + HX), tz = Math.floor(z + HZ); return isB(tx, tz) ? deckAt(tz * NX + tx, x, z) : 0; };
  const { levelY } = viaductLevels(decks, groundY);
  const mapo = decks.find((d) => d.name === '마포대교');
  const start = { x: -38.5, z: 61.5, y: 0 }, target = { x: mapo.cx, z: mapo.cz };
  assert.ok(maxJump(routeTo(canWalk, start, target, { smooth: true }), levelY) > 1, 'a flat route jumps onto the deck');
  const path = routeTo(canWalk, start, target, { smooth: true, heightAt: levelY });
  assert.ok(path, 'finds a walking route');
  assert.ok(maxJump(path, levelY) <= WALK_MAX_STEP, `largest step ${maxJump(path, levelY).toFixed(2)}`);
  assert.ok(Math.max(...path.map((p) => alongOf(mapo, p.x, p.z))) > mapo.h1 - 1.5, 'goes round by the foot of the ramp');
  assert.ok(Math.abs(path.at(-1).y - 1.7) < 0.01, 'arrives on the deck');
});
