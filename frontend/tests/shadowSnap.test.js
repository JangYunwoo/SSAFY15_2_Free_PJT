import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SHADOW_SNAP_TEXELS, snapShadowCenter } from '../src/game/shadowSnap.js';

// 그림자 카메라와 같은 축 (해에서 상자 가운데를 봄 · 위쪽 +y)
function lightAxes(dir) {
  const cam = new THREE.Object3D();
  cam.position.copy(dir); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  const e = cam.matrixWorld.elements;
  return { x: new THREE.Vector3(e[0], e[1], e[2]), y: new THREE.Vector3(e[4], e[5], e[6]) };
}
const TEXEL = 60 / 2048; // 섬 해 그림자: 상자 60칸 · 지도 2048
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('world shadow center uses a coarse texel-aligned movement step', () => {
  const step = TEXEL * SHADOW_SNAP_TEXELS;
  assert.equal(SHADOW_SNAP_TEXELS, 32);
  assert.ok(step > 0.9 && step < 1);
  const dir = new THREE.Vector3(30, 50, 25), seen = new Set();
  for (let i = 0; i < 100; i++) {
    const c = snapShadowCenter(new THREE.Vector3(i * 0.01, 0, i * 0.006), dir, step);
    seen.add(`${c.x.toFixed(5)},${c.y.toFixed(5)},${c.z.toFixed(5)}`);
  }
  assert.ok(seen.size <= 8, `one metre of small moves used ${seen.size} shadow centers`);
});

test('그림자 상자 가운데는 해에서 본 가로 · 세로가 그림자 지도 한 칸의 정수배', () => {
  for (const dir of [new THREE.Vector3(30, 50, 25), new THREE.Vector3(-40, 16, -30), new THREE.Vector3(0.9, 0.5, 0.3)]) {
    const { x, y } = lightAxes(dir);
    for (const [px, pz] of [[0, 0], [12.34, -56.78], [-145.5, 101.25], [0.013, 0.021]]) {
      const c = snapShadowCenter(new THREE.Vector3(px, 0, pz), dir, TEXEL);
      for (const ax of [x, y]) {
        const k = c.dot(ax) / TEXEL;
        assert.ok(near(k, Math.round(k), 1e-4), `한 칸 단위 (${k})`);
      }
      // 해 쪽으로만 옮겨질 수는 있어도 가로 · 세로로는 반 칸 안
      const p = new THREE.Vector3(px, 0, pz);
      for (const ax of [x, y]) assert.ok(Math.abs(c.clone().sub(p).dot(ax)) <= TEXEL / 2 + 1e-9);
    }
  }
});

test('조금씩 움직여도 상자 가운데는 한 칸 단위로만 바뀌고 격자는 그대로 (그림자 모서리가 흔들리지 않음)', () => {
  const dir = new THREE.Vector3(30, 50, 25), { x, y } = lightAxes(dir);
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const c = snapShadowCenter(new THREE.Vector3(i * 0.013, 0, -i * 0.007), dir, TEXEL);
    seen.add(`${Math.round(c.dot(x) / TEXEL)},${Math.round(c.dot(y) / TEXEL)}`);
    for (const ax of [x, y]) { const k = c.dot(ax) / TEXEL; assert.ok(near(k, Math.round(k), 1e-4)); }
  }
  assert.ok(seen.size > 50 && seen.size < 400, `한 칸씩 끊어 따라감 (${seen.size}칸)`);
});

test('해가 바로 머리 위여도 계산이 깨지지 않음', () => {
  const c = snapShadowCenter(new THREE.Vector3(3.3, 0, -7.7), new THREE.Vector3(0, 1, 0), TEXEL);
  assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z));
  assert.ok(Math.hypot(c.x - 3.3, c.z + 7.7) < TEXEL);
});

test('해 방향은 섬 시각 몇 분마다 한 번씩만 바뀜 (매 프레임 돌지 않음 → 그림자 격자가 가만히 있음)', async () => {
  const { sunDirection, SUN_STEP_MIN } = await import('../src/game/daynight.js');
  const key = (v) => v.toArray().map((n) => n.toFixed(6)).join(',');
  const step = SUN_STEP_MIN / 60;
  const base = Math.round(10.5 / step) * step; // 10:30 근처 한 칸의 가운데
  const a = key(sunDirection(base, 0, 0));
  for (let k = -0.45; k <= 0.45; k += 0.05) assert.equal(key(sunDirection(base + k * step, 0, 0)), a, '한 칸 안에서는 그대로');
  assert.notEqual(key(sunDirection(base + step, 0, 0)), a, '다음 칸에서 바뀜');
  const d = sunDirection(base, 0, 0);
  assert.ok(Math.abs(d.length() - 1) < 1e-9 && d.y > 0, '길이 1 · 위에서 비춤');
  // 노을 섞임도 단계로 (아주 조금 바뀌면 그대로)
  assert.equal(key(sunDirection(18.4, 0.5, 0)), key(sunDirection(18.4, 0.501, 0)));
});
