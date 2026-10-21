import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { extractSilhouette, polygonArea, traceOutline, components } from '../src/vehicle/drawing3d/silhouette.js';
import { buildPaintSource, quantize } from '../src/vehicle/drawing3d/paintTexture.js';
import { generateVehicle, fallbackModel, STEPS } from '../src/vehicle/drawing3d/generate.js';
import { bodySize, BODY_MAX_HEIGHT } from '../src/vehicle/drawing3d/extrude.js';
import { chassisFor, mountBody, RIDE_HEIGHT } from '../src/vehicle/drawing3d/chassis.js';
import { checkDimensions, sniffImageType } from '../src/vehicle/drawing3d/imageInput.js';
import { DEFAULT_TEMPLATE } from '../src/game/car.js';

// ---------- 그림 만들기 도우미 (흰 바탕 RGBA) ----------
function canvas(w, h, bg = [255, 255, 255, 255]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(bg, i * 4);
  const img = { width: w, height: h, data };
  img.set = (x, y, c) => { if (x >= 0 && y >= 0 && x < w && y < h) data.set(c, (y * w + x) * 4); };
  img.fill = (inside, c) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) img.set(x, y, c); };
  return img;
}
const RED = [230, 60, 60, 255], BLACK = [30, 30, 30, 255], YELLOW = [250, 210, 40, 255];
const ellipse = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const ring = (cx, cy, rx, ry, t) => (x, y) => ellipse(cx, cy, rx, ry)(x, y) && !ellipse(cx, cy, rx - t, ry - t)(x, y);
const measure = (o) => { const b = new THREE.Box3().setFromObject(o); return { min: b.min, max: b.max, size: b.getSize(new THREE.Vector3()) }; };

test('a filled ball on white becomes one round part with aspect ~1', () => {
  const img = canvas(400, 400); img.fill(ellipse(200, 200, 120, 120), RED);
  const s = extractSilhouette(img);
  assert.equal(s.ok, true);
  assert.equal(s.parts.length, 1);
  const [x0, y0, x1, y1] = s.crop;
  assert.ok(Math.abs((x1 - x0) / (y1 - y0) - 1) < 0.08);
  assert.ok(s.fill > 0.7 && s.fill < 0.85, `fill ${s.fill}`); // 원 / 정사각 ≈ 0.785
  for (const [u, v] of s.parts[0].polygon) assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1);
});

// 윤곽선만 그린 그림(피카츄 테두리처럼): 닫혀 있으면 안쪽까지 통째로 몸통
test('an outline-only closed drawing is filled solid, keeping its interior colour as a region', () => {
  const img = canvas(480, 320); img.fill(ring(240, 160, 180, 110, 6), BLACK);
  const s = extractSilhouette(img);
  assert.equal(s.ok, true);
  assert.ok(s.fill > 0.7, `fill ${s.fill}`);
  const paint = buildPaintSource(s, img);
  // 흰 안쪽(넓음)이 영역 0, 검은 테두리가 다른 영역
  assert.ok(paint.regions.length >= 2);
  assert.ok(paint.regions[0].color.startsWith('#f') || paint.regions[0].color === '#ffffff', paint.regions[0].color);
  // 두께 면은 검은 테두리가 아니라 몸통(흰 안쪽) 색
  assert.equal(paint.edge, 0);
});

test('the thickness colour follows a coloured edge but skips a black outline', () => {
  const img = canvas(480, 320);
  img.fill(ellipse(240, 160, 180, 110), YELLOW);
  img.fill(ring(240, 160, 180, 110, 5), BLACK);
  const paint = buildPaintSource(extractSilhouette(img), img);
  const edge = paint.regions[paint.edge].color;
  assert.ok(parseInt(edge.slice(1, 3), 16) > 200, `edge ${edge} should be yellow, not black`);
});

test('a small gap in the outline is closed', () => {
  const img = canvas(480, 320);
  img.fill((x, y) => ring(240, 160, 180, 110, 6)(x, y) && !(x > 236 && x < 244 && y < 100), BLACK);
  assert.equal(extractSilhouette(img).ok, true);
});

test('blank, noisy and open-scribble drawings fail with a reason instead of throwing', () => {
  assert.deepEqual(extractSilhouette(canvas(300, 200)), { ok: false, reason: 'empty' });
  const noise = canvas(200, 200); let seed = 7;
  noise.fill(() => true, [0, 0, 0, 255]);
  for (let i = 0; i < noise.data.length; i += 4) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; noise.data[i] = seed & 255; noise.data[i + 1] = (seed >> 8) & 255; noise.data[i + 2] = (seed >> 16) & 255; }
  assert.equal(extractSilhouette(noise).reason, 'no-background');
  const scribble = canvas(600, 400);
  for (let k = 0; k < 6; k++) scribble.fill((x, y) => Math.abs(y - (60 + k * 55) - 0.25 * x) < 2 && x > 40 && x < 560, BLACK);
  assert.equal(extractSilhouette(scribble).reason, 'scribble');
});

test('a transparent PNG cut-out is read from alpha', () => {
  const img = canvas(300, 200, [0, 0, 0, 0]); img.fill(ellipse(150, 100, 120, 60), YELLOW);
  const s = extractSilhouette(img);
  assert.equal(s.ok, true);
  const [x0, y0, x1, y1] = s.crop;
  assert.ok(Math.abs((x1 - x0) / (y1 - y0) - 2) < 0.15);
});

test('separately drawn wheels are kept as extra parts', () => {
  const img = canvas(600, 400);
  img.fill((x, y) => x > 100 && x < 500 && y > 120 && y < 260, RED);
  img.fill(ellipse(180, 310, 40, 40), BLACK); img.fill(ellipse(420, 310, 40, 40), BLACK);
  const s = extractSilhouette(img);
  assert.equal(s.ok, true);
  assert.equal(s.parts.length, 3);
});

