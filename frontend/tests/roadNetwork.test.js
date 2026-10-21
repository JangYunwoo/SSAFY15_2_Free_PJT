import assert from 'node:assert/strict';
import { test } from 'node:test';
import { smoothPoints, smoothRoads, bakeRoads, junctions, CURVE, DASH, GAP, LANE_CODE, LANE_OFFSET } from '../src/game/roadNetwork.js';
import { NX, NZ, HX, HZ } from '../src/game/mapConst.js';
import { segDist } from '../src/game/roadData.js';

test('smoothing keeps anchors and cuts corners by at most DEV_MAX', () => {
  const pts = [[0, 0], [10, 0], [10, 10]];
  const out = smoothPoints(pts);
  assert.deepEqual(out[0], [0, 0]);
  assert.deepEqual(out.at(-1), [10, 10]);
  let dev = Infinity; // 꼭짓점에서 다듬은 선까지 거리 (모서리를 깎은 양)
  for (let i = 0; i < out.length - 1; i++) dev = Math.min(dev, segDist(10, 0, ...out[i], ...out[i + 1]));
  assert.ok(dev <= CURVE.DEV_MAX + 0.031, `corner cut ${dev}`); // 원호를 현으로 나눈 깊이(SAG 0.03)까지
  assert.ok(dev > 0.05, 'corner is rounded');
});

test('straight polylines stay exactly straight', () => {
  const out = smoothPoints([[0, 0], [5, 0], [12, 0]]);
  for (const [, z] of out) assert.equal(z, 0);
});

// 동서로 곧은 2차선·4차선 길을 구워서 차선 값 확인
function bakeOne(kind, lanes, halfWidth) {
  const P = 4, W = NX * P, H = NZ * P, z = 0.5;
  const [road] = smoothRoads([{ id: 0, from: 'a', to: 'b', kind, lanes, halfWidth, points: [[-10, z], [10, z]] }]);
  const b = bakeRoads([road], W, H, P);
  const px = (x, zz) => Math.floor((zz + HZ) * P) * W + Math.floor((x + HX) * P);
  return { b, px, z };
}

test('baked center distance is signed distance from the centerline', () => {
  const { b, px, z } = bakeOne('local', 2, 0.95);
  const i = px(0, z + 0.6);
  assert.ok(Math.abs(Math.abs(b.c[i]) - (0.6 + 0.125 - 0.125)) < 0.2, `c ${b.c[i]}`);
  assert.ok(b.e[px(0, z)] < -0.8, 'inside road');
  assert.equal(b.lane[px(0, z)], LANE_CODE.two);
});

test('dashes follow arc length with DASH on / GAP off', () => {
  const { b, px, z } = bakeOne('local', 2, 0.95);
  let on = 0, n = 0;
  for (let x = -9; x < 9; x += 0.05) { n++; if (b.dash[px(x, z)] > 0) on++; }
  assert.ok(Math.abs(on / n - DASH / (DASH + GAP)) < 0.06, `dash ratio ${on / n}`);
});

test('arterial roads get the 4-lane code and lane offset fits inside the road', () => {
  const { b, px, z } = bakeOne('arterial', 4, 1.95);
  assert.equal(b.lane[px(0, z)], LANE_CODE.four);
  assert.ok(LANE_OFFSET < 1.95 - 0.3);
});

test('three roads meeting at one point make a junction', () => {
  const R = smoothRoads([
    { id: 0, from: 'c', to: 'a', kind: 'local', lanes: 2, halfWidth: 0.95, points: [[0, 0], [10, 0]] },
    { id: 1, from: 'c', to: 'b', kind: 'local', lanes: 2, halfWidth: 0.95, points: [[0, 0], [-10, 0]] },
    { id: 2, from: 'c', to: 'd', kind: 'local', lanes: 2, halfWidth: 0.95, points: [[0, 0], [0, 10]] },
  ]);
  const j = junctions(R);
  assert.ok(j.some(([x, z]) => x === 0 && z === 0));
});
