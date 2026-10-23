import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FOLLOW, roomLimits, orbitDir, armLength, rayEnter, followPose, startYaw, moveDir, dragOrbit, cutWalls } from '../src/game/followCamera.js';
import { wheelView } from '../src/game/firstPerson.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const ROOM = { halfX: 4.6, halfZ: 3.6, wallH: 3.4 }; // 기본 Interior (가게·집·로비·복도·세대)

test('distance range grows with the room but stays short in a small room', () => {
  const small = roomLimits(ROOM), big = roomLimits({ halfX: 22, halfZ: 16, wallH: 5.4 });
  assert.ok(small.maxDist <= 7, `작은 방 최대 거리 ${small.maxDist}`);
  assert.ok(big.maxDist > small.maxDist * 2);
  for (const l of [small, big]) assert.ok(l.minDist < l.startDist && l.startDist < l.maxDist);
  assert.equal(small.box.y1, ROOM.wallH + FOLLOW.above);
  assert.equal(small.box.z1, ROOM.halfZ + FOLLOW.front); // 앞(문 쪽)은 더 나갈 수 있음
  const hall = roomLimits({ ...ROOM, above: 10, front: 14 }); // 넓은 홀(카지노)은 높이·앞 여유를 따로
  assert.equal(hall.box.y1, ROOM.wallH + 10); assert.equal(hall.box.z1, ROOM.halfZ + 14);
});

test('orbit direction matches the world camera convention', () => {
  const d = orbitDir(0, 0);
  near(d.x, 0); near(d.y, 0); near(d.z, 1); // yaw 0 → 카메라는 +z 쪽
  const up = orbitDir(1.3, 0.7);
  near(Math.hypot(up.x, up.y, up.z), 1);
  assert.ok(up.y > 0);
});

test('camera is pulled in instead of leaving the allowed box', () => {
  const { box } = roomLimits(ROOM), target = { x: 0, y: 1, z: -3 }; // 뒷벽 가까이
  // 뒷벽 쪽(-z)을 향해 멀리 → 상자 끝에서 멈춤
  const p = followPose(target, { yaw: Math.PI, pitch: 0.2, dist: 50 }, box);
  assert.ok(p.z >= box.z0 - 1e-6 && p.dist < 50);
  // 아주 높이 → 천장 대신 상자 위에서 멈춤
  const hi = followPose(target, { yaw: 0, pitch: 1.2, dist: 50 }, box);
  assert.ok(hi.y <= box.y1 + 1e-6);
  // 넉넉한 쪽은 그대로
  const free = followPose({ x: 0, y: 1, z: 0 }, { yaw: 0, pitch: 0.6, dist: 4 }, box);
  near(free.dist, 4);
});

