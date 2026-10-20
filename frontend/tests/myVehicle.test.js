import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { fitBody, loadVehicleGlb, measure, softenVertexColors, toonify } from '../src/game/myVehicle.js';
import { soft } from '../src/game/toon.js';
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

// 그린 차 색(정점 색)도 기본 차 색처럼 soft() 를 거친다. 예전엔 vertexColors 면 건너뛰어 원색 그대로였다
function painted(hexes) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const n = geo.attributes.position.count;
  const lin = hexes.map((h) => new THREE.Color(h));   // Color 는 선형으로 들고 있음
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const c = lin[i % lin.length]; arr.set([c.r, c.g, c.b], i * 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
}
const rgbOf = (attr, i) => new THREE.Color().setRGB(attr.getX(i), attr.getY(i), attr.getZ(i), THREE.LinearSRGBColorSpace);

test('vertex colours get the same pastel soft() as the built-in car colours', () => {
  const mesh = painted(['#5aa9e6', '#2b2b33']);
  toonify(mesh);
  const attr = mesh.geometry.attributes.color;
  assert.equal(rgbOf(attr, 0).getHexString(), soft('#5aa9e6').getHexString());
  assert.equal(rgbOf(attr, 1).getHexString(), soft('#2b2b33').getHexString());
  assert.equal(mesh.material.vertexColors, true);
});

test('softening runs once even if a body is toonified twice', () => {
  const mesh = painted(['#ff6b6b']);
  softenVertexColors(mesh.geometry);
  const once = rgbOf(mesh.geometry.attributes.color, 0).getHexString();
  softenVertexColors(mesh.geometry);
  assert.equal(rgbOf(mesh.geometry.attributes.color, 0).getHexString(), once);
});

test('a drawn car is cut to the painted area of the picture', async () => {
  const { paintedBox } = await import('../src/game/myVehicle.js');
  const width = 8, height = 6, data = new Uint8ClampedArray(width * height * 4);
  for (const [x, y] of [[2, 1], [5, 4], [3, 3]]) data[(y * width + x) * 4 + 3] = 255;
  assert.deepEqual(paintedBox({ data, width, height }), [2, 1, 6, 5]);
  assert.equal(paintedBox({ data: new Uint8ClampedArray(width * height * 4), width, height }), null);
});

// 9/12: 섬에 다시 들어올 때마다 같은 GLB 를 또 받지 않는다 (signed URL 은 매번 달라도 자산 id 는 같음)
test('my car GLB is downloaded once per asset id, and a failed download is retried later', async () => {
  let calls = 0;
  const load = () => { calls++; return Promise.resolve(new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.45, 4.3))); };
  const a = await loadVehicleGlb('asset-cache-1', 'https://s/1?sig=a', load);
  const b = await loadVehicleGlb('asset-cache-1', 'https://s/1?sig=b', load);
  assert.equal(calls, 1);
  assert.equal(a, b);

  let failing = 0;
  const flaky = () => (++failing === 1 ? Promise.reject(new Error('net')) : load());
  await assert.rejects(loadVehicleGlb('asset-cache-2', 'u', flaky));
  await new Promise((r) => setTimeout(r, 0));
  await loadVehicleGlb('asset-cache-2', 'u', flaky);
  assert.equal(failing, 2);
});
