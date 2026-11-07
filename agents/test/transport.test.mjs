// node --test agents/test/transport.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCards } from '../card.mjs';
import { CAR_SPEED, PLAYER_RUN_SPEED, PLAYER_WALK_SPEED, PARK_BEFORE_M, WalkGrid, Wanderer } from '../walk.mjs';
import { planTrip, nearestStation, CAR_MIN, SUBWAY_MIN } from '../transport.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const cards = loadCards(join(ROOT, 'cards'));
const stations = [
  { id: 'a', name: 'A', x: 0, z: 0, exit: { x: 0, z: 1 } },
  { id: 'b', name: 'B', x: 200, z: 0, exit: { x: 200, z: 1 } },
];

test('역 자리를 읽고, 모든 역 출구에서 걷기 칸을 찾는다', () => {
  assert.ok(grid.stations.length >= 4, `쓸 수 있는 역 ${grid.stations.map((s) => s.id).join(',')}`);
  for (const s of grid.stations) {
    assert.ok(Number.isFinite(s.exit.x) && Number.isFinite(s.exit.z), s.id);
    const c = grid.nearest(s.exit.x, s.exit.z);
    assert.ok(Math.hypot(c.x - s.exit.x, c.z - s.exit.z) < 1, `${s.id} 출구는 걷기 칸`);
  }
});

test('가까우면 걷고, 멀면 차, 아주 멀고 역이 양쪽에 가까우면 지하철', () => {
  const always = () => 0, never = () => 0.99;
  assert.equal(planTrip(stations, { x: 0, z: 0 }, { x: 10, z: 0 }, { rng: always }).mode, 'walk');
  assert.equal(planTrip(stations, { x: 0, z: 0 }, { x: CAR_MIN + 5, z: 0 }, { rng: always }).mode, 'car');
  assert.equal(planTrip(stations, { x: 0, z: 0 }, { x: CAR_MIN + 5, z: 0 }, { rng: never }).mode, 'walk', '버릇상 안 탈 수도');
  const sub = planTrip(stations, { x: 5, z: 5 }, { x: 195, z: 5 }, { rng: always });
  assert.equal(sub.mode, 'subway');
  assert.equal(sub.from.id, 'a'); assert.equal(sub.to.id, 'b');
  assert.equal(planTrip(stations, { x: 5, z: 5 }, { x: 5, z: SUBWAY_MIN + 10 }, { rng: always }).mode, 'car', '도착 쪽에 역이 없으면 차');
  assert.equal(planTrip([], { x: 0, z: 0 }, { x: 300, z: 0 }, { rng: always }).mode, 'car', '역 정보가 없으면 지하철 없음');
  assert.equal(nearestStation(stations, { x: 150, z: 0 }).station.id, 'b');
});

test('연습차: 차 속도로 가고 move 에 car 가 붙으며, 도착하면 내린다', () => {
  const w = new Wanderer(grid, cards[0], { rng: () => 0.5 });
  const far = grid.spots.map((s) => ({ s, d: Math.hypot(s.x - w.x, s.z - w.z) })).sort((a, b) => b.d - a.d)[0].s;
  assert.ok(w.walkTo(far, { why: far.id, drive: true }));
  assert.equal(w.driving, true);
  assert.equal(w.speed, CAR_SPEED);
  const pose = w.step(0.1);
  assert.equal(pose.a, 'sit');
  assert.deepEqual(pose.car, { x: pose.x, z: pose.z, h: pose.yaw, d: true });
  let carNulls = 0, lastCarPose = null, walkedLast = false;
  for (let i = 0; i < 100_000 && w.path; i++) {
    const p = w.step(0.1);
    if (p.car === null) carNulls++;
    if (p.car) lastCarPose = { x: p.x, z: p.z };
    if (!w.driving && p.a === 'walk') walkedLast = true;
  }
  assert.equal(w.arrived, far.id);
  assert.equal(w.driving, false, '도착하면 내린다');
  assert.equal(carNulls, 1, '내릴 때 car:null 을 한 번 보내 차를 치운다');
  assert.ok(Math.hypot(lastCarPose.x - far.x, lastCarPose.z - far.z) >= PARK_BEFORE_M - 1.5, '목적지 좀 전에 세운다');
  assert.ok(walkedLast, '코앞에서는 걷는다');
  assert.equal(w.step(0.1).car, undefined);
  const walk = new Wanderer(grid, cards[0], { rng: () => 0.5 });
  assert.ok(walk.walkTo(far, { why: far.id, drive: false }));
  assert.equal(walk.driving, false);
  assert.equal(walk.speed, PLAYER_RUN_SPEED, '유저처럼 늘 달린다');
});

test('지하철: 내릴 역 출구로 옮겨 가고 순간이동 알림을 한 번 남긴다', () => {
  const w = new Wanderer(grid, cards[0], { rng: () => 0.5 });
  const st = grid.stations[0];
  w.teleport(st.exit, 'subway');
  assert.ok(Math.hypot(w.x - st.exit.x, w.z - st.exit.z) < 6);
  assert.equal(w.pendingWarp, 'subway');
  assert.equal(w.path, null);
  assert.ok(grid.canWalk(w.x, w.z));
});
