import test from 'node:test';
import assert from 'node:assert/strict';
import { generateVehicle } from '../src/vehicle/drawing3d/generate.js';
import { setThickness } from '../src/vehicle/drawing3d/inflate.js';
import { mirrorAverage } from '../src/vehicle/drawing3d/twoView.js';
import { fillOutside } from '../src/vehicle/drawing3d/paintTexture.js';
import { fromMeshDoc, modelFromSaved, toMeshDoc } from '../src/vehicle/drawing3d/meshDoc.js';

// 3D 좌우 자동 대칭 (차고 차 · 탈것만, 보트는 그대로)
function canvas(w, h) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const img = { width: w, height: h, data };
  img.fill = (inside, c) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) data.set(c, (y * w + x) * 4); };
  return img;
}
const BLACK = [30, 30, 30, 255], RED = [230, 60, 60, 255], YELLOW = [250, 210, 40, 255];
const inE = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const ring = (cx, cy, rx, ry, t) => (x, y) => inE(cx, cy, rx, ry)(x, y) && !inE(cx, cy, rx - t, ry - t)(x, y);
// 삐뚤게 그린 앞모습: 빨간 몸 + 오른쪽 위에만 혹 · 검은 테두리 (crop 가운데가 몸 가운데보다 오른쪽)
function lopsided() {
  const img = canvas(320, 260);
  img.fill(inE(140, 140, 100, 90), RED); img.fill(inE(240, 70, 40, 40), RED);
  img.fill(ring(140, 140, 100, 90, 5), BLACK);
  return img;
}
function sidePic() { const img = canvas(500, 300); img.fill(inE(250, 175, 200, 105), YELLOW); return img; }
const front = (symmetric) => generateVehicle(lopsided(), { view: 'front', ...(symmetric === undefined ? {} : { symmetric }) });
const both = (symmetric) => generateVehicle(lopsided(), { view: 'both', sideImage: sidePic(), ...(symmetric === undefined ? {} : { symmetric }) });
const box = (m) => m.mesh.geometry.boundingBox;
// 높이 띠마다 |max.x + min.x| 중 가장 큰 값 (좌우가 같으면 0) — bbox 는 crop 가운데라 늘 맞으므로 띠로 본다
function lopsidedness(m, band) {
  const P = m.mesh.geometry.attributes.position, rows = new Map();
  for (let i = 0; i < P.count; i++) {
    const k = Math.floor(P.getY(i) / band), r = rows.get(k) ?? [Infinity, -Infinity];
    r[0] = Math.min(r[0], P.getX(i)); r[1] = Math.max(r[1], P.getX(i)); rows.set(k, r);
  }
  let worst = 0;
  for (const [lo, hi] of rows.values()) worst = Math.max(worst, Math.abs(lo + hi));
  return worst;
}
// 한 칸: 앞모습 격자 ≥ 72칸, 앞+옆 격자 64칸 → 긴 변 / 64 이면 둘 다 한 칸 이상
const cellOf = (m) => Math.max(m.size.width, m.size.height, m.size.length) / 64;

test('mirror average makes a grid row symmetric in place', () => {
  const d = Float32Array.from([1, 2, 3, 4, 10, 20, 30, 40]);
  mirrorAverage(d, 4, 2);
  assert.deepEqual([...d], [2.5, 2.5, 2.5, 2.5, 25, 25, 25, 25]);
});

test('front body: a lopsided drawing becomes left-right symmetric (bbox min.x ≈ −max.x within one cell)', async () => {
  const off = await front(), on = await front(true);
  assert.equal(on.symmetric, true);
  assert.equal(off.symmetric, false);
  const a = box(off), b = box(on), c = cellOf(on);
  assert.ok(Math.abs(b.min.x + b.max.x) <= c, `symmetric: ${b.min.x.toFixed(3)} / ${b.max.x.toFixed(3)} (cell ${c.toFixed(3)})`);
  const la = lopsidedness(off, 2 * c), lb = lopsidedness(on, 2 * c);
  assert.ok(la > 3 * c, `without symmetry the bump shows: ${la.toFixed(3)}`);
  assert.ok(lb <= c, `symmetric rows: ${lb.toFixed(3)} (cell ${c.toFixed(3)})`);
  console.log(`front: bbox x [${a.min.x.toFixed(3)}, ${a.max.x.toFixed(3)}] → [${b.min.x.toFixed(3)}, ${b.max.x.toFixed(3)}] · worst row |min+max| ${la.toFixed(3)} → ${lb.toFixed(4)} m · cell ${c.toFixed(3)}`);
});

test('front + side body: the front outline is mirrored too', async () => {
  const off = await both(), on = await both(true);
  assert.equal(on.view, 'both');
  const a = box(off), b = box(on), c = cellOf(on);
  assert.ok(Math.abs(b.min.x + b.max.x) <= c, `symmetric: ${b.min.x.toFixed(3)} / ${b.max.x.toFixed(3)} (cell ${c.toFixed(3)})`);
  const la = lopsidedness(off, 2 * c), lb = lopsidedness(on, 2 * c);
  assert.ok(la > 3 * c, `without symmetry the bump shows: ${la.toFixed(3)}`);
  assert.ok(lb <= c, `symmetric rows: ${lb.toFixed(3)} (cell ${c.toFixed(3)})`);
  console.log(`both: bbox x [${a.min.x.toFixed(3)}, ${a.max.x.toFixed(3)}] → [${b.min.x.toFixed(3)}, ${b.max.x.toFixed(3)}] · worst row |min+max| ${la.toFixed(3)} → ${lb.toFixed(4)} m · cell ${c.toFixed(3)}`);
});