test('outline tracing walks a closed, non-degenerate boundary', () => {
  const w = 6, h = 5, mask = new Uint8Array(w * h);
  for (const [x, y] of [[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [1, 3]]) mask[y * w + x] = 1; // L 모양
  const { labels, parts } = components(mask, w, h);
  const poly = traceOutline(labels, w, h, parts[0].id);
  assert.equal(Math.abs(polygonArea(poly)), 6); // 칸 6개
});

test('quantize merges near-identical colours and orders regions by area', () => {
  const img = canvas(10, 10), mask = new Uint8Array(100).fill(1);
  img.fill((x) => x < 7, [200, 40, 40, 255]); img.fill((x) => x >= 7, [205, 42, 38, 255]);
  const { centers } = quantize(img, mask);
  assert.equal(centers.length, 1);
});

// ---------- 3D ----------
test('generateVehicle reports every step and returns a floored, front-facing body within the collider width', async () => {
  const img = canvas(600, 300);
  // 앞(왼쪽)이 키 큰 모양: 왼쪽 절반은 높고 오른쪽 절반은 낮다
  img.fill((x, y) => x > 60 && x < 300 && y > 60 && y < 260, RED);
  img.fill((x, y) => x >= 300 && x < 540 && y > 180 && y < 260, RED);
  const seen = [];
  const model = await generateVehicle(img, { onStep: (id) => seen.push(id) });
  assert.deepEqual(seen, STEPS.map((s) => s.id));
  assert.equal(model.fallback, false);
  const m = measure(model.mesh);
  assert.ok(Math.abs(m.min.y) < 1e-6, 'floor at y=0');
  assert.ok(m.size.x <= DEFAULT_TEMPLATE.size.width, `width ${m.size.x}`);
  assert.ok(Math.abs(m.min.z + m.max.z) < 0.05, 'centred along length');
  // 앞(+z) 쪽 정점이 더 높다
  const pos = model.mesh.geometry.attributes.position;
  let frontTop = 0, backTop = 0;
  for (let i = 0; i < pos.count; i++) { if (pos.getZ(i) > 0.5) frontTop = Math.max(frontTop, pos.getY(i)); if (pos.getZ(i) < -0.5) backTop = Math.max(backTop, pos.getY(i)); }
  assert.ok(frontTop > backTop + 0.3, `front ${frontTop} back ${backTop}`);
  assert.ok(model.texture.isTexture && model.paint.regions.length >= 1);
});

test('a blank drawing still yields a rideable default silhouette (fallback, no throw)', async () => {
  const model = await generateVehicle(canvas(300, 200));
  assert.equal(model.fallback, true);
  assert.equal(model.reason, 'empty');
  assert.ok(model.mesh.geometry.attributes.position.count > 0);
});

test('a tall drawing (toilet, bottle) is capped at the max body height', () => {
  const { length, height } = bodySize(0.5);
  assert.equal(height, BODY_MAX_HEIGHT);
  assert.ok(Math.abs(length - BODY_MAX_HEIGHT * 0.5) < 1e-9);
});

test('even the tallest body stays under the verified overpass clearance with the ride height', async () => {
  const img = canvas(200, 600); img.fill((x, y) => x > 50 && x < 150 && y > 50 && y < 550, RED);
  const model = await generateVehicle(img);
  assert.ok(measure(mountBody(model)).max.y <= 1.36 + 1e-6);
});

test('a white object drawn on white without an outline is still found', () => {
  const img = canvas(360, 520);
  img.fill((x, y) => x > 200 && x < 320 && y > 40 && y < 300, [235, 240, 248, 255]);
  img.fill(ellipse(180, 330, 150, 70), [245, 245, 250, 255]);
  const s = extractSilhouette(img);
  assert.equal(s.ok, true);
});

test('generation can be cancelled', async () => {
  const ac = new AbortController(); ac.abort();
  assert.deepEqual(await generateVehicle(canvas(100, 100), { signal: ac.signal }), { cancelled: true });
});

// ---------- 섀시 연결 ----------
test('the chassis interface keeps the default collider and seat, and lifts the body by the ride height', () => {
  const model = fallbackModel('empty');
  const tpl = chassisFor(model);
  assert.deepEqual(tpl.size, DEFAULT_TEMPLATE.size);
  assert.deepEqual(tpl.attachment.wheels, DEFAULT_TEMPLATE.attachment.wheels);
  assert.deepEqual(tpl.physics, DEFAULT_TEMPLATE.physics);
  const custom = chassisFor(model, { physics: { maxSpeed: 12.5 } });
  assert.equal(custom.physics.maxSpeed, 12.5);
  assert.equal(custom.physics.steer, DEFAULT_TEMPLATE.physics.steer);
  const body = mountBody(model, tpl);
  assert.ok(Math.abs(measure(body).min.y - RIDE_HEIGHT) < 1e-6);
});

// ---------- 업로드 검사 ----------
test('upload sniffing trusts magic bytes, not names', () => {
  assert.equal(sniffImageType([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png');
  assert.equal(sniffImageType([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg');
  assert.equal(sniffImageType([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]), 'image/webp');
  assert.equal(sniffImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg">')), null);
  assert.equal(sniffImageType(new TextEncoder().encode('GIF89a')), null);
  assert.deepEqual(checkDimensions(32, 400), { ok: false, code: 'too-small' });
  assert.deepEqual(checkDimensions(5000, 4000), { ok: false, code: 'too-many-pixels' });
  assert.deepEqual(checkDimensions(768, 512), { ok: true });
});
