import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { REAL_CAR_MODELS, registerRealCar, resetRealCars } from '../src/game/realCars.js';
import { makeChassisBody } from '../src/game/vehicleChassis.js';
import { boxSideRegions, chassisSideRegions, chassisSidesDocumentV2, chassisTemplateFor, classifyPoint, inside } from '../src/vehicle/chassisSides.js';
import { chassisFitCasesV2, decalFit } from '../src/vehicle/decalFit.js';
import { decalSurfaceGeometry } from '../src/vehicle/vehicleAppearance.js';
import { MANIFEST } from '../src/vehicle/customization.js';

// 실제 차 모델 옆면 꾸미기 영역 (2단계): 차체 GLB 에서 뽑은 영역 · 마스크가 섬에 보이는 차와 맞는가
const parse = (file) => {
  const buf = fs.readFileSync(new URL(`../public/${file}`, import.meta.url));
  return new Promise((resolve, reject) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', (g) => resolve(g.scene), reject));
};
const shared = (path) => JSON.parse(fs.readFileSync(new URL(`../../shared/vehicle-customization/${path}`, import.meta.url), 'utf8'));
const registerAll = async () => { for (const [key, { file }] of Object.entries(REAL_CAR_MODELS)) registerRealCar(key, await parse(file)); };
const base = { stock: new Map() };
const W = 1024, H = 512, P = MANIFEST.projection;
const stock = (stockId, o) => ({ ref: { kind: 'stock', stockId }, side: 'left', rotation: 0, flipX: false, opacity: 1, ...o });
const doc = (decals) => ({ version: 1, templateCode: 'seoul-car', templateVersion: 1, bodyColor: '#3366CC', secondaryColor: '#FFFFFF', finish: 'matte', source: 'manual', decals });

test("'runs' shape: floor(y) row, [x0, x1) pixel spans", () => {
  const s = { shape: 'runs', y0: 10, rows: [[2, 5], [], [0, 1, 7, 9]] };
  assert.ok(inside(s, 2.0, 10.5) && inside(s, 4.99, 10.9));
  assert.ok(!inside(s, 5, 10.5) && !inside(s, 1.9, 10.5));
  assert.ok(!inside(s, 3, 11.2), 'empty row');
  assert.ok(inside(s, 0.5, 12.5) && inside(s, 8.2, 12.1) && !inside(s, 4, 12.1));
  assert.ok(!inside(s, 3, 9.99) && !inside(s, 3, 13), 'outside the rows');
});

test('without models (node default) every class keeps the box regions and template', () => {
  resetRealCars();
  for (const cls of ['OPEN', 'KEI', 'SEDAN', 'SUV', 'SPORTS']) assert.deepEqual(chassisSideRegions(cls, 'silver-gt'), boxSideRegions(cls));
  assert.equal(chassisTemplateFor('OPEN', base, 'city-roadster'), base);
  assert.equal(chassisTemplateFor('SPORTS', base, 'silver-gt').manifest.templateCode, 'seoul-sports');
});

test('shared chassis-sides.v2.json and fit cases v2 are exactly what the code builds from the GLBs', async () => {
  resetRealCars();
  try {
    await registerAll();
    assert.deepEqual(await chassisSidesDocumentV2(), shared('templates/chassis-sides.v2.json'));
    assert.deepEqual(chassisFitCasesV2(), shared('fixtures/chassis-fit-cases.v2.json'));
  } finally { resetRealCars(); }
});

test('every real model mask lies on its painted body (seen from both sides) and leaves out glass', async () => {
  resetRealCars();
  try {
    await registerAll();
    const ray = new THREE.Raycaster();
    for (const [key, { bodyClass }] of Object.entries(REAL_CAR_MODELS)) {
      const t = chassisTemplateFor(bodyClass, base, key);
      assert.equal(t.manifest.templateCode, `seoul-${bodyClass.toLowerCase()}-${key}`);
      assert.equal(t.realModel, key);
      const body = makeChassisBody(bodyClass, '#ffffff', { realModel: key }); body.updateMatrixWorld(true);
      const meshes = []; body.traverse((o) => o.isMesh && meshes.push(o));
      let mask = 0, off = 0, glass = 0;
      for (const sx of [3, -3]) for (let py = 4; py < H; py += 8) for (let px = 4; px < W; px += 8) {
        if (!t.masks.body.data[(py * W + px) * 4 + 3]) continue;
        mask++;
        ray.set(new THREE.Vector3(sx, P.yFromV.origin + ((py + 0.5) / H) * P.yFromV.span, P.zFromU.origin + ((px + 0.5) / W) * P.zFromU.span), new THREE.Vector3(-Math.sign(sx), 0, 0));
        const tag = ray.intersectObjects(meshes, false)[0]?.object.userData.meshTag;
        if (tag !== 'body' && tag !== 'secondary') off++;
        if (tag === 'protected-glass') glass++;
      }
      assert.ok(mask > 1000, `${key}: mask has area`);
      assert.ok(off / mask < 0.02, `${key}: ${(100 * off / mask).toFixed(1)}% of the mask is not painted body`);
      assert.ok(glass / mask < 0.005, `${key}: mask over glass`);
    }
  } finally { resetRealCars(); }
});

test('decal fit and 3D decal surface follow the real model, and supercars differ from the class default', async () => {
  resetRealCars();
  try {
    await registerAll();
    // 상점 슈퍼카(italia)가 차종 기본이기도 하다 · 박스 영역과는 다르다
    assert.notDeepEqual(chassisSideRegions('SPORTS', 'italia'), boxSideRegions('SPORTS'));
    assert.deepEqual(chassisSideRegions('SPORTS'), chassisSideRegions('SPORTS', 'italia'));
    // 슈퍼카 창 한가운데 스티커 → 창에 가림 · 문 가운데 → 맞음
    const R = chassisSideRegions('SPORTS', 'italia'), win = R.windows[0];
    // 창 칸 중 가장 넓은 구간의 가운데 (창 영역 끝은 차체 윤곽 밖일 수 있음)
    let wx = -1, wy = -1, best = 0;
    win.rows.forEach((row, i) => {
      for (let k = 0; k < row.length; k += 2) {
        const x = row[k] + Math.floor((row[k + 1] - row[k]) / 2);
        if (row[k + 1] - row[k] > best && classifyPoint(R, x + 0.5, win.y0 + i + 0.5) === 'window') { best = row[k + 1] - row[k]; wx = x; wy = win.y0 + i; }
      }
    });
    assert.ok(wx >= 0, 'a window pixel');
    const onGlass = decalFit(doc([stock('circle-01', { x: (wx + 0.5) / W, y: (wy + 0.5) / H, scale: 0.02 })]), 'SPORTS', null, 'italia');
    assert.equal(onGlass.ok, false);
    assert.equal(onGlass.problems[0].reason, 'window');
    assert.ok(decalFit(doc([stock('star-01', { x: 0.5, y: 0.66, scale: 0.08 })]), 'SPORTS', null, 'italia').ok);
    // 3D 스티커 면: 그 모델 마스크 칸에서만, 그 모델 차체 위에
    const t = chassisTemplateFor('SPORTS', base, 'italia');
    const geo = decalSurfaceGeometry(t.manifest, t.masks.body, 'left', null, 'italia');
    assert.ok(geo.index.count > 1000);
    geo.computeBoundingBox();
    const box = geo.boundingBox; // 왼쪽(+x) 면 · 슈퍼카 차체 안
    assert.ok(box.max.x < 0.85 && box.min.y > 0.05 && box.max.y < 0.85 && box.max.z < 1.35 && box.min.z > -1.35, JSON.stringify(box));
    // 지붕선 · 엔진 덮개 칸은 곡면을 따라 가운데를 조금 넘을 수 있다 (낮고 넓은 뒤 덮개) · 거의 다 왼쪽 면
    const pos = geo.attributes.position;
    let across = 0; for (let k = 0; k < pos.count; k++) if (pos.getX(k) < 0) across++;
    assert.ok(across / pos.count < 0.02, `${across}/${pos.count} vertices past the centre`);
  } finally { resetRealCars(); }
});
