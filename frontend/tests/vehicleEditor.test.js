import test from 'node:test';
import assert from 'node:assert/strict';
import { editorReducer, initEditor, isDirty, canUndo, canRedo, HISTORY_MAX, drafts } from '../src/vehicle/editorState.js';
import { defaultCustomization } from '../src/vehicle/customization.js';
import { validateCustomization } from '../src/vehicle/schema.js';
import { VEHICLE } from './vehicleTestUtil.js';

const stock = (stockId) => ({ kind: 'stock', stockId });
const run = (s, ...actions) => actions.reduce(editorReducer, s);
const base = () => initEditor({ ...defaultCustomization(VEHICLE), bodyColor: '#C61E32' });

test('colours, finish and restore original colour', () => {
  let s = run(base(), { type: 'bodyColor', color: '#112233' }, { type: 'secondaryColor', color: '#445566' }, { type: 'finish', finish: 'glossy' });
  assert.equal(s.doc.bodyColor, '#112233'); assert.equal(s.doc.secondaryColor, '#445566'); assert.equal(s.doc.finish, 'glossy');
  assert.equal(isDirty(s), true);
  s = editorReducer(s, { type: 'restoreColors' });
  assert.deepEqual([s.doc.bodyColor, s.doc.secondaryColor, s.doc.finish], ['#C61E32', '#FFFFFF', 'matte']);
  assert.equal(isDirty(s), false);
  s = editorReducer(s, { type: 'palette', bodyColor: '#000000', secondaryColor: '#FFFFFF' });
  assert.equal(s.doc.bodyColor, '#000000');
});

test('decal add, move, scale, rotate (normalized), flipX, opacity, duplicate, delete, max 10', () => {
  let s = run(base(), { type: 'addDecal', ref: stock('star-01'), side: 'left' });
  assert.equal(s.selected, 0);
  s = run(s, { type: 'updateDecal', index: 0, patch: { x: 0.123456, y: 0.7, scale: 0.35, rotation: 200, flipX: true, opacity: 0.5 } });
  assert.deepEqual(s.doc.decals[0], { ref: stock('star-01'), side: 'left', x: 0.1235, y: 0.7, scale: 0.35, rotation: -160, flipX: true, opacity: 0.5 });
  s = editorReducer(s, { type: 'duplicate', index: 0 });
  assert.equal(s.doc.decals.length, 2); assert.equal(s.selected, 1);
  assert.equal(s.doc.decals[1].x, 0.1535);
  s = editorReducer(s, { type: 'remove', index: 0 });
  assert.equal(s.doc.decals.length, 1); assert.equal(s.selected, 0);
  for (let i = 0; i < 9; i++) s = editorReducer(s, { type: 'addDecal', ref: stock('heart-01'), side: 'right' });
  assert.equal(s.doc.decals.length, 10);
  const full = editorReducer(s, { type: 'addDecal', ref: stock('heart-01'), side: 'right' });
  assert.equal(full.doc.decals.length, 10); assert.equal(full.error, 'MAX_DECALS');
  assert.equal(editorReducer(s, { type: 'duplicate', index: 0 }).error, 'MAX_DECALS');
  assert.equal(validateCustomization(s.doc).ok, true);
});

test('z-order up / down / top / bottom', () => {
  let s = run(base(), ...['a-1', 'b-1', 'c-1', 'd-1'].map((id) => ({ type: 'addDecal', ref: stock(id), side: 'left' })));
  const order = (st) => st.doc.decals.map((d) => d.ref.stockId[0]).join('');
  assert.equal(order(s), 'abcd');
  s = editorReducer(s, { type: 'zOrder', index: 0, to: 'up' }); assert.equal(order(s), 'bacd'); assert.equal(s.selected, 1);
  s = editorReducer(s, { type: 'zOrder', index: 1, to: 'top' }); assert.equal(order(s), 'bcda'); assert.equal(s.selected, 3);
  s = editorReducer(s, { type: 'zOrder', index: 3, to: 'bottom' }); assert.equal(order(s), 'abcd');
  s = editorReducer(s, { type: 'zOrder', index: 2, to: 'down' }); assert.equal(order(s), 'acbd');
  assert.equal(editorReducer(s, { type: 'zOrder', index: 0, to: 'down' }), s); // 이미 맨 아래
});

test('undo / redo, history cap, and a drag gesture is one undo step', () => {
  let s = run(base(), { type: 'bodyColor', color: '#000001' }, { type: 'bodyColor', color: '#000002' });
  s = editorReducer(s, { type: 'undo' }); assert.equal(s.doc.bodyColor, '#000001');
  s = editorReducer(s, { type: 'undo' }); assert.equal(s.doc.bodyColor, '#C61E32'); assert.equal(canUndo(s), false);
  s = editorReducer(s, { type: 'redo' }); assert.equal(s.doc.bodyColor, '#000001'); assert.equal(canRedo(s), true);
  s = editorReducer(s, { type: 'bodyColor', color: '#000009' }); assert.equal(canRedo(s), false); // 새 편집은 미래를 지움

  s = run(s, { type: 'addDecal', ref: stock('star-01'), side: 'left' });
  const before = s.past.length;
  s = run(s, { type: 'gestureStart' }, ...[0.1, 0.2, 0.3, 0.4].map((x) => ({ type: 'updateDecal', index: 0, patch: { x }, live: true })), { type: 'gestureEnd' });
  assert.equal(s.doc.decals[0].x, 0.4); assert.equal(s.past.length, before + 1);
  s = editorReducer(s, { type: 'undo' }); assert.equal(s.doc.decals[0].x, 0.5);

  let many = base();
  for (let i = 0; i < HISTORY_MAX + 20; i++) many = editorReducer(many, { type: 'bodyColor', color: `#0000${(i % 256).toString(16).padStart(2, '0').toUpperCase()}` });
  assert.equal(many.past.length, HISTORY_MAX);
});