test('symmetric: same drawing, same mesh', async () => {
  const [a, b] = [await front(true), await front(true)];
  assert.deepEqual([...a.mesh.geometry.attributes.position.array], [...b.mesh.geometry.attributes.position.array]);
  const [c, d] = [await both(true), await both(true)];
  assert.deepEqual([...c.mesh.geometry.attributes.position.array], [...d.mesh.geometry.attributes.position.array]);
});

test('symmetric texture: cells outside the outline take the inner paint, never the outline or background colour', async () => {
  // 테두리 빼기(stripBorder, 차고 기본)를 끄고 바깥 칸 채우기만 본다 — 테두리 빼기는 drawnOuterBorder.test.js
  const off = await front(), on = await generateVehicle(lopsided(), { view: 'front', symmetric: true, stripBorder: false });
  const { paint } = on, red = paint.regions.findIndex((r) => r.color.startsWith('#e') || parseInt(r.color.slice(1, 3), 16) > 180);
  const dark = paint.regions.findIndex((r) => parseInt(r.color.slice(1, 3), 16) < 90);
  assert.ok(red >= 0 && dark >= 0, 'red body and black outline regions');
  let outside = 0;
  for (let i = 0; i < paint.labels.length; i++) {
    if (paint.mask[i]) { assert.equal(paint.labels[i], off.paint.labels[i], 'inside cells keep their colour'); continue; }
    outside++;
    assert.equal(paint.labels[i], red, 'outside cells are the red body');
  }
  assert.ok(outside > 0);
  // 끄면 (예전) 바깥 칸 일부는 테두리 색으로 번져 있었다
  assert.ok([...off.paint.labels].some((l, i) => !off.paint.mask[i] && l === dark));
  // 두 번 해도 같다 · 안쪽 칠이 없으면 (선만) 실루엣 색을 쓴다
  assert.deepEqual([...fillOutside(paint).labels], [...paint.labels]);
  const lineOnly = { width: 3, height: 1, labels: Int16Array.from([0, 0, 0]), mask: Uint8Array.from([1, 0, 0]), regions: [{ id: 0, color: '#101010', soft: '#202020' }] };
  assert.deepEqual([...fillOutside(lineOnly).labels], [0, 0, 0]);
});

test('boat path is unchanged: no option = no symmetry, side bodies ignore the option', async () => {
  const plain = await front(), off = await front(false);
  assert.deepEqual([...plain.mesh.geometry.attributes.position.array], [...off.mesh.geometry.attributes.position.array]);
  assert.deepEqual([...plain.paint.labels], [...off.paint.labels]);
  const side = await generateVehicle(sidePic(), { view: 'side' }), sideOn = await generateVehicle(sidePic(), { view: 'side', symmetric: true });
  assert.equal(sideOn.symmetric, false);
  assert.deepEqual([...side.mesh.geometry.attributes.position.array], [...sideOn.mesh.geometry.attributes.position.array]);
  // 저장본 열기도 옵션 없이는 그대로 (보트 = ownBoat 는 옵션을 안 넘김)
  const doc = toMeshDoc(plain), { model } = await modelFromSaved({ mesh: doc, look: plain.look });
  assert.equal(model.symmetric, false);
  assert.deepEqual([...model.mesh.geometry.attributes.position.array], [...fromMeshDoc(doc).mesh.geometry.attributes.position.array]);
  assert.ok(lopsidedness(model, 2 * cellOf(model)) > 3 * cellOf(model), 'saved doc opened without the option keeps its drawn shape');
});

test('old saved docs open without errors and become symmetric; thickness rebuild keeps it', async () => {
  for (const old of [await front(), await both()]) {
    const doc = JSON.parse(JSON.stringify(toMeshDoc(old)));
    const look = { ...old.look, regions: { ...old.look.regions, 0: '#123456' } };
    const { model, recovered, lookKept } = await modelFromSaved({ mesh: doc, look }, { symmetric: true });
    assert.equal(recovered, null);
    assert.equal(lookKept, true);
    assert.equal(model.symmetric, true);
    const c = cellOf(model);
    assert.ok(lopsidedness(model, 2 * c) <= c);
    // 대칭 문서를 저장 → 다시 열기 = 같은 몸
    const again = fromMeshDoc(JSON.parse(JSON.stringify(toMeshDoc(model))), { symmetric: true });
    assert.deepEqual([...again.mesh.geometry.attributes.position.array], [...model.mesh.geometry.attributes.position.array]);
    assert.ok(setThickness(model, 1.3));
    assert.ok(lopsidedness(model, 2 * cellOf(model)) <= cellOf(model), 'still symmetric after thickness change');
  }
});
