import test from 'node:test';
import assert from 'node:assert/strict';
import { generateVehicle } from '../src/vehicle/drawing3d/generate.js';
import { canonicalLook, newSticker } from '../src/vehicle/drawing3d/look.js';
import { checkMeshDoc, decodeLabels, decodeMask, encodeLabels, encodeMask, fromMeshDoc, modelFromSaved, toMeshDoc } from '../src/vehicle/drawing3d/meshDoc.js';

function picture() {
  const w = 600, h = 300, data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (x > 60 && x < 540 && y > 120 && y < 250) data.set([230, 60, 60, 255], i);
    if (x > 200 && x < 420 && y > 50 && y <= 120) data.set([60, 120, 230, 255], i);
  }
  return { width: w, height: h, data };
}

test('RLE round-trips labels and masks', () => {
  const labels = Int16Array.from([0, 0, 0, 1, 1, 2, 0, 0]);
  assert.deepEqual(encodeLabels(labels), [0, 3, 1, 2, 2, 1, 0, 2]);
  assert.deepEqual([...decodeLabels(encodeLabels(labels), 8)], [...labels]);
  const mask = Uint8Array.from([1, 1, 0, 0, 0, 1]);
  assert.deepEqual(encodeMask(mask), [0, 2, 3, 1]);           // 첫 값은 0 개수
  assert.deepEqual([...decodeMask(encodeMask(mask), 6)], [...mask]);
  assert.throws(() => decodeLabels([0, 3], 8), /labels-size/);
});

test('a generated vehicle saves to a compact doc and loads back to the same body', async () => {
  const model = await generateVehicle(picture());
  const doc = toMeshDoc(model);
  assert.deepEqual(checkMeshDoc(doc), []);
  const text = JSON.stringify(doc);
  assert.ok(text.length < 256 * 1024, `doc ${text.length} bytes under the server limit`);
  // 영역 번호는 서버 규칙과 같게: 값 < 영역 수, 개수 > 0, 합 = 칸 수
  const cells = doc.paint.width * doc.paint.height;
  let sum = 0;
  for (let i = 0; i < doc.paint.labels.length; i += 2) { assert.ok(doc.paint.labels[i] < doc.paint.regions.length); assert.ok(doc.paint.labels[i + 1] > 0); sum += doc.paint.labels[i + 1]; }
  assert.equal(sum, cells);
  const back = fromMeshDoc(JSON.parse(text));
  assert.equal(back.mesh.geometry.attributes.position.count, model.mesh.geometry.attributes.position.count);
  assert.deepEqual([...back.paint.labels], [...model.paint.labels]);
  assert.deepEqual([...back.paint.mask], [...model.paint.mask]);
  // 좌표는 소수 넷째 자리로 저장 → 크기 차이 0.001 m 미만
  for (const k of ['length', 'height', 'width']) assert.ok(Math.abs(back.size[k] - model.size[k]) < 1e-3, k);
});

test('saved look is re-applied; a look that does not fit the body falls back to the generated look', async () => {
  const model = await generateVehicle(picture());
  const look = canonicalLook({ ...model.look, regions: { ...model.look.regions, 0: '#123456' }, stickers: [newSticker('star-01')], finish: 'metallic' });
  const loaded = await modelFromSaved({ mesh: toMeshDoc(model), look });
  assert.equal(loaded.recovered, null);
  assert.equal(loaded.lookKept, true);
  assert.equal(loaded.model.look.finish, 'metallic');
  assert.equal(loaded.model.mesh.material[1].userData.finish, 'metallic');
  const misfit = await modelFromSaved({ mesh: toMeshDoc(model), look: { ...look, regions: { 9: '#000000' } } });
  assert.equal(misfit.lookKept, false);
  assert.equal(misfit.model.look.finish, 'matte');
});

test('failure recovery: broken doc → rebuild from the original drawing → default silhouette', async () => {
  const broken = { version: 1, aspect: 2, parts: [], paint: null };
  const regen = await modelFromSaved({ mesh: broken, look: null }, { loadSource: async () => picture() });
  assert.equal(regen.recovered, 'regenerated');
  assert.equal(regen.model.fallback, false);
  const noSource = await modelFromSaved({ mesh: broken, look: null }, { loadSource: async () => { throw new Error('404'); } });
  assert.equal(noSource.recovered, 'fallback');
  assert.ok(noSource.model.mesh.geometry.attributes.position.count > 0);
  // RLE 합이 틀린 문서도 같은 사다리
  const model = await generateVehicle(picture());
  const bad = toMeshDoc(model); bad.paint.labels = [0, 5];
  assert.equal((await modelFromSaved({ mesh: bad }, {})).recovered, 'fallback');
});

test('doc checks match the server limits', () => {
  assert.ok(checkMeshDoc({ version: 2 }).includes('version'));
  assert.ok(checkMeshDoc({ version: 1, aspect: 2, parts: [{ polygon: [[0, 0], [2, 0], [0, 1]] }], paint: { width: 4, height: 2, regions: [{ id: 0, color: '#ffffff', soft: '#ffffff' }] } }).includes('parts.0'));
  assert.ok(checkMeshDoc({ version: 1, aspect: 2, parts: [{ polygon: [[0, 0], [1, 0], [0, 1]] }], paint: { width: 999, height: 2 } }).includes('paint.size'));
});