test('reset to the opened preset or to the default, both undoable', () => {
  let s = run(base(), { type: 'addDecal', ref: stock('star-01'), side: 'left' }, { type: 'finish', finish: 'metallic' });
  s = editorReducer(s, { type: 'resetToOpened' });
  assert.equal(s.doc.decals.length, 0); assert.equal(s.doc.finish, 'matte'); assert.equal(s.doc.bodyColor, '#C61E32');
  s = editorReducer(s, { type: 'resetToDefault' });
  assert.equal(s.doc.bodyColor, '#FF8FA3');
  s = editorReducer(s, { type: 'undo' }); assert.equal(s.doc.bodyColor, '#C61E32');
  s = editorReducer(s, { type: 'undo' }); assert.equal(s.doc.finish, 'metallic');
});

test('an image result turns mixed on the first meaningful edit, and undo/reset never bring image back', () => {
  const analysed = { ...defaultCustomization(VEHICLE), bodyColor: '#2E6BD8', source: 'image' };
  let s = initEditor(analysed, { saved: null });
  s = run(s, { type: 'select', index: 0 }, { type: 'compare', on: true });
  assert.equal(s.doc.source, 'image'); // 고르기·비교는 편집이 아님
  s = editorReducer(s, { type: 'bodyColor', color: '#2E6BD8' }); assert.equal(s.doc.source, 'image'); // 같은 값
  s = editorReducer(s, { type: 'bodyColor', color: '#2E6BD9' }); assert.equal(s.doc.source, 'mixed');
  s = editorReducer(s, { type: 'bodyColor', color: '#2E6BD8' }); assert.equal(s.doc.source, 'mixed'); // 같은 값으로 되돌려도
  s = editorReducer(s, { type: 'undo' }); assert.equal(s.doc.source, 'mixed');
  s = editorReducer(s, { type: 'undo' }); assert.equal(s.doc.source, 'mixed');
  s = editorReducer(s, { type: 'resetToOpened' }); assert.equal(s.doc.source, 'mixed');
  // 수동 preset 은 manual 그대로
  assert.equal(editorReducer(base(), { type: 'finish', finish: 'glossy' }).doc.source, 'manual');
});

test('compare toggles without touching the document; saved marks clean', () => {
  let s = run(base(), { type: 'compare' });
  assert.equal(s.compare, true); assert.equal(isDirty(s), false);
  s = run(s, { type: 'bodyColor', color: '#000000' });
  assert.equal(isDirty(s), true);
  s = editorReducer(s, { type: 'saved', doc: s.doc });
  assert.equal(isDirty(s), false);
  assert.equal(isDirty(initEditor(defaultCustomization(VEHICLE), { saved: null })), true); // 새 preset 은 저장 전
});

test('draft copy survives without browser storage and with throwing storage', () => {
  const doc = defaultCustomization(VEHICLE);
  drafts.save('p1', 'c1', { doc, baseVersion: 3 });
  assert.deepEqual(drafts.load('p1', 'c1'), { doc, baseVersion: 3 });
  assert.equal(drafts.load('p2', 'c1'), null); // 다른 회원은 못 봄
  drafts.clear('p1', 'c1'); assert.equal(drafts.load('p1', 'c1'), null);
  const boom = () => { throw new Error('blocked'); };
  globalThis.sessionStorage = { getItem: boom, setItem: boom, removeItem: boom };
  try {
    drafts.save('p1', 'c2', { doc });
    assert.deepEqual(drafts.load('p1', 'c2'), { doc });
    drafts.clear('p1', 'c2');
  } finally { delete globalThis.sessionStorage; }
});

test('active preset logic: open the active one, one active per vehicle, upsert and remove', async () => {
  const { presetToOpen, upsertPreset, markActive, removePreset } = await import('../src/vehicle/presets.js');
  const list = [{ customizationId: 'a', active: false, version: 1 }, { customizationId: 'b', active: true, version: 2 }];
  assert.equal(presetToOpen(list).customizationId, 'b');
  assert.equal(presetToOpen([{ customizationId: 'x', active: false }]).customizationId, 'x');
  assert.equal(presetToOpen([]), null);
  assert.deepEqual(markActive(list, 'a').map((p) => p.active), [true, false]);
  const saved = upsertPreset(list, { customizationId: 'a', active: false, version: 2 });
  assert.deepEqual(saved.map((p) => `${p.customizationId}${p.version}`), ['a2', 'b2']);
  assert.deepEqual(upsertPreset(list, { customizationId: 'c', active: false, version: 1 }).map((p) => p.customizationId), ['c', 'a', 'b']);
  assert.deepEqual(removePreset(list, 'b').map((p) => p.customizationId), ['a']);
});
