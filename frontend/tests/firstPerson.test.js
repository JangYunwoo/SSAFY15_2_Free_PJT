import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FP_EYE, FP_FWD, FP_LOOK, FP_WHEEL_PUSH, fpEye, fpBodyYaw, fpLook, wheelView } from '../src/game/firstPerson.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
const range = { min: 3.5, max: 28, step: 0.005 };

test('eye sits at head height and looks the way WASD walks', () => {
  const e = fpEye({ x: 10, y: 1, z: -4 }, 0, 0, 0.5);
  near(e.y, 1 + FP_EYE * 0.5);
  // yaw 0 → 앞은 -z (engine.js 의 W 이동과 같음)
  near(e.x, 10); near(e.z, -4 - FP_FWD * 0.5); // 눈은 얼굴 앞쪽 (목 축보다 앞)
  near(e.lx, e.x); near(e.ly, e.y); near(e.lz, e.z - 1);
  const r = fpEye({ x: 0, y: 0, z: 0 }, -Math.PI / 2, 0, 1);
  near(r.lx - r.x, 1); near(r.lz - r.z, 0); // 오른쪽으로 돌면 +x (D 이동 방향)
  assert.ok(fpEye({ x: 0, y: 0, z: 0 }, 0, 0.5, 1).ly < FP_EYE); // + 는 아래를 봄
});

test('body faces where the camera looks', () => {
  for (const yaw of [0, 1, -2.3]) {
    const e = fpEye({ x: 0, y: 0, z: 0 }, yaw, 0, 1), body = fpBodyYaw(yaw);
    near(Math.sin(body), e.lx - e.x); near(Math.cos(body), e.lz - e.z);
  }
});

test('looking up and down is clamped', () => {
  assert.equal(fpLook(0, 10000), FP_LOOK.max);
  assert.equal(fpLook(0, -10000), FP_LOOK.min);
  near(fpLook(0.1, 25), 0.2);
});

test('wheel zooms, then pushes into first person, and back out', () => {
  assert.deepEqual(wheelView({ fp: false, dist: 10, push: 0 }, 100, range), { fp: false, dist: 10.5, push: 0 });
  assert.equal(wheelView({ fp: false, dist: 27, push: 0 }, 1000, range).dist, 28);
  // 가장 가까이 당겨질 때까진 1인칭으로 안 넘어감
  assert.deepEqual(wheelView({ fp: false, dist: 4, push: 0 }, -1000, range), { fp: false, dist: 3.5, push: 0 });
  let v = { fp: false, dist: 3.5, push: 0 };
  v = wheelView(v, -100, range);
  assert.equal(v.fp, false); assert.equal(v.push, 100);
  v = wheelView(v, -(FP_WHEEL_PUSH - 100), range);
  assert.deepEqual(v, { fp: true, dist: 3.5, push: 0 });
  // 조금 밀었다가 되돌리면 쌓인 양은 사라짐
  assert.equal(wheelView({ fp: false, dist: 3.5, push: 200 }, 10, range).push, 0);
  // 1인칭: 더 당겨도 그대로, 밀면 3인칭 가장 가까운 거리
  assert.deepEqual(wheelView({ fp: true, dist: 3.5, push: 0 }, -500, range), { fp: true, dist: 3.5, push: 0 });
  assert.deepEqual(wheelView({ fp: true, dist: 3.5, push: 0 }, 5, range), { fp: false, dist: 3.5, push: 0 });
});

test('first-person eye matches the drawn eyes of the resident', async () => {
  const { EYE_HEIGHT } = await import('../src/game/character.js');
  assert.ok(Math.abs(FP_EYE - EYE_HEIGHT) < 0.01, `FP_EYE ${FP_EYE} · 그려진 눈 ${EYE_HEIGHT.toFixed(3)}`);
});
