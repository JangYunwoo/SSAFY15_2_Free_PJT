// 8단계: 차량 편집기 통합 (단계 · 초보/고급 · 차종 바꾸기 · 늦은 응답 · 편집기 = 주행 외형)
import test from 'node:test';
import assert from 'node:assert/strict';
import { template, VEHICLE } from './vehicleTestUtil.js';
import { STEPS, MODE_FEATURES, flowStep, keepCompatible, loadMode, requestGuard, saveMode } from '../src/vehicle/editorFlow.js';
import { editorReducer, initEditor, isDirty, canUndo, canRedo } from '../src/vehicle/editorState.js';
import { defaultCustomization } from '../src/vehicle/customization.js';
import { chassisTemplateFor } from '../src/vehicle/chassisSides.js';
import { buildLookModel } from '../src/vehicle/lookBody.js';
import { loadProceduralBody } from '../src/vehicle/proceduralVehicle.js';
import { composite, rawRgbaSha256 } from '../src/vehicle/compositor.js';
import { sha256Hex } from '../src/vehicle/png.js';

const CLASSES = ['OPEN', 'KEI', 'SEDAN', 'SUV', 'SPORTS'];
const stock = (id, o = {}) => ({ ref: { kind: 'stock', stockId: id }, side: 'left', x: 0.5, y: 0.66, scale: 0.1, rotation: 0, flipX: false, opacity: 1, ...o });
const base = () => defaultCustomization(VEHICLE);

test('steps: pick → decorate → compare → save → equip, in that order', () => {
  const d0 = base(), d1 = { ...d0, bodyColor: '#00AA44' };
  assert.equal(flowStep({}).current, 'pick');
  assert.equal(flowStep({ vehicle: {}, doc: d0, opened: d0, dirty: true, saved: false }).current, 'decorate');
  assert.equal(flowStep({ vehicle: {}, doc: d1, opened: d0, dirty: true, saved: false }).current, 'compare');
  assert.equal(flowStep({ vehicle: {}, doc: d1, opened: d0, dirty: true, saved: false, compare: true }).current, 'save');
  const saved = flowStep({ vehicle: {}, doc: d1, opened: d1, dirty: false, saved: true, active: false, equipped: false });
  assert.equal(saved.current, 'equip');
  const all = flowStep({ vehicle: {}, doc: d1, opened: d1, dirty: false, saved: true, active: true, equipped: true });
  assert.deepEqual([...all.done].sort(), STEPS.map((s) => s.id).sort());
});

test('a beginner reaches equip in three actions: pick a colour, add a sticker, "save and equip"', () => {
  let s = initEditor(base(), { saved: null }); // 새 꾸미기 (서버에 아직 없음)
  s = editorReducer(s, { type: 'palette', bodyColor: '#3355FF', secondaryColor: '#FFFFFF' }); // 1 색
  s = editorReducer(s, { type: 'addDecal', ref: { kind: 'stock', stockId: 'star-01' }, side: 'left' }); // 2 스티커
  assert.equal(flowStep({ vehicle: {}, doc: s.doc, opened: s.opened, dirty: isDirty(s), saved: false }).current, 'compare');
  s = editorReducer(s, { type: 'saved', doc: s.doc }); // 3 저장하고 장착 (서버 응답 = 같은 data)
  assert.equal(flowStep({ vehicle: {}, doc: s.doc, opened: s.opened, dirty: isDirty(s), saved: true, active: true, equipped: true }).done.size, STEPS.length);
  // 초보 모드는 세부 조정 · 사진 분석을 숨기고, 고급 모드는 다 보인다
  assert.deepEqual(MODE_FEATURES.beginner, { inspector: false, zOrder: false, photo: false, finish: true, compare: true });
  assert.ok(Object.values(MODE_FEATURES.advanced).every(Boolean));
});

test('mode is remembered per account and falls back to beginner when storage is unavailable', () => {
  const mem = new Map(), store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.equal(loadMode('a', store), 'beginner');
  saveMode('a', 'advanced', store);
  assert.equal(loadMode('a', store), 'advanced');
  assert.equal(loadMode('b', store), 'beginner');
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.equal(loadMode('a', broken), 'beginner');
  assert.doesNotThrow(() => saveMode('a', 'advanced', broken));
});

