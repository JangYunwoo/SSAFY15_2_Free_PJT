import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { fitBody, measure } from '../src/game/myVehicle.js';
import { DEFAULT_LOOK } from '../src/game/car.js';

const near = (a, b) => Math.abs(a - b) < 1e-6;

// 생성 GLB 는 4.3m 실차 크기로 온다 → 기본 차(첫 번째 모델)의 전장·전폭·전고 안에 꼭 맞아야 함
test('a 4.3m generated car is shrunk into the default car envelope, floored and centred', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.45, 4.3));
  mesh.position.set(0.4, 2, -1);
  const m = measure(fitBody(mesh));
  const { width, height, length } = DEFAULT_LOOK;
  assert.ok(m.length <= length + 1e-6 && m.width <= width + 1e-6 && m.height <= height + 1e-6);
  assert.ok(near(m.length, length) || near(m.width, width) || near(m.height, height));
  assert.ok(near(m.minY, 0));
  assert.ok(near(m.length / m.width, 4.3 / 1.8) && near(m.height / m.length, 1.45 / 4.3)); // 비율은 그대로
});

// 키 큰 박스형 차도 기본 차보다 높아지면 안 됨 (예전엔 1.5m 까지 허용해서 기본 차보다 커 보였다)
test('a tall boxy car is capped at the default car height', () => {
  const m = measure(fitBody(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 3))));
  assert.ok(near(m.height, DEFAULT_LOOK.height));
  assert.ok(near(m.width, m.height) && near(m.length / m.height, 1.5));
});

test('the default car envelope matches the built-in car (body + wheels)', () => {
  assert.ok(Math.abs(DEFAULT_LOOK.width - 1.7) < 0.01);
  assert.ok(Math.abs(DEFAULT_LOOK.length - 2.68) < 0.01);
  assert.ok(Math.abs(DEFAULT_LOOK.height - 1.285) < 0.01);
});

test('a drawn car is cut to the painted area of the picture', async () => {
  const { paintedBox } = await import('../src/game/myVehicle.js');
  const width = 8, height = 6, data = new Uint8ClampedArray(width * height * 4);
  for (const [x, y] of [[2, 1], [5, 4], [3, 3]]) data[(y * width + x) * 4 + 3] = 255;
  assert.deepEqual(paintedBox({ data, width, height }), [2, 1, 6, 5]);
  assert.equal(paintedBox({ data: new Uint8ClampedArray(width * height * 4), width, height }), null);
});
