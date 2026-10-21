import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { composite, compositeBoth, rawRgbaSha256, CompositeError } from '../src/vehicle/compositor.js';
import { trig, inverse, forward, corners, boundingBox, hitTest, topDecalAt, screenToTemplate, templateToScreen, renderSize } from '../src/vehicle/decalTransform.js';
import { defaultCustomization } from '../src/vehicle/customization.js';
import { sharedJson, template, VEHICLE } from './vehicleTestUtil.js';

const CASES = sharedJson('fixtures/composite-cases.v1.json').cases;
const GOLDEN = JSON.parse(readFileSync(new URL('./fixtures/vehicle-golden-hashes.json', import.meta.url), 'utf8'));
const W = 1024, H = 512;
const px = (buf, x, y) => [...buf.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)];
const decal = (stockId, o = {}) => ({ ref: { kind: 'stock', stockId }, side: 'left', x: 0.5, y: 0.6, scale: 0.1, rotation: 0, flipX: false, opacity: 1, ...o });
const doc = (o = {}) => ({ ...defaultCustomization(VEHICLE), bodyColor: '#C61E32', secondaryColor: '#111111', ...o });
// 단색 업로드 decal (테스트용)
const solid = (w, h, rgba) => { const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) data.set(rgba, i * 4); return { width: w, height: h, data, tint: 'none' }; };

// ---------- 좌표 변환 ----------
test('trig is exact for multiples of 90 and 1e-9 quantized otherwise', () => {
  assert.deepEqual(trig(0), [1, 0]); assert.deepEqual(trig(90), [0, 1]); assert.deepEqual(trig(-90), [0, -1]);
  assert.deepEqual(trig(-180), [-1, 0]); assert.deepEqual(trig(180), [-1, 0]);
  const [c, s] = trig(30);
  assert.equal(c, Math.round(Math.cos(Math.PI / 6) * 1e9) / 1e9); assert.equal(s, 0.5);
});

test('center anchor, scale with aspect ratio, clockwise rotation and flipX', () => {
  const img = { width: 200, height: 100 };
  const d = decal('x', { x: 0.25, y: 0.5, scale: 0.2 });
  // 중심: 이미지 가운데 texel 은 (x·W, y·H)
  assert.deepEqual(forward(d, img, 100, 50), [256, 256]);
  // 폭 = scale·W, 높이는 종횡비 그대로
  assert.deepEqual(renderSize(d, img), { w: 204.8, h: 102.4 });
  const [tl, tr, br] = corners(d, img);
  assert.ok(Math.abs(tr[0] - tl[0] - 204.8) < 1e-9 && Math.abs(br[1] - tr[1] - 102.4) < 1e-9);
  // 시계 방향 +90: 이미지 오른쪽(+x)이 템플릿 아래(+y)로
  const r = { ...d, rotation: 90 };
  const [ex, ey] = forward(r, img, 200, 50);
  assert.ok(Math.abs(ex - 256) < 1e-9 && Math.abs(ey - (256 + 102.4)) < 1e-9);
  // flipX: 이미지 왼쪽 끝이 오른쪽으로
  const f = { ...d, flipX: true };
  assert.deepEqual(forward(f, img, 0, 50), forward(d, img, 200, 50));
  // 역변환은 정변환의 반대
  for (const dd of [d, r, f, { ...d, rotation: -37.5, flipX: true }]) {
    const [X, Y] = forward(dd, img, 33, 71);
    const [ix, iy] = inverse(dd, img, X, Y);
    assert.ok(Math.abs(ix - 33) < 1e-6 && Math.abs(iy - 71) < 1e-6);
  }
});

