import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalLook, composeLook, defaultLook, edgeColor, MAX_STICKERS, newSticker, PATTERNS, STICKER_IDS, validateLook } from '../src/vehicle/drawing3d/look.js';
import { canRedo, canUndo, HISTORY_MAX, initLookEditor, isChanged, lookReducer } from '../src/vehicle/drawing3d/lookEditor.js';
import { applyLook, generateVehicle } from '../src/vehicle/drawing3d/generate.js';
import { FINISH_STYLE } from '../src/vehicle/drawing3d/finish.js';
import { loadStickers } from '../src/vehicle/drawing3d/stickers.js';
import { fsBytes, SHARED } from './vehicleTestUtil.js';

// 영역 두 개짜리 작은 몸통: 위 절반 영역 0, 아래 절반 영역 1, 가장자리 한 줄은 몸통 밖
function paint() {
  const w = 40, h = 20, labels = new Int16Array(w * h), mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { labels[y * w + x] = y < h / 2 ? 0 : 1; mask[y * w + x] = x > 0 && y > 0 && x < w - 1 && y < h - 1 ? 1 : 0; }
  return { width: w, height: h, labels, mask, edge: 1, regions: [{ id: 0, color: '#ff0000', soft: '#ee6666' }, { id: 1, color: '#0000ff', soft: '#6666ee' }] };
}
const at = (px, w, x, y) => [...px.subarray((y * w + x) * 4, (y * w + x) * 4 + 3)];
const stockFromFs = () => loadStickers({ loadBytes: fsBytes, urls: Object.fromEntries(STICKER_IDS.map((id) => [id, new URL(`stock-decals/${id}.png`, SHARED)])) });

test('the default look reproduces the generated colours and passes validation', () => {
  const p = paint(), look = defaultLook(p);
  assert.deepEqual(validateLook(look, 2), []);
  const px = composeLook(p, look);
  assert.deepEqual(at(px, p.width, 5, 2), [0xee, 0x66, 0x66]);
  assert.deepEqual(at(px, p.width, 5, 15), [0x66, 0x66, 0xee]);
  assert.equal(edgeColor(p, look), '#6666ee'); // 두께 면 = 가장자리 영역(1) 색
});

test('recolouring a region changes only that region and the edge follows its region', () => {
  const p = paint(), look = { ...defaultLook(p), regions: { 0: '#ee6666', 1: '#00ff00' } };
  const px = composeLook(p, look);
  assert.deepEqual(at(px, p.width, 5, 2), [0xee, 0x66, 0x66]);
  assert.deepEqual(at(px, p.width, 5, 15), [0, 255, 0]);
  assert.equal(edgeColor(p, look), '#00ff00');
  assert.equal(edgeColor(p, { ...look, edge: '#123456' }), '#123456');
});

test('a pattern paints only its chosen region', () => {
  const p = paint();
  const look = { ...defaultLook(p), pattern: { kind: 'stripes', color: '#ffffff', region: 1, scale: 0.5 } };
  const px = composeLook(p, look);
  let whiteTop = 0, whiteBottom = 0;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
    const white = at(px, p.width, x, y).every((v) => v === 255);
    if (white) { if (y < p.height / 2) whiteTop++; else whiteBottom++; }
  }
  assert.equal(whiteTop, 0);
  assert.ok(whiteBottom > 0);
  for (const kind of PATTERNS) composeLook(p, { ...look, pattern: { kind, color: '#000000', region: -1, scale: 1 } }); // 모든 무늬가 그려짐
});

test('stock stickers are verified, tinted, and clipped to the body', async () => {
  const stock = await stockFromFs();
  assert.equal(stock.size, STICKER_IDS.length);
  const p = paint(), base = defaultLook(p);
  const look = { ...base, stickers: [{ ...newSticker('circle-01'), u: 0.5, v: 0.5, size: 0.6 }] };
  const plain = composeLook(p, base), with_ = composeLook(p, look, stock);
  assert.notDeepEqual(at(with_, p.width, 20, 10), at(plain, p.width, 20, 10), 'sticker drawn at its centre');
  // 몸통 밖 칸(가장자리 줄)은 스티커가 덮지 않는다
  const big = { ...base, stickers: [{ ...newSticker('circle-01'), u: 0, v: 0, size: 0.6 }] };
  assert.deepEqual(at(composeLook(p, big, stock), p.width, 0, 0), at(plain, p.width, 0, 0));
});

