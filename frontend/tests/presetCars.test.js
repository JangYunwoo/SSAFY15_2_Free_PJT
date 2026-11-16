// 그림 모드 미리 만든 차 + 부위별 색 (1116)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { fitBody, toonify } from '../src/game/myVehicle.js';
import {
  applyVehicleAppearance, getVehiclePaintCapability, instantiateVehicleModel, normalizeVehicleAppearance,
  paintSlotOf, readAppView, SLOT_KIND,
} from '../src/game/vehicleAppearance.js';
import { readParts, visualCommandValue } from '../src/game/visualEdit.js';
import { createSeatSession } from '../src/game/seatEdit.js';
import { createDraftSession, resultEdits } from '../src/game/resultEdit.js';

const preset = async (id) => {
  const b = readFileSync(new URL(`../../backend/src/main/resources/vehicle-presets/${id}.glb`, import.meta.url));
  return (await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')).scene;
};
const meshByName = (root, name) => { let found = null; root.traverse((o) => { if (!found && o.isMesh && o.name === name) found = o; }); return found; };
const CAP = { schemaVersion: 1, primaryPaint: SLOT_KIND, slots: ['body', 'secondary', 'trim', 'light-head', 'light-tail'] };

test('the 8 preset cars are listed in the catalog with body and part slots', () => {
  const catalog = JSON.parse(readFileSync(new URL('../../backend/src/main/resources/vehicle-presets/catalog.json', import.meta.url), 'utf8'));
  assert.equal(catalog.presets.length, 8);
  for (const p of catalog.presets) {
    assert.ok(p.paintSlots.includes('body'));
    assert.ok(!p.paintSlots.includes('glass'), 'glass stays as it is');
  }
});

test('a preset car is paintable per part; clicking a mesh tells its part; colours apply only to that part', async () => {
  const scene = await preset('02_honeybee_van');
  assert.equal(scene.userData.seoulislandVehicle.body, 'preset');
  const car = instantiateVehicleModel(fitBody(toonify(scene)));
  assert.equal(getVehiclePaintCapability(car), SLOT_KIND);
  assert.equal(paintSlotOf(meshByName(car, 'trim')), 'trim');
  assert.equal(paintSlotOf(meshByName(car, 'glass')), null, 'glass is not a paint slot');
  assert.equal(paintSlotOf(meshByName(car, 'wheel-tire')), null);

  applyVehicleAppearance(car, { schemaVersion: 1, paint: { primary: '#FF0000', parts: { trim: '#00FF00' } } });
  const u = (name) => meshByName(car, name).material.userData.seoulislandPaint;
  assert.equal(u('body').uSiPaintEnabled.value, 1);
  assert.equal(u('body').uSiPrimary.value.getHexString(), 'ff0000');
  assert.equal(u('trim').uSiPaintEnabled.value, 1);
  assert.equal(u('trim').uSiPrimary.value.getHexString(), '00ff00');
  assert.equal(u('secondary').uSiPaintEnabled.value, 0, 'unpainted parts keep their own colour');
  assert.equal(meshByName(car, 'glass').material.userData.seoulislandPaint, undefined);

  applyVehicleAppearance(car, { schemaVersion: 1, paint: { primary: null } });
  assert.equal(u('body').uSiPaintEnabled.value, 0);
  assert.equal(u('trim').uSiPaintEnabled.value, 0);
});

test('AI-made cars are not affected (no preset marker → no slots)', async () => {
  const scene = await preset('01_bubble_pink');
  scene.userData.seoulislandVehicle = { wheels: 'embedded', body: 'model', generationMode: 'GAME_DESIGN' };
  const car = instantiateVehicleModel(fitBody(toonify(scene)));
  assert.notEqual(getVehiclePaintCapability(car), SLOT_KIND);
});

test('part colours read leniently and travel through the island short form (c)', () => {
  assert.deepEqual(readParts({ trim: '#00ff00', glass: '#123456', 'light-tail': 'red' }), { trim: '#00FF00' });
  assert.equal(readParts({}), null);
  const a = normalizeVehicleAppearance({ schemaVersion: 1, paint: { primary: null, parts: { secondary: '#abcdef' } } });
  assert.deepEqual(a.paint, { primary: null, parts: { secondary: '#ABCDEF' } });
  const view = readAppView({ v: 1, r: 3, p: '#FF0000', c: { trim: '#00FF00' } });
  assert.deepEqual(view.appearance.paint, { primary: '#FF0000', parts: { trim: '#00FF00' } });
});

test('partColor command: body → primary, others → parts, unknown/unsupported parts refused', () => {
  assert.deepEqual(visualCommandValue({ type: 'partColor', part: 'body', value: '#112233' }, null, null, CAP, null).primary, '#112233');
  const r = visualCommandValue({ type: 'partColor', part: 'trim', value: '#00ff00' }, '#112233', null, CAP, { secondary: '#FFFFFF' });
  assert.deepEqual(r, { primary: '#112233', visual: null, parts: { secondary: '#FFFFFF', trim: '#00FF00' } });
  assert.equal(visualCommandValue({ type: 'partColor', part: 'trim', value: null }, null, null, CAP, { trim: '#00FF00' }).parts, null);
  assert.throws(() => visualCommandValue({ type: 'partColor', part: 'glass', value: '#000000' }, null, null, CAP, null));
  assert.throws(() => visualCommandValue({ type: 'partColor', part: 'trim', value: '#000000' }, null, null, { primaryPaint: 'vertex-tint-v1' }, null));
  assert.equal(visualCommandValue({ type: 'bodyColor', value: '#445566' }, null, null, CAP, null).primary, '#445566');
});

test('seat session: part colours are a draft with undo, dirty and the saved appearance', async () => {
  const sent = [];
  const session = createSeatSession({ assetId: 'a', revision: 0, seat: null, appearance: { schemaVersion: 1, paint: { primary: null } }, editCapability: CAP },
    async (id, revision, seat, appearance) => { sent.push(appearance); return { vehicleAssetId: id, appearanceRevision: revision + 1, appearance }; });
  session.command({ type: 'partColor', part: 'secondary', value: '#00ff00' });
  assert.equal(session.dirty(), true);
  assert.deepEqual(session.appearance().paint, { primary: null, parts: { secondary: '#00FF00' } });
  session.undo();
  assert.equal(session.dirty(), false);
  session.redo();
  await session.save();
  assert.deepEqual(sent[0].paint.parts, { secondary: '#00FF00' });
  assert.equal(session.dirty(), false);
});

test('result screen draft: part edits go into the edits saved with "내 차로 저장"', () => {
  const session = createDraftSession('job-1', { appearanceEnabled: true, partsEnabled: true, appearanceCapability: CAP });
  session.command({ type: 'partColor', part: 'light-head', value: '#ffff00' });
  const edits = resultEdits(session, true);
  assert.deepEqual(edits.appearance.paint, { primary: null, parts: { 'light-head': '#FFFF00' } });
});

test('part colour controls: part buttons and a colour picker for the chosen part; off → only a notice', async () => {
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { AppearanceControls } = await vite.ssrLoadModule('/src/components/VehicleSeatEditor.jsx');
    const state = { primaryDraft: '#FF0000', partsDraft: { trim: '#00FF00' }, visualDraft: null };
    const on = renderToStaticMarkup(React.createElement(AppearanceControls, { state, capability: CAP, locked: false, command() {}, partsEnabled: true, part: 'trim', onPart() {} }));
    for (const label of ['차체', '보조색', '장식', '앞등', '뒷등']) assert.ok(on.includes(label), label);
    assert.ok(on.includes('aria-label="장식 색"') && on.includes('value="#00FF00"'), 'picker shows the chosen part colour');
    assert.ok(!on.includes('aria-label="차체 색"'), 'no separate whole-body picker for a preset car');
    const off = renderToStaticMarkup(React.createElement(AppearanceControls, { state, capability: CAP, locked: false, command() {}, partsEnabled: false }));
    assert.ok(off.includes('부위별 색 바꾸기가 꺼져 있어요') && !off.includes('aria-label="장식 색"'));
  } finally { await vite.close(); }
});
