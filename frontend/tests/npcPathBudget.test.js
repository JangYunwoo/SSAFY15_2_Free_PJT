// 주민 길찾기를 프레임마다 나눠 돌림 (계획표를 받은 직후 주민 여럿의 긴 길을 한꺼번에 찾느라 타이틀이 1.5초 멈추던 것)
//  navigation.routeSearch (나눠 돌리는 routeTo) · npcLife.NpcLife.path/advance (PATH_BUDGET_MS)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NpcLife, PATH_BUDGET_MS } from '../src/game/npcLife.js';
import { SeoulMap, nearLandmark } from '../src/game/seoulMap.js';
import { groundMasks, surfacePassable } from '../src/game/terrainSurface.js';
import { findWalkingRoute, nearestWalkable, routeSearch, routeTo, walkingRouteSearch } from '../src/game/navigation.js';

const map = new SeoulMap(), { land, stream } = groundMasks(map);
const canWalk = (x, z) => surfacePassable(map, land, stream, x, z, 0.3, false);
const at = (id) => { const [x, z] = nearLandmark(id, 0, 0); return nearestWalkable(canWalk, x, z, { maxRadius: 20 }); };

test('resumable search finds exactly the same island route, pausing along the way', () => {
  const a = at('gwanghwamun'), b = at('seoulforest');
  assert.ok(a && b);
  const steps = routeSearch(canWalk, a, b);
  let r, pauses = 0;
  while (!(r = steps.next()).done) pauses++;
  assert.ok(pauses > 10, `a long route pauses (${pauses})`);
  assert.deepEqual(r.value, routeTo(canWalk, a, b));
  const grid = walkingRouteSearch(canWalk, a, b);
  let g;
  do g = grid.next(); while (!g.done);
  assert.deepEqual(g.value, findWalkingRoute(canWalk, a, b));
});

// 가짜 시계: 길찾기 한 걸음(next)마다 1ms
function clocked(steps) {
  const clock = { t: 0, calls: 0 };
  const routeSearchFake = function* (cw, a, b) { for (let i = 0; i < steps; i++) { clock.calls++; clock.t += 1; yield; } clock.calls++; clock.t += 1; return [{ x: 5, z: -5 }, b]; };
  return { clock, routeSearchFake };
}
const SPOTS = { wall: { x: 0, z: 0 }, cat: { x: 10, z: -10 } };
const blocked = (x, z) => !(z > -6 && z < -4);
const PLAN = [{ start: 0, end: 1440, from: 'wall', at: 'cat', anim: 'idle' }];
const DAY = 10;
const msAt = (day, minute) => ((day * 1440 + minute - 420) / (10 / 7)) * 1000;
const flush = () => new Promise((r) => setTimeout(r, 0));

test('a long resident route is spread over frames: stands at the leg start while searching, then walks the real route', async () => {
  const { clock, routeSearchFake } = clocked(10);
  const l = new NpcLife({
    load: async (d) => ({ days: { [d]: { rangi: PLAN } } }), spot: (id) => SPOTS[id], canWalk: blocked,
    route: () => { throw new Error('the frame budget path never runs the whole search at once'); },
    routeSearch: routeSearchFake, speed: 2, now: () => msAt(DAY, 1), clock: () => clock.t,
  });
  l.pose('rangi'); await flush();
  const first = l.pose('rangi');
  assert.equal(first.pending, true);
  assert.equal(first.moving, false);
  assert.deepEqual([first.x, first.z], [SPOTS.wall.x, SPOTS.wall.z], 'waits at the leg start (not null → no extra walk-home search)');
  assert.ok(clock.calls <= PATH_BUDGET_MS + 1, `one frame spends about PATH_BUDGET_MS (${clock.calls} steps)`);
  // 같은 프레임 안에서 다시 불러도 시간을 더 쓰지 않음
  const before = clock.calls;
  assert.equal(l.pose('rangi').pending, true);
  assert.equal(clock.calls, before);
  let frames = 1, p;
  do { clock.t += 16; frames++; p = l.pose('rangi'); } while (p.pending && frames < 20);
  assert.ok(!p.pending && frames > 2, `finished over ${frames} frames`);
  assert.deepEqual(l.path('wall', 'cat'), [SPOTS.wall, { x: 5, z: -5 }, SPOTS.cat]);
  assert.equal(l.searches.size, 0);
});

test('residents share one frame budget', async () => {
  const { clock, routeSearchFake } = clocked(10);
  const spots = { ...SPOTS, dog: { x: -10, z: -10 } };
  const plan2 = [{ start: 0, end: 1440, from: 'wall', at: 'dog', anim: 'idle' }];
  const l = new NpcLife({
    load: async (d) => ({ days: { [d]: { rangi: PLAN, bori: plan2 } } }), spot: (id) => spots[id], canWalk: blocked,
    route: () => null, routeSearch: routeSearchFake, speed: 2, now: () => msAt(DAY, 1), clock: () => clock.t,
  });
  l.pose('rangi'); await flush();
  l.pose('rangi'); l.pose('bori');
  assert.ok(clock.calls <= PATH_BUDGET_MS + 1, `two residents in one frame: ${clock.calls} steps`);
  assert.equal(l.pose('bori').pending, true);
});

test('engine hands the resumable search to resident life', () => {
  const src = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(src, /route: routeTo, routeSearch,/);
});
