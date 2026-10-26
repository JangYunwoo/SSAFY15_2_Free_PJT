import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyLook, generateVehicle } from '../src/vehicle/drawing3d/generate.js';
import { setPuff } from '../src/vehicle/drawing3d/inflate.js';
import { TWO_MAX, twoViewSize } from '../src/vehicle/drawing3d/twoView.js';
import { chassisFor, MAX_TOP, mountBody } from '../src/vehicle/drawing3d/chassis.js';
import { checkMeshDoc, fromMeshDoc, modelFromSaved, toMeshDoc } from '../src/vehicle/drawing3d/meshDoc.js';
import { defaultLook } from '../src/vehicle/drawing3d/look.js';

// 앞모습 + 옆모습 두 장 → 한 입체
function canvas(w, h) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const img = { width: w, height: h, data };
  img.fill = (inside, c) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) data.set(c, (y * w + x) * 4); };
  return img;
}
const YELLOW = [250, 210, 40, 255], BLACK = [30, 30, 30, 255], RED = [230, 60, 60, 255], BLUE = [60, 110, 230, 255];
const inE = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
// 앞: 동그란 몸 + 귀 (가로 ≈ 세로) · 옆: 길쭉한 몸 (가로 ≈ 세로 × 1.8)
function frontPic() { const img = canvas(300, 300); img.fill(inE(150, 170, 110, 110), YELLOW); img.fill(inE(90, 70, 20, 50), YELLOW); img.fill(inE(210, 70, 20, 50), YELLOW); img.fill(inE(120, 160, 10, 12), BLACK); img.fill(inE(180, 160, 10, 12), BLACK); return img; }
function sidePic() { const img = canvas(500, 300); img.fill(inE(250, 175, 200, 105), YELLOW); img.fill(inE(120, 70, 18, 45), YELLOW); img.fill(inE(420, 150, 30, 20), RED); return img; }
const both = (puff) => generateVehicle(frontPic(), { view: 'both', sideImage: sidePic(), puff });

function boundaryEdges(geometry) {
  const idx = geometry.index.array, count = new Map();
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = idx[t + e], b = idx[t + (e + 1) % 3], k = a < b ? `${a},${b}` : `${b},${a}`;
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  let open = 0;
  for (const c of count.values()) if (c === 1) open++;
  return open;
}

test('two views: one closed body whose front looks like the front drawing and side like the side drawing', async () => {
  const model = await both();
  assert.equal(model.kind, 'inflate');
  assert.equal(model.view, 'both');
  const g = model.mesh.geometry;
  assert.equal(boundaryEdges(g), 0, 'closed');
  const s = g.boundingBox.getSize(new THREE.Vector3());
  const want = twoViewSize(model.aspect, model.side.aspect);
  assert.ok(Math.abs(s.x - want.width) < 0.12 && Math.abs(s.y - want.height) < 0.12 && Math.abs(s.z - want.length) < 0.12, `size ${s.toArray().map((v) => v.toFixed(2))} want ${Object.values(want).map((v) => v.toFixed(2))}`);
  assert.ok(s.z > s.x * 1.3, 'long like the side drawing, narrow like the front drawing');
  assert.ok(s.x <= TWO_MAX.width + 0.05 && s.y <= TWO_MAX.height + 0.05 && s.z <= TWO_MAX.length + 0.05);
  assert.ok(Math.abs(g.boundingBox.min.y) < 1e-6, 'floor at y=0');
  // 노멀이 바깥: 가장 높은 점의 노멀은 위를 봄
  const P = g.attributes.position, N = g.attributes.normal;
  let top = 0;
  for (let i = 1; i < P.count; i++) if (P.getY(i) > P.getY(top)) top = i;
  assert.ok(N.getY(top) > 0.3, 'normals point outward');
  // 앞 · 옆 무게: 앞을 보는 면은 앞 그림, 옆을 보는 면은 옆 그림
  const fw = g.attributes.aFrontW, sw = g.attributes.aSideW;
  let front = 0, side = 0;
  for (let i = 0; i < P.count; i++) { if (N.getZ(i) > 0.9) front = Math.max(front, fw.getX(i)); if (Math.abs(N.getX(i)) > 0.9) side = Math.max(side, sw.getX(i)); }
  assert.ok(front > 0.9 && side > 0.9);
});

test('two views: side colours follow the front regions in customizing; deterministic', async () => {
  const model = await both();
  const yellow = model.paint.regions.findIndex((r) => parseInt(r.color.slice(1, 3), 16) > 200 && parseInt(r.color.slice(5, 7), 16) < 120);
  applyLook(model, { ...defaultLook(model.paint), regions: { ...defaultLook(model.paint).regions, [yellow]: '#336699' } });
  const px = model.sideTexture.image.data;
  let blue = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] === 0x33 && px[i + 1] === 0x66 && px[i + 2] === 0x99) blue++;
  assert.ok(blue > px.length / 4 * 0.3, 'the side body turned blue too');
  const again = await both();
  assert.deepEqual(Array.from(again.mesh.geometry.attributes.position.array.slice(0, 300)), Array.from(model.mesh.geometry.attributes.position.array.slice(0, 300)));
});

