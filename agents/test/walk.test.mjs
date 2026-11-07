// node --test agents/test/walk.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCards } from '../card.mjs';
import { CAR_SPEED, PLAYER_RUN_SPEED, PLAYER_WALK_SPEED, WalkGrid, Wanderer, idleHabits, pathLength, walkHabits } from '../walk.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const cards = loadCards(join(ROOT, 'cards'));

// 고정 난수 (같은 시험이 늘 같게)
function seeded(seed) {
  let h = seed >>> 0 || 1;
  return () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; };
}

test('걷기 지도: 칸이 충분하고 가 볼 곳이 모두 걸을 수 있는 칸', () => {
  assert.ok(grid.cellList.length > 3000);
  assert.ok(grid.spots.length >= 10);
  for (const s of grid.spots) assert.ok(grid.canWalk(s.x, s.z), s.id);
});

test('길 찾기: 명소끼리 이어지고, 길의 모든 구간이 걷기 칸 위', () => {
  const a = grid.spots.find((s) => s.id === 'gyeongbok') ?? grid.spots[0];
  const b = grid.spots.find((s) => s.id === 'coex') ?? grid.spots.at(-1);
  const path = grid.route(a, b);
  assert.ok(path && path.length >= 2, '길이 있어야 함');
  for (let i = 1; i < path.length; i++) assert.ok(grid.clear(path[i - 1], path[i]), `구간 ${i}`);
  assert.ok(pathLength(path) >= Math.hypot(b.x - a.x, b.z - a.z) - 1e-6);
});

test('걸을 수 없는 곳으로는 길이 없음', () => {
  const water = { x: 0.5, z: 0.5 }; // 한강 한가운데
  assert.equal(grid.canWalk(water.x, water.z), false);
  assert.equal(grid.route(grid.spots[0], water), null);
});

for (const card of cards) {
  test(`${card.nickname}: 30분 돌아다녀도 걷기 칸 밖으로 안 나가고, 사람보다 빠르지 않음`, () => {
    const w = new Wanderer(grid, card, { rng: seeded(card.loginId.length * 7919) });
    assert.ok(grid.canWalk(w.x, w.z), '처음 자리가 걷기 칸');
    let prev = { x: w.x, z: w.z }, walkTicks = 0, idleTicks = 0, trips = 0, wasWalking = false;
    for (let t = 0; t < 30 * 60 * 10; t++) {
      const p = w.step(0.1);
      assert.ok(grid.canWalk(p.x, p.z), `칸 밖 (${p.x}, ${p.z}) t=${t}`);
      const v = Math.hypot(p.x - prev.x, p.z - prev.z) / 0.1;
      assert.ok(v <= (p.car ? CAR_SPEED : p.a === 'run' ? PLAYER_RUN_SPEED : PLAYER_WALK_SPEED) + 0.2, `${p.a} 인데 너무 빠름 ${v.toFixed(2)}`);
      if (p.a === 'walk' || p.a === 'run' || p.car) { walkTicks++; if (!wasWalking) trips++; wasWalking = true; } else { idleTicks++; wasWalking = false; }
      assert.ok(Number.isFinite(p.y) && Number.isFinite(p.yaw));
      prev = p;
    }
    assert.ok(trips >= 3, `30분에 3번 이상 걸어야 함 (${trips})`);
    assert.ok(idleTicks > 0 && walkTicks > 0);
  });
}

test('성격: 수다쟁이가 더 짧게 쉬고 더 멀리 감', () => {
  const chatty = walkHabits({ talk: 90 }), quiet = walkHabits({ talk: 10 });
  assert.ok(chatty.restMax < quiet.restMax);
  assert.ok(chatty.runChance > quiet.runChance);
  const ic = idleHabits({ talk: 90 }), iq = idleHabits({ talk: 10 });
  assert.ok(ic.acceptDelayMin[1] < iq.acceptDelayMin[1], '수다쟁이가 친구 수락이 빠름');
  assert.ok(ic.awayForMin[1] < iq.awayForMin[1], '과묵할수록 자리 비움이 김');
});

test('같은 성격이라도 매번 다른 길 (난수가 다르면 첫 목적지가 다름)', () => {
  const card = cards[0];
  const dests = new Set();
  for (let s = 1; s <= 6; s++) {
    const w = new Wanderer(grid, card, { rng: seeded(s * 104729) });
    for (let t = 0; t < 600 * 10 && !w.path; t++) w.step(0.1);
    if (w.path) dests.add(`${w.path.at(-1).x.toFixed(1)},${w.path.at(-1).z.toFixed(1)}`);
  }
  assert.ok(dests.size >= 3, `목적지 종류 ${dests.size}`);
});

test('유저와 같은 빠르기: 자동 걷기 4.5 · 달리기 7.2', () => {
  assert.equal(PLAYER_WALK_SPEED, 4.5);
  assert.ok(Math.abs(PLAYER_RUN_SPEED - 7.2) < 1e-9);
});

test('대부분 명소 앞으로 가고, 도착하면 건물 쪽을 봄', () => {
  const card = cards[0];
  let spotTrips = 0, trips = 0, faced = 0;
  for (let s = 1; s <= 40; s++) {
    const w = new Wanderer(grid, card, { rng: seeded(s * 7727) });
    for (let t = 0; t < 600 * 10 && !w.path; t++) w.step(0.1);
    if (!w.path) continue;
    trips++;
    if (!grid.spots.some((p) => p.id === w.destination)) continue;
    spotTrips++;
    const look = w.lookAt;
    for (let t = 0; t < 3000 * 10 && w.path; t++) w.step(0.1);
    if (!w.path && look) {
      const want = Math.atan2(look.x - w.x, look.z - w.z);
      assert.ok(Math.abs(Math.atan2(Math.sin(w.yaw - want), Math.cos(w.yaw - want))) < 0.05, '건물 쪽을 봄');
      faced++;
    }
  }
  assert.ok(trips >= 30);
  assert.ok(spotTrips / trips >= 0.6, `명소로 간 비율 ${spotTrips}/${trips}`);
  assert.ok(faced >= 10);
});

test('14단계: 서 있을 때 아무 이유 없이 고개를 돌리지 않는다', () => {
  const w = new Wanderer(grid, { spot: { x: 6, z: 4 } }, { rng: Math.random });
  w.autopilot = false;
  w.rest = Infinity;
  const yaw = w.yaw;
  for (let k = 0; k < 600; k++) w.step(0.1);
  assert.equal(w.yaw, yaw);
});
