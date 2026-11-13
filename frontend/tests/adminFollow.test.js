import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  FOLLOW_FAR, FOLLOW_GAP, FOLLOW_GAP_BOAT, FOLLOW_GAP_CAR, FOLLOW_GAP_INSIDE, FOLLOW_SNAP,
  canFollow, followInsideStep, followPlace, followStep, followStopReason, followWalk, pickNearest,
} from '../src/game/adminFollow.js';

const target = (o = {}) => ({ x: 0, y: 0, z: 0, yaw: 0, anim: 'idle', place: 'world', driving: false, ...o });

test('누구나 따라가기를 쓸 수 있다 (2026-11-12: 관리자만 → 모든 주민)', () => {
  assert.equal(canFollow('ADMIN'), true);
  assert.equal(canFollow('USER'), true);
  assert.equal(canFollow(undefined), true);
});

test('섬을 떠나거나 미니게임 · 혼자 쓰는 방이면 멈추고, 건물 · 남의 집 · 지하철은 계속 따라간다', () => {
  assert.equal(followStopReason(undefined), 'gone');
  assert.equal(followStopReason({ place: 'mini:racing' }), 'blocked');
  assert.equal(followStopReason({ place: 'mini:construction' }), 'blocked');
  assert.equal(followStopReason({ place: 'shop:home' }), 'blocked'); // 손님 집: 사람마다 다른 방
  assert.equal(followStopReason({ place: 'shop:tutorial:abc' }), 'blocked');
  for (const place of ['world', 'boat', 'tour', 'train', 'shop:cafe', 'space:42', 'shop:farmtower:3', 'shop:residence:R-A-7']) {
    assert.equal(followStopReason({ place }), null, place);
  }
  assert.equal(followStopReason({ place: 'world', far: true }), null); // 위치가 끊긴 동안은 기다림
});

test('그 사람이 있는 장소를 들어갈 곳으로 풀이한다', () => {
  assert.deepEqual(followPlace('world'), { kind: 'island' });
  assert.deepEqual(followPlace('boat'), { kind: 'island' });
  assert.deepEqual(followPlace('train'), { kind: 'wait' });
  assert.deepEqual(followPlace('space:9f1c'), { kind: 'space', spaceId: '9f1c' }); // 남의 집도
  assert.deepEqual(followPlace('shop:farmtower:4'), { kind: 'farmtower', floor: 4 });
  assert.deepEqual(followPlace('shop:residence:seongsu-apt-12'), { kind: 'residence', code: 'seongsu-apt', floor: 12 });
  assert.deepEqual(followPlace('shop:casino'), { kind: 'shop', shop: 'casino' });
  assert.deepEqual(followPlace('shop:farmtower:x'), { kind: 'no' });
  assert.deepEqual(followPlace('space:'), { kind: 'no' });
  assert.deepEqual(followPlace('mini:fishing'), { kind: 'no' });
});

// 벽: x 가 -1 ~ 1 이고 z 가 -5 ~ 5 인 곳은 못 걸음 (가운데 벽) — 벽을 돌아가는 길 [(-3,0) → (-3,6) → (3,6) → goal]
const wall = (x, z) => !(x > -1 && x < 1 && z > -5 && z < 5);
const detour = (from, to) => [{ x: from.x, z: from.z }, { x: from.x, z: 6 }, { x: to.x, z: 6 }, { x: to.x, z: to.z }];

test('걸어서 따라갈 때 벽을 지나가지 않고 길을 따라 돌아간다', () => {
  const st = {}, me = { x: -3, z: 0 }, goal = { x: 3, z: 0 };
  let calls = 0;
  const route = (a, b) => { calls++; return detour(a, b); };
  for (let i = 0; i < 400; i++) {
    const s = followWalk(me, goal, st, { canWalk: wall, route, dt: 1 / 60 });
    assert.equal(s.snapped, undefined);
    me.x = s.x; me.z = s.z;
    assert.ok(wall(me.x, me.z), `벽 안으로 들어감 (${me.x.toFixed(2)}, ${me.z.toFixed(2)})`);
  }
  assert.ok(Math.hypot(me.x - goal.x, me.z - goal.z) < 0.5, `도착 (${me.x.toFixed(2)}, ${me.z.toFixed(2)})`);
  assert.ok(calls >= 1);
});

test('길이 없으면 벽을 뚫지 않고 기다리고, 아주 멀면 바로 옮긴다', () => {
  const st = {};
  const wait = followWalk({ x: -3, z: 0 }, { x: 3, z: 0 }, st, { canWalk: wall, route: () => null, dt: 1 / 60 });
  assert.deepEqual([wait.x, wait.z, wait.moving, wait.waiting], [-3, 0, false, true]);
  const far = followWalk({ x: -3, z: 0 }, { x: -3 + FOLLOW_FAR + 5, z: 0 }, {}, { canWalk: () => true, route: () => null, dt: 1 / 60 });
  assert.equal(far.snapped, true);
});

