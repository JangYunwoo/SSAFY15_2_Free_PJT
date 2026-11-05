import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 회원 집 가구 배치 (가구점 놓아 보기처럼): 고르면 바로 방에 · E 없이 여러 가구를 놓고 배치 확정으로 한 번에 저장
// @covers src/game/engine.js
// @covers src/game/interior.js
const engineSource = fs.readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const interiorSource = fs.readFileSync(new URL('../src/game/interior.js', import.meta.url), 'utf8');
const draftBlock = engineSource.slice(engineSource.indexOf('  // ---------- 회원 집 가구 배치 (가구점 놓아 보기처럼) ----------'), engineSource.indexOf('  // ---------- 지하철 2호선 ----------'));
const plain = (v) => JSON.parse(JSON.stringify(v)); // vm 안에서 만든 객체 → 이 영역 객체로

const ITEMS = { sofa: { id: 'sofa', name: '소파' }, lamp: { id: 'lamp', name: '스탠드' }, vase: { id: 'vase', name: '꽃병', tabletop: true } };

// 방: 놓는 중인 가구 하나 (placing) + 놓인 가구 (layout) · 못 놓는 자리는 bad
function fakeRoom(layout = []) {
  const calls = [];
  const room = {
    calls, draft: false, layout: layout.map((h) => ({ ...h })), placing: null, placementSaving: false, editMode: true, bad: false, lastPlacementError: null,
    get saving() { return this.placementSaving; },
    startPlacing(itemId, from = null) { calls.push(`start:${itemId}`); this.placing = { it: ITEMS[itemId], x: 1, z: 2, rot: 0, from }; return true; },
    async confirmPlacing() {
      if (this.bad) { this.lastPlacementError = '여기에는 놓을 수 없어요'; return false; }
      calls.push(`confirm:${this.placing.it.id}`); this.layout.push({ itemId: this.placing.it.id, x: this.placing.x, z: this.placing.z, rot: 0 }); this.placing = null; return true;
    },
    placedCount(id) { return this.layout.filter((h) => h.itemId === id).length + (this.placing?.it.id === id ? 1 : 0); },
    pickFurnitureAt(x) { return x > 0 ? { h: this.layout[0], it: ITEMS[this.layout[0].itemId] } : null; },
    pickUp(f) { calls.push(`pickUp:${f.h.itemId}`); this.layout.splice(this.layout.indexOf(f.h), 1); this.startPlacing(f.h.itemId, f.h); },
    movePlacingTo(x, y) { calls.push(`move:${x},${y}`); return true; },
    setLayout(items) { this.placing = null; this.layout = items.map((h) => ({ ...h })); },
    cancelPlacing() { this.placing = null; },
    setEditMode(on) { this.editMode = on; },
    aimEdit(inset) { calls.push(`aim:${inset}`); },
  };
  return room;
}

function fixture({ layout = [], allowance = { sofa: 2, lamp: 1, vase: 1 }, saveResult = { ok: true } } = {}) {
  const room = fakeRoom(layout), state = { shop: { kind: 'homeEdit' } }, saves = [], toasts = [];
  const context = {
    interior: room, ITEMS, keys: { clear() {} }, canvas: { focus() {} },
    ui: { get: () => state, set: (patch) => Object.assign(state, patch) },
    housing: { active: true, allowance: (id) => allowance[id] || 0, async saveChecked(items) { saves.push(plain(items)); return saveResult; } },
    sfx: { click() {}, miss() {}, coin() {} }, toast: (m) => toasts.push(m),
  };
  vm.createContext(context);
  const api = vm.runInContext(`${draftBlock}\n({ startHomeDraft, placeHomeItem, homeEditClick, resetHomeDraft, commitHomeEdit, homeDraftChanged });`, context);
  api.startHomeDraft(room);
  return { room, state, saves, toasts, api };
}

test('choosing furniture shows it in the room right away and keeps the panel open', async () => {
  const h = fixture();
  assert.equal(h.room.draft, true);
  assert.deepEqual(plain(await h.api.placeHomeItem('sofa')), { ok: true });
  assert.equal(h.room.placing.it.id, 'sofa');
  assert.equal(h.state.shop.kind, 'homeEdit', '판을 닫지 않음');
  assert.equal(h.state.placing.itemId, 'sofa');
});