test('bounding box, hit test, top-most decal and screen ↔ template mapping', () => {
  const img = { width: 100, height: 100 };
  const a = decal('a', { x: 0.5, y: 0.5, scale: 0.1 }), b = decal('b', { x: 0.52, y: 0.5, scale: 0.1 }), c = decal('c', { side: 'right', x: 0.5, y: 0.5 });
  const bb = boundingBox(a, img);
  assert.ok(bb.x0 <= 512 - 51.2 && bb.x1 >= 512 + 51.2 && bb.y0 <= 256 - 51.2 && bb.y1 >= 256 + 51.2);
  assert.equal(hitTest(a, img, 512, 256), true);
  assert.equal(hitTest(a, img, 600, 256), false);
  const list = [a, b, c];
  assert.equal(topDecalAt(list, 'left', () => img, 515, 256), 1); // 배열 뒤가 위
  assert.equal(topDecalAt(list, 'left', () => img, 470, 256), 0);
  assert.equal(topDecalAt(list, 'right', () => img, 515, 256), 2);
  assert.equal(topDecalAt(list, 'left', () => img, 10, 10), -1);
  const rect = { left: 100, top: 50, width: 512, height: 256 };
  assert.deepEqual(screenToTemplate(356, 178, rect), [512, 256]);
  assert.deepEqual(templateToScreen(512, 256, rect), [356, 178]);
});

// ---------- 합성 ----------
test('every composite-cases probe (independent Python implementation) matches exactly', async () => {
  const T = await template();
  let n = 0;
  for (const c of CASES) {
    const out = compositeBoth(T, c.customization);
    for (const p of c.probes) { assert.deepEqual(px(out[p.side], p.px, p.py), p.rgba, `${c.name} ${p.side} (${p.px},${p.py})`); n++; }
  }
  assert.equal(n, CASES.reduce((s, c) => s + c.probes.length, 0));
  assert.ok(n >= 90);
});

test('golden raw RGBA SHA-256 lock for every case and side', async () => {
  const T = await template();
  assert.deepEqual(Object.keys(GOLDEN.cases).sort(), CASES.map((c) => c.name).sort());
  for (const c of CASES) for (const side of ['left', 'right']) {
    assert.equal(await rawRgbaSha256(composite(T, c.customization, side)), GOLDEN.cases[c.name][side], `${c.name} ${side}`);
    // 통합 리드가 shared fixture 에 옮긴 정본 해시와 frontend 잠금 값이 같아야 한다
    assert.equal(c.expectedRawRgbaSha256[side], GOLDEN.cases[c.name][side], `shared ${c.name} ${side}`);
  }
});

test('the same JSON composes to the same raw RGBA hash twice', async () => {
  const T = await template();
  const d = doc({ finish: 'metallic', decals: [decal('stripe-01', { rotation: 33.3, scale: 0.4 }), decal('heart-01', { flipX: true, opacity: 0.7 })] });
  const a = await rawRgbaSha256(composite(T, structuredClone(d), 'left'));
  const b = await rawRgbaSha256(composite(T, structuredClone(d), 'left'));
  assert.equal(a, b);
});

test('outside the body mask every channel is 0, inside alpha is 255 (several composites)', async () => {
  const T = await template();
  const body = T.masks.body.data;
  const docs = [doc(), doc({ finish: 'glossy', decals: [decal('checker-01', { x: 0.02, y: 0.45, scale: 0.5 }), decal('flame-01', { x: 0.9, y: 0.2, scale: 1, rotation: 45 })] }),
    doc({ finish: 'metallic', decals: [decal('stripe-01', { side: 'right', x: 0.5, y: 0.9, scale: 1, rotation: 90 })] })];
  for (const d of docs) for (const side of ['left', 'right']) {
    const out = composite(T, d, side);
    for (let i = 0; i < W * H; i++) {
      if (body[i * 4 + 3]) assert.equal(out[i * 4 + 3], 255);
      else if (out[i * 4] | out[i * 4 + 1] | out[i * 4 + 2] | out[i * 4 + 3]) assert.fail(`(${i % W}, ${Math.floor(i / W)}) outside mask is not 0`);
    }
  }
});