test('곧게 갈 수 있으면 곧게 · 멀수록 빨리 (한 프레임에 순간이동하지 않음)', () => {
  const s = followWalk({ x: 0, z: 0 }, { x: 0, z: 20 }, {}, { canWalk: () => true, route: () => assert.fail('길찾기 불필요'), dt: 1 / 60 });
  assert.equal(s.moving, true);
  assert.equal(s.run, true);
  assert.ok(s.z > 0 && s.z < 0.3, String(s.z));
  const near = followWalk({ x: 0, z: 0 }, { x: 0, z: 1 }, {}, { canWalk: () => true, route: () => null, dt: 1 / 60, near: FOLLOW_GAP });
  assert.equal(near.moving, false); // 뒷자리가 막혀 그 사람 쪽으로 갈 때는 FOLLOW_GAP 안이면 멈춤
});

test('건물 안: 그 사람 쪽으로 걷되 가구 · 벽은 지나가지 않고 조금 떨어져 선다', () => {
  let me = { x: 0, z: 0 };
  for (let i = 0; i < 300; i++) { const s = followInsideStep(me, { x: 0, z: 5 }, 1 / 60, () => true); me = { x: s.x, z: s.z }; }
  assert.ok(Math.abs(me.z - (5 - FOLLOW_GAP_INSIDE)) < 0.05, String(me.z));
  const blocked = followInsideStep({ x: 0, z: 0 }, { x: 0, z: 5 }, 1 / 60, (x, z) => z < 0.01);
  assert.equal(blocked.moving, false);
});

test('멀리 있으면 그 사람 뒤로 바로 옮긴다', () => {
  const s = followStep({ x: FOLLOW_SNAP + 10, z: 0 }, target({ yaw: 0 }), 1 / 60);
  assert.equal(s.x, 0);
  assert.ok(Math.abs(s.z + FOLLOW_GAP) < 1e-9); // yaw 0 = +z 를 봄 → 뒤는 -z
  assert.equal(s.moving, false);
});

test('그 사람이 뛰면 나도 뛰고, 걸으면 걷는다', () => {
  const run = followStep({ x: 0, z: -4 }, target({ anim: 'run' }), 1 / 60);
  assert.equal(run.moving, true);
  assert.equal(run.run, true);
  assert.ok(run.z > -4 && run.z < -FOLLOW_GAP); // 뒷자리 쪽으로 다가감
  const walk = followStep({ x: 0, z: -2.5 }, target({ anim: 'walk' }), 1 / 60);
  assert.equal(walk.moving, true);
  assert.equal(walk.run, false);
});

test('뒷자리에 붙어 있으면 서서 그 사람과 같은 쪽을 본다', () => {
  const s = followStep({ x: 0, z: -FOLLOW_GAP }, target({ yaw: 0 }), 1 / 60);
  assert.equal(s.moving, false);
  assert.equal(s.yaw, 0);
});

test('그 사람이 배를 타면 나도 배 (뒤로 더 떨어져서)', () => {
  const s = followStep({ x: 0, z: -FOLLOW_GAP_BOAT - 1 }, target({ place: 'boat', y: 0.2 }), 1 / 60);
  assert.equal(s.boat, true);
  assert.equal(s.run, true);
  assert.equal(s.y, 0.2);
  const still = followStep({ x: 0, z: -FOLLOW_GAP_BOAT }, target({ place: 'boat' }), 1 / 60);
  assert.equal(still.moving, false);
});

test('차를 타면 차 뒤를 달린다', () => {
  const s = followStep({ x: 0, z: -FOLLOW_GAP_CAR - 2 }, target({ driving: true }), 1 / 60);
  assert.equal(s.boat, false);
  assert.equal(s.run, true);
});

test('클릭한 곳에서 가장 가까운 주민을 고른다', () => {
  const pts = [{ id: 1, sx: 100, sy: 100 }, { id: 2, sx: 120, sy: 100 }, { id: 3, sx: 400, sy: 400 }];
  assert.equal(pickNearest(pts, 115, 100), 2);
  assert.equal(pickNearest(pts, 101, 99), 1);
  assert.equal(pickNearest(pts, 250, 250), null);
});

test('engine: 건물 · 남의 집 · 층을 따라 들어가고 건물 안에서도 따라 걷는다', () => {
  const src = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(src, /if \(where\.kind !== 'island'\) \{ followInto\(where\); return null; \}/);
  assert.match(src, /void enterHome\(where\.spaceId\)/); // 남의 집 (space:)
  assert.match(src, /enterResidenceFloor\(where\.floor\)/);
  assert.match(src, /enterFarmFloor\(where\.floor\)/);
  assert.match(src, /if \(follow\) updateFollowInside\(dt\);[^\n]*\n\s+insideNearest = interior\.update/);
  assert.match(src, /followWalk\(player\.position/); // 섬에서는 길로 (벽 · 물 안 지남)
  assert.doesNotMatch(src, /건물 · 게임 안으로 들어가 따라가기를 멈췄어요/);
});

test('engine: 배를 따라가면 내 장소가 boat 이고 앉은 동작으로 보낸다', () => {
  const src = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(src, /taxi\.riding \|\| follow\?\.boat\) return 'boat'/);
  assert.match(src, /ride\.riding \|\| follow\?\.boat \? 'sit'/);
  assert.match(src, /else if \(!taxi\.riding\) \{\s*clearTimeout\(followClickTimer\)/);
  assert.match(src, /setTimeout\(\(\)=>\{if\(!ui\.get\(\)\.agentConversation && !keys\.size\)followAtPointer\(clientX,clientY\);\},300\)/);
});