test('choosing another furniture leaves the current one at its spot without pressing E or saving', async () => {
  const h = fixture();
  await h.api.placeHomeItem('sofa');
  await h.api.placeHomeItem('lamp');
  assert.deepEqual(h.room.calls, ['start:sofa', 'confirm:sofa', 'start:lamp']);
  assert.deepEqual(h.room.layout.map((x) => x.itemId), ['sofa']);
  assert.equal(h.saves.length, 0, '확정 전에는 저장하지 않음');
});

test('confirming saves every placed furniture at once, including the one still being placed, then ends editing', async () => {
  const h = fixture({ layout: [{ itemId: 'lamp', x: 0, z: 0, rot: 0 }] });
  await h.api.placeHomeItem('sofa');
  await h.api.placeHomeItem('sofa');
  assert.deepEqual(plain(await h.api.commitHomeEdit()), { ok: true });
  assert.equal(h.saves.length, 1);
  assert.deepEqual(h.saves[0].map((x) => x.itemId), ['lamp', 'sofa', 'sofa']);
  assert.equal(h.room.draft, false); assert.equal(h.room.editMode, false);
  assert.equal(h.state.shop, null); assert.equal(h.state.propertyEditing, false);
});

test('a spot that cannot hold the furniture stops confirming before saving', async () => {
  const h = fixture();
  await h.api.placeHomeItem('sofa');
  h.room.bad = true;
  assert.deepEqual(plain(await h.api.commitHomeEdit()), { ok: false, message: '여기에는 놓을 수 없어요' });
  assert.equal(h.saves.length, 0); assert.equal(h.room.draft, true);
});

test('a refused save keeps what was placed so it can be fixed and confirmed again', async () => {
  const h = fixture({ saveResult: { ok: false, message: '가구는 20개까지', items: [] } });
  await h.api.placeHomeItem('sofa');
  assert.equal((await h.api.commitHomeEdit()).ok, false);
  assert.deepEqual(h.room.layout.map((x) => x.itemId), ['sofa']);
  assert.equal(h.room.draft, true);
  h.api.resetHomeDraft();
  assert.deepEqual(h.room.layout, [], '처음으로 = 지금 서버 배치');
});

test('clicking a placed furniture while placing sets the current one down and picks the clicked one up; the floor moves it', async () => {
  const h = fixture({ layout: [{ itemId: 'lamp', x: 0, z: 0, rot: 0 }] });
  await h.api.placeHomeItem('sofa');
  await h.api.homeEditClick(-0.5, 0.2);
  await h.api.homeEditClick(0.5, 0.2);
  assert.deepEqual(h.room.calls, ['start:sofa', 'move:-0.5,0.2', 'confirm:sofa', 'pickUp:lamp', 'start:lamp']);
  assert.equal(h.state.placing.itemId, 'lamp');
});

test('furniture beyond what the home can hold is not placed', async () => {
  const h = fixture({ allowance: { lamp: 1 } });
  await h.api.placeHomeItem('lamp');
  assert.equal((await h.api.placeHomeItem('lamp')).ok, false);
  assert.deepEqual(h.toasts, ['이 집에서 놓을 수 있는 개수를 다 놓았어요']);
});

test('nothing changed: confirming just ends editing without saving', async () => {
  const h = fixture({ layout: [{ itemId: 'lamp', x: 0, z: 0, rot: 0 }] });
  assert.equal(h.api.homeDraftChanged(h.room), false);
  assert.equal((await h.api.commitHomeEdit()).ok, true);
  assert.equal(h.saves.length, 0); assert.equal(h.room.editMode, false);
});

