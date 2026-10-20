import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { fitBody, measure } from '../src/game/myVehicle.js';
import { DEFAULT_TEMPLATE } from '../src/game/car.js';

// 생성 GLB 는 4.3m 실차 크기로 온다 → 섬 차(템플릿 충돌 크기) 안에 들어가야 함
test('a 4.3m generated car is shrunk into the template footprint, floored and centred', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.45, 4.3));
  mesh.position.set(0.4, 2, -1);
  const m = measure(fitBody(mesh, DEFAULT_TEMPLATE));
  const { width, length } = DEFAULT_TEMPLATE.size;
  assert.ok(m.length <= length + 1e-6 && m.width <= width + 1e-6);
  assert.ok(Math.abs(m.length - length) < 1e-6 || Math.abs(m.width - width) < 1e-6);
  assert.ok(Math.abs(m.minY) < 1e-6);
  assert.ok(Math.abs(m.length / m.width - 4.3 / 1.8) < 1e-6); // 비율은 그대로
});