test('switching chassis keeps compatible stickers, drops the rest with reasons, and the drop can be undone', () => {
  const doc = { ...base(), decals: [stock('star-01'), stock('circle-01', { x: 0.3, y: 0.47, scale: 0.08 })] };
  const same = keepCompatible(doc, 'SEDAN');
  assert.equal(same.removed.length, 0);
  assert.equal(same.doc, doc);
  const sports = keepCompatible(doc, 'SPORTS');
  assert.deepEqual(sports.removed.map((p) => [p.index, p.reason]), [[1, 'window']]);
  assert.equal(sports.doc.decals.length, 1);
  let s = initEditor(doc);
  s = editorReducer(s, { type: 'keepDecals', decals: sports.doc.decals });
  assert.equal(s.doc.decals.length, 1);
  assert.ok(canUndo(s));
  s = editorReducer(s, { type: 'undo' });
  assert.equal(s.doc.decals.length, 2);
  assert.ok(canRedo(s));
});

test('undo, redo, reset and compare work the same on every chassis (preview pixels follow the document)', async () => {
  const t0 = await template();
  for (const cls of CLASSES) {
    const t = chassisTemplateFor(cls, t0);
    let s = initEditor(base());
    s = editorReducer(s, { type: 'addDecal', ref: { kind: 'stock', stockId: 'heart-01' }, side: 'left', x: 0.5, y: 0.66, scale: 0.1 });
    s = editorReducer(s, { type: 'bodyColor', color: '#22AA66' });
    const edited = await rawRgbaSha256(composite(t, s.doc, 'left'));
    const opened = await rawRgbaSha256(composite(t, s.opened, 'left')); // 비교: 고치기 전 / 지금
    assert.notEqual(edited, opened, cls);
    s = editorReducer(s, { type: 'undo' });
    s = editorReducer(s, { type: 'redo' });
    assert.equal(await rawRgbaSha256(composite(t, s.doc, 'left')), edited, `${cls} redo`);
    s = editorReducer(s, { type: 'resetToOpened' });
    assert.equal(await rawRgbaSha256(composite(t, s.doc, 'left')), opened, `${cls} reset`);
    s = editorReducer(s, { type: 'undo' }); // reset 도 되돌릴 수 있다
    assert.equal(await rawRgbaSha256(composite(t, s.doc, 'left')), edited, `${cls} undo reset`);
  }
});

test('late responses after an account or vehicle change are ignored', () => {
  const g = requestGuard();
  const first = g.next();
  const second = g.next();
  assert.equal(g.current(first), false);
  assert.equal(g.current(second), true);
  assert.equal(g.now(), second);
});

test('the editor "driving look" and the car on the island are built by the same code into the same pixels', async () => {
  const t0 = await template();
  const doc = { ...base(), bodyColor: '#7A3BD1', secondaryColor: '#F4D35E', finish: 'glossy', decals: [stock('flame-01', { scale: 0.18 }), stock('star-01', { side: 'right', x: 0.4 })] };
  const texHashes = async (root) => {
    const out = {};
    for (const o of collect(root)) if (/^decal-surface-/.test(o.userData.meshTag)) out[o.userData.meshTag] = await sha256Hex(o.material.map.image.data);
    return out;
  };
  for (const cls of CLASSES) {
    const preview = buildLookModel(chassisTemplateFor(cls, t0), doc, { grade: 'RARE' });
    const island = await loadProceduralBody({
      vehicleAssetId: VEHICLE, activeCustomization: { customizationId: `p-${cls}`, version: 1, data: doc, decalFiles: [] },
      vehicleTemplate: { model: { bodyClass: cls, grade: { code: 'RARE' } } },
    }, { templateLoader: template });
    const a = await texHashes(preview.userData.lookBody), b = await texHashes(island);
    assert.equal(Object.keys(a).length, cls === 'OPEN' ? 0 : 2, cls); // 기본 카트는 색만
    assert.deepEqual(a, b, `${cls} editor ≠ island`);
    // 차체 · 칠 색도 같음
    const paint = (root) => collect(root).filter((o) => o.userData.meshTag === 'body').map((o) => o.material.color.getHexString()).sort().join();
    assert.equal(paint(preview.userData.lookBody), paint(island), cls);
    // 미리보기에는 섬과 같은 바퀴 4개
    assert.equal(preview.children.length - 1, 4, cls);
  }
});

function collect(root) { const out = []; root.traverse((o) => { if (o.isMesh) out.push(o); }); return out; }
