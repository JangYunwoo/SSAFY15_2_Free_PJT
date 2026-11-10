import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  FOLLOW_GAP, FOLLOW_GAP_BOAT, FOLLOW_GAP_CAR, FOLLOW_SNAP,
  canFollow, followStep, followStopReason, pickNearest,
} from '../src/game/adminFollow.js';

const target = (o = {}) => ({ x: 0, y: 0, z: 0, yaw: 0, anim: 'idle', place: 'world', driving: false, ...o });

test('관리자만 따라가기를 쓸 수 있다', () => {
  assert.equal(canFollow('ADMIN'), true);
  assert.equal(canFollow('USER'), false);
  assert.equal(canFollow(undefined), false);
});

test('섬을 떠나거나 건물 · 게임 안이면 멈춘다', () => {
  assert.equal(followStopReason(undefined), 'gone');
  assert.equal(followStopReason({ place: 'shop:cafe' }), 'away');
  assert.equal(followStopReason({ place: 'mini:racing' }), 'away');
  assert.equal(followStopReason({ place: 'world', far: true }), 'away');
  assert.equal(followStopReason({ place: 'world' }), null);
  assert.equal(followStopReason({ place: 'boat' }), null);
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

test('engine: 배를 따라가면 내 장소가 boat 이고 앉은 동작으로 보낸다', () => {
  const src = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(src, /taxi\.riding \|\| follow\?\.boat\) return 'boat'/);
  assert.match(src, /ride\.riding \|\| follow\?\.boat \? 'sit'/);
  assert.match(src, /else if \(!taxi\.riding\) followAtPointer\(e\.clientX, e\.clientY\)/);
});