test('validation rejects unknown stickers, regions, colours and finishes like the server will', () => {
  const p = paint(), ok = defaultLook(p);
  assert.ok(validateLook({ ...ok, regions: { 5: '#ffffff' } }, 2).includes('regions.5'));
  assert.ok(validateLook({ ...ok, regions: { 0: 'red' } }, 2).includes('regions.0.color'));
  assert.ok(validateLook({ ...ok, finish: 'chrome' }, 2).includes('finish'));
  assert.ok(validateLook({ ...ok, pattern: { kind: 'plaid', color: '#000000', region: -1, scale: 1 } }, 2).includes('pattern.kind'));
  assert.ok(validateLook({ ...ok, stickers: [{ ...newSticker('star-01'), stockId: 'https://evil/x.png' }] }, 2).includes('stickers.0.stockId'));
  assert.ok(validateLook({ ...ok, stickers: Array.from({ length: MAX_STICKERS + 1 }, () => newSticker('star-01')) }, 2).includes('stickers'));
  assert.ok(validateLook({ ...ok, stickers: [{ ...newSticker('star-01'), size: 5 }] }, 2).includes('stickers.0.size'));
  assert.deepEqual(validateLook(canonicalLook({ ...ok, stickers: [{ ...newSticker('star-01'), size: 5, rotation: 270 }] }), 2), []); // 정리하면 통과
});

// ---------- 편집기 ----------
test('undo, redo and reset walk the history; reset itself can be undone', () => {
  const p = paint();
  let s = initLookEditor(defaultLook(p));
  s = lookReducer(s, { type: 'regionColor', region: 0, color: '#111111' });
  s = lookReducer(s, { type: 'finish', finish: 'glossy' });
  assert.ok(canUndo(s) && isChanged(s));
  s = lookReducer(s, { type: 'undo' });
  assert.equal(s.look.finish, 'matte');
  assert.ok(canRedo(s));
  s = lookReducer(s, { type: 'redo' });
  assert.equal(s.look.finish, 'glossy');
  s = lookReducer(s, { type: 'reset' });
  assert.ok(!isChanged(s));
  s = lookReducer(s, { type: 'undo' });
  assert.equal(s.look.regions[0], '#111111');
});

test('a slider drag is one undo step and a no-op change records nothing', () => {
  const p = paint();
  let s = initLookEditor(defaultLook(p));
  s = lookReducer(s, { type: 'addSticker', stockId: 'star-01' });
  assert.equal(s.selected, 0);
  s = lookReducer(s, { type: 'gestureStart' });
  for (const size of [0.3, 0.35, 0.4, 0.45]) s = lookReducer(s, { type: 'updateSticker', index: 0, patch: { size } });
  s = lookReducer(s, { type: 'gestureEnd' });
  assert.equal(s.past.length, 2); // 스티커 추가 · 크기 끌기
  s = lookReducer(s, { type: 'undo' });
  assert.equal(s.look.stickers[0].size, 0.28);
  const before = s.past.length;
  s = lookReducer(s, { type: 'finish', finish: s.look.finish });
  assert.equal(s.past.length, before);
});

test('palettes fill regions widest-first, sticker limit and history cap hold', () => {
  const p = paint();
  let s = initLookEditor(defaultLook(p));
  s = lookReducer(s, { type: 'palette', colors: ['#aaaaaa', '#bbbbbb'] });
  assert.deepEqual(s.look.regions, { 0: '#aaaaaa', 1: '#bbbbbb' });
  for (let i = 0; i < MAX_STICKERS; i++) s = lookReducer(s, { type: 'addSticker', stockId: 'heart-01' });
  s = lookReducer(s, { type: 'addSticker', stockId: 'heart-01' });
  assert.equal(s.error, 'MAX_STICKERS');
  assert.equal(s.look.stickers.length, MAX_STICKERS);
  for (let i = 0; i < HISTORY_MAX + 10; i++) s = lookReducer(s, { type: 'regionColor', region: 0, color: `#0000${(i % 200).toString(16).padStart(2, '0')}` });
  assert.ok(s.past.length <= HISTORY_MAX);
});

// ---------- 3D 적용 ----------
test('applyLook repaints the shared texture, edge material and finish without rebuilding the mesh', async () => {
  const model = await generateVehicle({ width: 1, height: 1, data: new Uint8ClampedArray(4) }); // 폴백 몸통
  const geo = model.mesh.geometry, before = model.texture.version;
  applyLook(model, { ...model.look, regions: { 0: '#00ff00' }, finish: 'metallic' });
  assert.equal(model.mesh.geometry, geo);
  assert.ok(model.texture.version > before);
  assert.deepEqual([...model.texture.image.data.subarray(0, 3)], [0, 255, 0]);
  const [side, edge] = model.mesh.material;
  assert.equal(edge.color.getHexString(), '00ff00');
  assert.equal(side.userData.finishUniforms.uRim.value, FINISH_STYLE.metallic.rim);
  assert.equal(edge.userData.finish, 'metallic');
});
