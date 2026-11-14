import test from 'node:test';
import assert from 'node:assert/strict';
import { generateVehicle } from '../src/vehicle/drawing3d/generate.js';
import { buildPaintSource, MAX_REGIONS, quantize } from '../src/vehicle/drawing3d/paintTexture.js';
import { extractSilhouette } from '../src/vehicle/drawing3d/silhouette.js';
import { checkMeshDoc, encodeLabels, encodeMask, modelFromSaved, toMeshDoc } from '../src/vehicle/drawing3d/meshDoc.js';
import { validateLook } from '../src/vehicle/drawing3d/look.js';

// 6번: 사진 색 수 늘리기 (영역 6 → 12) · 손그림은 그린 색만큼 (선 가장자리 흐린 칸은 새 영역이 아니다)
const MAX_MESH_BYTES = 256 * 1024, MAX_LOOK_BYTES = 16 * 1024;   // 서버 DrawnVehicleRules 와 같은 한도

function canvas(w, h) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const img = { width: w, height: h, data };
  img.fill = (inside, c) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) data.set(c, (y * w + x) * 4); };
  return img;
}
const BLACK = [25, 25, 25, 255], RED = [230, 60, 60, 255], BLUE = [40, 90, 230, 255];
const inE = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const ring = (cx, cy, rx, ry, t) => (x, y) => inE(cx, cy, rx, ry)(x, y) && !inE(cx, cy, rx - t, ry - t)(x, y);
// 손그림 선 가장자리처럼 흐리게 (3×3 평균 = 안티에일리어싱)
function blur(img) {
  const { width: w, height: h, data } = img, out = new Uint8ClampedArray(data);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) for (let k = 0; k < 3; k++) {
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += data[((y + dy) * w + x + dx) * 4 + k];
    out[(y * w + x) * 4 + k] = s / 9;
  }
  data.set(out);
  return img;
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// 사진처럼: 옅은 회색 바탕 + 타원 몸 안에 색 띠 10가지 · 위아래 그늘 · 잡음 (결정적)
const PALETTE = [[200, 30, 50], [30, 60, 160], [240, 200, 40], [40, 150, 70], [250, 250, 250], [20, 20, 25], [150, 90, 40], [120, 40, 160], [90, 200, 220], [240, 130, 30]];
function photo(noise = 10, seed = 1) {
  const w = 640, h = 420, data = new Uint8ClampedArray(w * h * 4);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; data[i + 3] = 255;
    if (((x - 320) / 280) ** 2 + ((y - 210) / 170) ** 2 > 1) { data[i] = 235 + rnd() * 4; data[i + 1] = 238 + rnd() * 4; data[i + 2] = 240 + rnd() * 4; continue; }
    const band = Math.min(9, Math.floor((x - 40) / 56)), c = PALETTE[(band + (y > 250 ? 3 : 0)) % 10], shade = 1 - (y - 40) / 900;
    for (let k = 0; k < 3; k++) data[i + k] = c[k] * shade + rnd() * noise;
  }
  return { width: w, height: h, data };
}
const docBytes = (m) => JSON.stringify(toMeshDoc(m)).length;

test('limit is 12 regions (server DrawnVehicleRules.MAX_REGIONS)', () => {
  assert.equal(MAX_REGIONS, 12);
});