test('interior: in draft mode setting furniture down does not save each time', async () => {
  const method = interiorSource.slice(interiorSource.indexOf('  async confirmPlacing() {'), interiorSource.indexOf('  get saving()'));
  const context = { placementError: () => null, layoutError: () => null };
  vm.createContext(context);
  const proto = vm.runInContext(`({${method}})`, context);
  let saved = 0;
  const room = { draft: true, propertyId: 'p1', layout: [], floor: 0, placementLimits: null, placementSaving: false,
    placing: { it: { id: 'sofa' }, x: 1, z: 2, rot: 0, ghost: {} }, scene: { remove() {} }, surfaceOf: () => null, rebuildFurniture() {}, floorLayout() { return this.layout; },
    onLayout: async () => { saved++; return { ok: true }; } };
  assert.equal(await proto.confirmPlacing.call(room), true);
  assert.equal(saved, 0); assert.equal(room.layout.length, 1); assert.equal(room.placing, null);
  room.draft = false; room.placing = { it: { id: 'lamp' }, x: 3, z: 2, rot: 0, ghost: {} };
  assert.equal(await proto.confirmPlacing.call(room), true);
  assert.equal(saved, 1, '한 번에 확정 배치가 아니면 예전처럼 놓을 때마다 저장');
});

test('Delete takes the picked-up furniture out of the room without a separate recall list', () => {
  const panel = fs.readFileSync(new URL('../src/components/ShopPanel.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const homeEdit = panel.slice(panel.indexOf('function HomeEdit('), panel.indexOf('const TITLES ='));
  const draftStart = homeEdit.indexOf("  return (\n    <>\n      <p className=\"shop-desc\">{t('shopHomeDraftDesc')}");
  assert.ok(draftStart >= 0, '배치 판 화면을 찾음');
  const draftView = homeEdit.slice(draftStart);
  assert.doesNotMatch(draftView, /recallFurniture|놓인 가구 빼기/);
  assert.match(draftView, /engine\.homeEditRemove\(\)/);
  const keyFn = engineSource.slice(engineSource.indexOf('  function homeEditKey(e)'), engineSource.indexOf('  function homePanelKey(e)'));
  assert.match(keyFn, /'Delete' \|\| e\.code === 'Backspace'\) \{ e\.preventDefault\(\); removeHomePlacing\(\); \}/);
});

test('removing the picked-up furniture only changes the room until confirming', async () => {
  const h = fixture({ layout: [{ itemId: 'lamp', x: 0, z: 0, rot: 0 }] });
  const context = vm.createContext({ interior: h.room, ui: { set: (patch) => Object.assign(h.state, patch) }, sfx: { click() {} }, toast: (m) => h.toasts.push(m) });
  h.room.discardPlacing = function () { this.placing = null; };
  const fn = draftBlock.slice(draftBlock.indexOf('  function removeHomePlacing()'), draftBlock.indexOf('  function resetHomeDraft()'));
  const removeHomePlacing = vm.runInContext(`(${fn.trim().replace(/^function removeHomePlacing/, 'function')})`, context);
  await h.api.homeEditClick(0.5, 0.2); // 놓인 스탠드를 집음
  assert.equal(removeHomePlacing(), true);
  assert.deepEqual(h.room.layout, []); assert.equal(h.state.placing, null);
  assert.equal(h.saves.length, 0, '확정 전에는 저장하지 않음');
  assert.equal(h.api.homeDraftChanged(h.room), true);
});

test('room keys pressed while a panel button has focus go back to the room', () => {
  const fn = engineSource.slice(engineSource.indexOf('  function homePanelKey(e)'), engineSource.indexOf('  // 같은 방 다른 주민이 앉은'));
  let focused = 0;
  const context = vm.createContext({ MOVE_KEYS: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], interior: { draft: true }, canvas: { focus() { focused++; } }, ui: { get: () => ({ shop: { kind: 'homeEdit' } }) } });
  const homePanelKey = vm.runInContext(`(${fn.trim().replace(/^function homePanelKey/, 'function')})`, context);
  const key = (code, inPanel = true) => ({ code, target: { tagName: 'BUTTON', closest: (sel) => (inPanel && sel === '#shopPanel' ? {} : null) }, preventDefault() {} });
  assert.equal(homePanelKey(key('KeyW')), true);
  assert.equal(homePanelKey(key('Delete')), true);
  assert.equal(homePanelKey(key('KeyE')), false, 'E · Enter 는 단추 누르기로');
  assert.equal(homePanelKey(key('KeyW', false)), false, '판 밖 단추는 그대로');
  assert.equal(focused, 2);
  assert.match(engineSource, /hudInput = homePanelKey\(e\) \|\| hudInput;[^\n]*\n    if \(\/\^\(BUTTON\|SUMMARY\)\$\/\.test\(e\.target\.tagName\) && e\.code !== 'Escape' && !hudInput/);
});