test('two views: hidden wheels, collider follows the body, under the height limit; puff rebuilds', async () => {
  const model = await both();
  const tpl = chassisFor(model);
  assert.equal(tpl.attachment.hideWheels, true);
  const bb = new THREE.Box3().setFromObject(mountBody(model, tpl));
  assert.ok(bb.max.y <= MAX_TOP + 1e-6);
  assert.ok(tpl.size.length >= bb.max.z - bb.min.z - 1e-6);
  const w0 = model.size.length;
  assert.equal(setPuff(model, 'flat'), true);
  assert.equal(boundaryEdges(model.mesh.geometry), 0);
  assert.ok(model.size.length > 0 && Math.abs(model.size.length - w0) < 0.3);
});

test('two views: saves the side drawing too and reloads; missing side falls back to the front alone', async () => {
  const model = await both();
  const doc = toMeshDoc(model);
  assert.equal(doc.view, 'both');
  assert.ok(doc.side && doc.side.parts.length && doc.side.paint.labels.length);
  assert.deepEqual(checkMeshDoc(doc), []);
  assert.ok(checkMeshDoc({ ...doc, side: undefined }).includes('side'));
  assert.ok(checkMeshDoc({ ...doc, view: 'front' }).includes('side'), 'side only with both');
  const again = fromMeshDoc(JSON.parse(JSON.stringify(doc)));
  assert.equal(again.view, 'both');
  assert.ok(Math.abs(again.size.length - model.size.length) < 0.02);
  const loaded = await modelFromSaved({ mesh: doc, look: defaultLook(model.paint) });
  assert.equal(loaded.lookKept, true);
  const lone = await generateVehicle(frontPic(), { view: 'both', sideImage: canvas(200, 100) });
  assert.equal(lone.view, 'front');
  assert.ok(lone.notice);
});

test('two views: a broken saved doc is rebuilt from both kept drawings (front + side source)', async () => {
  const model = await both();
  const doc = { ...toMeshDoc(model), parts: [] };   // 깨진 문서
  const out = await modelFromSaved({ mesh: doc, look: null }, { loadSource: async () => frontPic(), loadSide: async () => sidePic() });
  assert.equal(out.recovered, 'regenerated');
  assert.equal(out.model.view, 'both');
  const lone = await modelFromSaved({ mesh: doc, look: null }, { loadSource: async () => frontPic() });
  assert.equal(lone.model.view, 'front', 'no side source → front alone');
});

// ---- 1025 #2: 앞 + 옆도 같은 두께 − / + (폭 · 단면 지수) · 바퀴 넣기 ----
import { setThickness } from '../src/vehicle/drawing3d/inflate.js';

test('two views: thickness widens and fills the body, rebuilt closed; wheels show and save', async () => {
  const model = await both();
  const base = { ...model.size }, geo = model.mesh.geometry;
  const volume = (g) => { const P = g.attributes.position, I = g.index.array; let v = 0; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); for (let t = 0; t < I.length; t += 3) { a.fromBufferAttribute(P, I[t]); b.fromBufferAttribute(P, I[t + 1]); c.fromBufferAttribute(P, I[t + 2]); v += a.dot(b.cross(c)) / 6; } return Math.abs(v); };
  const v0 = volume(geo);
  assert.equal(setThickness(model, 1.5), true);
  assert.equal(model.mesh.geometry, geo, 'same geometry object');
  assert.equal(boundaryEdges(geo), 0);
  assert.ok(model.size.width > base.width && model.size.width <= TWO_MAX.width + 0.05, `width ${model.size.width} vs ${base.width}`);
  assert.ok(volume(geo) > v0 * 1.15, 'fuller body');
  setThickness(model, 0.3);
  assert.ok(model.size.width < base.width && volume(geo) < v0 * 0.8, 'thin body');
  model.wheels = true;
  assert.equal(chassisFor(model).attachment.hideWheels, undefined);
  const doc = JSON.parse(JSON.stringify(toMeshDoc(model)));
  assert.deepEqual([doc.thickness, doc.wheels], [0.3, true]);
  assert.deepEqual(checkMeshDoc(doc), []);
  const again = fromMeshDoc(doc);
  assert.deepEqual([again.thickness, again.wheels], [0.3, true]);
  assert.ok(Math.abs(again.size.width - model.size.width) < 0.02);
});