test('arm length from inside the box and no limit from outside', () => {
  const box = { x0: -1, x1: 1, y0: 0, y1: 2, z0: -1, z1: 1 };
  near(armLength({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, box), 1);
  near(armLength({ x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 }, box), 1);
  assert.equal(armLength({ x: 5, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, box), Infinity);
});

test('camera starts behind the character whichever way it faces', () => {
  for (const body of [Math.PI, 0, -Math.PI / 2, Math.PI / 2, 2.1]) {
    const c = orbitDir(startYaw(body), 0);
    // 몸 앞 = (sin body, cos body) · 카메라는 그 반대쪽
    near(c.x, -Math.sin(body)); near(c.z, -Math.cos(body));
  }
  near(startYaw(Math.PI), 0); // 문으로 들어와 방 안(-z)을 봄 → 카메라는 문 쪽(+z)
});

test('W walks away from the camera and D to its right', () => {
  for (const yaw of [0, 0.8, -2.5]) {
    const w = moveDir(yaw, 1, 0), cam = orbitDir(yaw, 0);
    near(w.x, -cam.x); near(w.z, -cam.z);
    const d = moveDir(yaw, 0, 1);
    near(d.x * w.x + d.z * w.z, 0); // 옆걸음은 앞과 직각
  }
  const d0 = moveDir(0, 0, 1); near(d0.x, 1); near(d0.z, 0); // 전체 보기(yaw 0)에선 지금처럼 D = +x
});

test('drag rotates and clamps the pitch to the room limits', () => {
  const lim = roomLimits(ROOM);
  const s = dragOrbit({ yaw: 0, pitch: 0.6 }, 100, 0, lim);
  near(s.yaw, -0.6); near(s.pitch, 0.6);
  assert.equal(dragOrbit(s, 0, 10000, lim).pitch, lim.maxPitch);
  assert.equal(dragOrbit(s, 0, -10000, lim).pitch, lim.minPitch);
});

test('wheel zoom uses the room range and still reaches first person', () => {
  const lim = roomLimits(ROOM), range = { min: lim.minDist, max: lim.maxDist, step: FOLLOW.wheelStep };
  assert.equal(wheelView({ fp: false, dist: lim.startDist }, 100000, range).dist, lim.maxDist);
  let v = { fp: false, dist: lim.startDist, push: 0 };
  for (let i = 0; i < 40 && !v.fp; i++) v = wheelView(v, -100, range);
  assert.ok(v.fp, '휠을 끝까지 당기면 1인칭');
});

test('an inner partition is cut only while it separates the camera from the player', () => {
  const walls = [{ id: 'zone', axis: 'x', at: -6.5, inner: true }];
  assert.deepEqual(cutWalls({ x: 0, y: 8, z: 10 }, walls, { x: -12, y: 0, z: 0 }), ['zone']);
  assert.deepEqual(cutWalls({ x: -9, y: 8, z: 10 }, walls, { x: -12, y: 0, z: 0 }), []);
  assert.deepEqual(cutWalls({ x: 0, y: 8, z: 10 }, walls), []); // 캐릭터 위치를 모르면 자르지 않음
});

test('only walls the camera has gone past are cut', () => {
  const walls = [{ id: 'back', axis: 'z', at: -3.8, out: -1 }, { id: 'left', axis: 'x', at: -4.8, out: -1 }, { id: 'right', axis: 'x', at: 4.8, out: 1 }];
  assert.deepEqual(cutWalls({ x: 0, y: 3, z: 6 }, walls), []); // 앞(열린 쪽)
  assert.deepEqual(cutWalls({ x: 0, y: 3, z: -4.5 }, walls), ['back']);
  assert.deepEqual(cutWalls({ x: 5.5, y: 3, z: -4.5 }, walls), ['back', 'right']);
});

test('a blocking slab pulls the camera in below it (Noryangjin balcony floor)', () => {
  const slab = { x0: -15.7, x1: 15.7, y0: 3.85, y1: 4.15, z0: -14.9, z1: -11.3 };
  const { box, blocks } = roomLimits({ halfX: 15.6, halfZ: 14.6, wallH: 7.4, front: 10, blocks: [slab] });
  const under = { x: 0, y: 1, z: -13 }; // 1층, 바닥판 아래
  const up = followPose(under, { yaw: Math.PI, pitch: 1.0, dist: 12 }, box, blocks); // 뒤(-z)로 높이 → 바닥판에 막힘
  assert.ok(up.y < slab.y0, `바닥판 아래에 머묾 (${up.y.toFixed(2)})`);
  const front = followPose(under, { yaw: 0, pitch: 0.6, dist: 12 }, box, blocks); // 앞(+z)으론 바닥판을 벗어나서 그대로
  near(front.dist, 12);
  assert.equal(rayEnter({ x: 0, y: 5, z: -13 }, { x: 0, y: 1, z: 0 }, slab), Infinity); // 2층(바닥판 위)에서 위로는 안 막힘
  near(rayEnter({ x: 0, y: 1, z: -13 }, { x: 0, y: 1, z: 0 }, slab), 2.85);
});