test('protected pixels are identical across very different customizations', async () => {
  const T = await template();
  const prot = T.masks.protected.data;
  const a = composite(T, doc(), 'left');
  const b = composite(T, doc({ bodyColor: '#00FF00', secondaryColor: '#0000FF', finish: 'metallic', decals: [decal('circle-01', { x: 307 / W, y: 380 / H, scale: 0.4 }), decal('checker-01', { x: 0.03, y: 0.6, scale: 0.3 })] }), 'left');
  let count = 0;
  for (let i = 0; i < W * H; i++) if (prot[i * 4 + 3]) { count++; for (let c = 0; c < 4; c++) assert.equal(a[i * 4 + c], b[i * 4 + c]); }
  assert.ok(count > 1000);
});

test('left and right are separate, unmirrored templates: front is image right on both', async () => {
  const T = await template();
  const mark = solid(40, 40, [0, 255, 0, 255]);
  const d = doc({ decals: [{ ref: { kind: 'upload', fileId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d' }, side: 'right', x: 0.65, y: 0.6, scale: 0.05, rotation: 0, flipX: false, opacity: 1 }] });
  const uploads = new Map([['9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', mark]]);
  const right = composite(T, d, 'right', { uploads }), left = composite(T, d, 'left', { uploads });
  // right 면 x=0.65 (전방 쪽)에만 decal, 반전 없음 · left 면은 그대로
  assert.deepEqual(px(right, 666, 307).slice(0, 3).map((v) => v > 200), [false, true, false]);
  assert.notDeepEqual(px(right, 358, 307), px(right, 666, 307));
  assert.deepEqual(px(left, 666, 307), px(composite(T, doc(), 'left'), 666, 307));
});

test('opacity blends straight over the paint and z-order puts later decals on top', async () => {
  const T = await template();
  const uploads = new Map([['aaaaaaaa-0000-4000-8000-000000000001', solid(20, 20, [0, 0, 255, 255])], ['aaaaaaaa-0000-4000-8000-000000000002', solid(20, 20, [0, 255, 0, 255])]]);
  const up = (n, o) => ({ ref: { kind: 'upload', fileId: `aaaaaaaa-0000-4000-8000-00000000000${n}` }, side: 'left', x: 0.5, y: 0.6, scale: 0.05, rotation: 0, flipX: false, opacity: 1, ...o });
  const top = composite(T, doc({ decals: [up(1), up(2)] }), 'left', { uploads });
  const under = composite(T, doc({ decals: [up(2), up(1)] }), 'left', { uploads });
  assert.ok(px(top, 512, 307)[1] > 200 && px(top, 512, 307)[2] < 10);
  assert.ok(px(under, 512, 307)[2] > 200 && px(under, 512, 307)[1] < 10);
  const half = composite(T, doc({ bodyColor: '#000000', decals: [up(2, { opacity: 0.5 })] }), 'left', { uploads });
  const plain = composite(T, doc({ bodyColor: '#000000' }), 'left');
  // 검정 위 초록 50% → 128 에 명암 적용 (plain 은 0)
  assert.equal(plain[(307 * W + 512) * 4 + 1], 0);
  const shade = 1 - 0.12 * ((307.5 - 228) / 166) ** 2;
  assert.equal(half[(307 * W + 512) * 4 + 1], Math.floor(Math.floor(127.5 + 0.5) * shade + 0.5));
});

test('unknown stock id or a missing upload image is a clear error, not a silent skip', async () => {
  const T = await template();
  assert.throws(() => composite(T, doc({ decals: [decal('nope-01')] }), 'left'), CompositeError);
  assert.throws(() => composite(T, doc({ decals: [{ ...decal('x'), ref: { kind: 'upload', fileId: 'aaaaaaaa-0000-4000-8000-000000000009' } }] }), 'left'), (e) => e.code === 'DECAL_MISSING');
});