test('colourful photo → 7..12 regions, pastel kept, saved doc and look under the server limits', async () => {
  for (const noise of [0, 10, 40]) {
    const m = await generateVehicle(photo(noise), { view: 'front', symmetric: true });
    const n = m.paint.regions.length;
    const mesh = docBytes(m), look = JSON.stringify(m.look).length;
    console.log(`item6 photo noise ${noise}: regions ${n} · mesh ${mesh}B / ${MAX_MESH_BYTES}B · look ${look}B / ${MAX_LOOK_BYTES}B`);
    assert.ok(n >= 7 && n <= 12, `regions ${n}`);
    assert.ok(m.paint.regions.every((r) => /^#[0-9a-f]{6}$/.test(r.soft)), 'every region has a pastel (soft) colour');
    assert.deepEqual(checkMeshDoc(toMeshDoc(m)), []);
    assert.deepEqual(validateLook(m.look, n), []);
    assert.ok(mesh < MAX_MESH_BYTES / 4 && look < MAX_LOOK_BYTES / 16);
  }
  // 앞 + 옆 두 장 사진: 저장 문서 크기 (영역 지도 두 벌) · 아주 거친 잡음도 한도 안
  const both = await generateVehicle(photo(10), { view: 'both', sideImage: photo(10, 7), symmetric: true });
  const harsh = await generateVehicle(photo(160), { view: 'both', sideImage: photo(160, 7), symmetric: true });
  console.log(`item6 photo front+side: mesh ${docBytes(both)}B · harsh noise ${docBytes(harsh)}B / ${MAX_MESH_BYTES}B`);
  assert.deepEqual(checkMeshDoc(toMeshDoc(both)), []);
  assert.ok(docBytes(harsh) < MAX_MESH_BYTES * 0.75, 'speckles are cleaned, so even static stays well under the limit');
});

test('same photo, same regions (deterministic)', async () => {
  const a = await generateVehicle(photo(10), { view: 'front', symmetric: true }), b = await generateVehicle(photo(10), { view: 'front', symmetric: true });
  assert.deepEqual(a.paint.regions, b.paint.regions);
  assert.deepEqual([...a.paint.labels], [...b.paint.labels]);
});

// 손그림: 그린 색 수만큼. 차고(테두리 뺀) 영역 수는 이전(6색)과 같다 · 흐린 가장자리를 넣어도 영역이 늘지 않는다
//  (이전 6색 결과: 차고 1 · 1 · 2. 테두리를 빼지 않는 경로는 이전에 흐린 띠 2~3색이 더 붙었다 → 이제 그린 색만)
const DRAWINGS = {
  'red + black outline': { colors: [RED, BLACK], garage: 1, make: () => { const i = canvas(480, 300); i.fill(inE(240, 150, 200, 110), RED); i.fill(ring(240, 150, 200, 110, 8), BLACK); return i; } },
  'red only': { colors: [RED], garage: 1, make: () => { const i = canvas(480, 300); i.fill(inE(240, 150, 200, 110), RED); return i; } },
  'red + outline + blue window': { colors: [RED, BLACK, BLUE], garage: 2, make: () => { const i = canvas(480, 300); i.fill(inE(240, 150, 200, 110), RED); i.fill(ring(240, 150, 200, 110, 8), BLACK); i.fill(inE(240, 120, 60, 30), BLUE); return i; } },
};
test('hand drawings: as many regions as drawn colours (garage count same as before); anti-aliased line edges never become a region', () => {
  for (const [name, { colors, garage, make }] of Object.entries(DRAWINGS)) for (const aa of [false, true]) {
    const img = aa ? blur(blur(make())) : make(), sil = extractSilhouette(img);
    const plain = buildPaintSource(sil, img), car = buildPaintSource(sil, img, { stripBorder: true });
    const at = `${name}${aa ? ' (anti-aliased)' : ''}`;
    assert.equal(plain.regions.length, colors.length, `${at}: ${plain.regions.map((r) => r.color).join(' ')}`);
    assert.equal(car.regions.length, garage, `${at} garage: ${car.regions.map((r) => r.color).join(' ')}`);
    for (const r of plain.regions) assert.ok(colors.some((c) => dist(rgb(r.color), c) < 30), `${at}: ${r.color} is a drawn colour, not an edge blend`);
  }
});

test('outline-only drawing (anti-aliased) keeps exactly paper + line', () => {
  const img = canvas(480, 300); img.fill(ring(240, 150, 200, 110, 8), BLACK); blur(img);
  const p = buildPaintSource(extractSilhouette(img), img);
  assert.equal(p.regions.length, 2, p.regions.map((r) => r.color).join(' '));
  assert.ok(p.regions.some((r) => rgb(r.color)[0] > 230) && p.regions.some((r) => rgb(r.color)[0] < 50));
});

test('quantize: thin blend band between two colours merges; a wide middle colour stays', () => {
  const w = 60, h = 40, img = canvas(w, h), mask = new Uint8Array(w * h).fill(1);
  img.fill((x) => x < 29, [200, 40, 40, 255]); img.fill((x) => x > 30, [40, 40, 200, 255]); img.fill((x) => x >= 29 && x <= 30, [120, 40, 120, 255]);
  assert.equal(quantize(img, mask).centers.length, 2, 'two-cell blend band is an edge, not a colour');
  img.fill((x) => x >= 20 && x <= 40, [120, 40, 120, 255]);
  assert.equal(quantize(img, mask).centers.length, 3, 'a wide purple stripe is a real colour');
});

test('old 6-region saved doc (made before the 12 limit) still opens and keeps its colours; 13 is refused', async () => {
  const w = 12, h = 6, labels = new Int16Array(w * h).map((_, i) => Math.floor((i % w) / 2));
  const colors = ['#e63c3c', '#285ae6', '#ffd84a', '#3c963c', '#191919', '#ffffff'];
  const mesh = {
    version: 1, aspect: 2, source: 'silhouette', reason: null,
    parts: [{ polygon: [[0, 1], [0, 0], [1, 0], [1, 1]] }],
    paint: { width: w, height: h, edge: 0, regions: colors.map((c, id) => ({ id, color: c, soft: c })), labels: encodeLabels(labels), mask: encodeMask(new Uint8Array(w * h).fill(1)) },
  };
  assert.deepEqual(checkMeshDoc(mesh), []);
  const look = { version: 1, regions: Object.fromEntries(colors.map((c, i) => [String(i), c])), edge: null, pattern: null, stickers: [], finish: 'matte' };
  const { model, recovered, lookKept } = await modelFromSaved({ mesh, look });
  assert.equal(recovered, null);
  assert.ok(lookKept);
  assert.deepEqual(model.paint.regions.map((r) => r.color), colors);
  const thirteen = { ...mesh, paint: { ...mesh.paint, regions: Array.from({ length: 13 }, (_, id) => ({ id, color: '#123456', soft: '#123456' })) } };
  assert.ok(checkMeshDoc(thirteen).some((e) => e.endsWith('paint.regions')), checkMeshDoc(thirteen).join(','));
});
