import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateVehicle } from '../src/vehicle/drawing3d/generate.js';
import { mountBody } from '../src/vehicle/drawing3d/chassis.js';
import * as THREE from 'three';

// 레이싱의 그린 몸통: 클래스 차 크기 안에 (길이 · 폭 · 높이 + 0.15), 운전자는 머리만 (racing TS 는 esbuild 로 묶음 · racing-handling 과 같은 방식)
const root = resolve(import.meta.dirname, '..');
// 묶은 파일은 node_modules 안에 둔다: three 를 밖에 두고(external) 그린 몸통과 같은 three 를 쓰게
mkdirSync(join(root, 'node_modules/.cache'), { recursive: true });
const dir = mkdtempSync(join(root, 'node_modules/.cache/racing-drawn-'));
const out = join(dir, 'drawnBody.mjs');
await build({
  entryPoints: [join(root, 'tests/racing/drawnBody.ts')], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error',
  alias: { racing: join(root, 'src/racing') }, nodePaths: [join(root, 'node_modules')], external: ['three'],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
const R = await import(pathToFileURL(out).href);
test.after(() => rmSync(dir, { recursive: true, force: true }));

test('multiplayer draws the remote custom body even when both players chose the same base car', async () => {
  const model = await generateVehicle(frontBlob(), { view: 'front' });
  assert.equal(R.gridUsesDrawnBody('f1-ferrari', () => mountBody(model)), true);
  assert.equal(R.gridUsesDrawnBody('f1-mercedes', () => mountBody(model)), true);
  assert.equal(R.gridUsesDrawnBody('f1-ferrari'), false);
});

function frontBlob() {
  const w = 300, h = 300, data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (((x - 150) / 120) ** 2 + ((y - 160) / 110) ** 2 <= 1) data.set([250, 240, 220, 255], (y * w + x) * 4);
  return { width: w, height: h, data };
}

for (const carId of ['kart-red', 'gt4-strada-red', 'gt3-corsa-red', 'f1-ferrari']) {
  test(`${carId}: a front-view drawn body fits the class box and only the driver's head shows`, async () => {
    const model = await generateVehicle(frontBlob(), { view: 'front' });
    const r = R.measure(carId, () => mountBody(model));
    const [L, W, H] = r.dims, [sx, sy, sz] = r.size;
    // 클래스 틀에 맞추되, 낮은 틀(카트)이면 높이 DRAWN_MIN_HEIGHT 까지 키움 (길이 · 폭은 DRAWN_GROW_CAP 배까지)
    const maxH = Math.max(H + R.DRAWN_HEIGHT_MARGIN, R.DRAWN_MIN_HEIGHT);
    assert.ok(sy <= maxH + 1e-6, `height ${sy.toFixed(2)} > ${maxH}`);
    assert.ok(sy >= Math.min(R.DRAWN_MIN_HEIGHT, H + R.DRAWN_HEIGHT_MARGIN) - 1e-6, `height ${sy.toFixed(2)} too small`);
    assert.ok(sx <= Math.max(W, W * R.DRAWN_GROW_CAP) + 1e-6 && sz <= Math.max(L * 1.08, L * R.DRAWN_GROW_CAP) + 1e-6, `size ${sx.toFixed(2)} × ${sz.toFixed(2)}`);
    assert.equal(r.headOnly, true);
    assert.ok(Math.abs(r.avatarTop - (r.seatY + R.HEAD_OUT)) < 1e-6, 'top HEAD_OUT above the body top');
    assert.ok(r.avatarBottom < r.seatY, 'the rest is inside the body');
    assert.equal(r.extraMeshes, 0, 'no wheels (or anything else) drawn outside the drawn body');
  });
}

test('GLB wheel metadata chooses one wheel set without changing the class body', () => {
  const body = (wheels) => {
    const root = new THREE.Group();
    root.userData.seoulislandVehicle = { wheels };
    root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 0.5, 2)));
    return root;
  };
  assert.equal(R.measure('gt4-strada-red', () => body('embedded')).extraMeshes, 0);
  assert.ok(R.measure('gt4-strada-red', () => body('template')).extraMeshes > 0);
});

test('kart: a drawn character is shown at least DRAWN_MIN_HEIGHT tall, not shrunk to the low kart frame', async () => {
  const model = await generateVehicle(frontBlob(), { view: 'front' });
  const r = R.measure('kart-red', () => mountBody(model));
  const [L, W] = r.dims, [sx, sy, sz] = r.size;
  const capped = sx >= W * R.DRAWN_GROW_CAP - 1e-6 || sz >= L * R.DRAWN_GROW_CAP - 1e-6;
  assert.ok(sy >= R.DRAWN_MIN_HEIGHT - 1e-6 || capped, `kart drawn height ${sy.toFixed(2)}`);
});

for (const carId of ['kart-red', 'gt4-strada-red', 'gt3-corsa-red', 'f1-ferrari']) {
  test(`${carId}: headOnly 면 머리 외 메시 숨김`, async () => {
    const model = await generateVehicle(frontBlob(), { view: 'front' });
    const r = R.seatedVisibility(carId, () => mountBody(model));
    assert.equal(r.headOnly, true);
    for (const name of ['head', 'hair', 'hat']) assert.equal(r.seated[name], true, `${name} shown`);
    for (const name of ['body', 'arm-1', 'arm1', 'hand-1', 'hand1', 'leg-1', 'leg1']) assert.equal(r.seated[name], false, `${name} hidden`);
    assert.ok(Object.values(r.reseated).every(Boolean), 'everything shown again off the drawn seat');
  });
}
