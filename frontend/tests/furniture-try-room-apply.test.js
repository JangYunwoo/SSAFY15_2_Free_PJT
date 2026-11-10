import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 가구점 '내 집에 놓아 보기': 놓는 중인 가구도 E 없이 바로 사서 내 집에 놓기 · 사기 뒤에도 놓기
const source = fs.readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const block = source.slice(source.indexOf('    async tryRoomBuy() {'), source.indexOf('    drawingPlayer:'));
const plain = (v) => JSON.parse(JSON.stringify(v)); // vm 안에서 만든 객체 → 이 영역 객체로
const view = fs.readFileSync(new URL('../src/components/FurnitureTryRoom.jsx', import.meta.url), 'utf8');

function fixture({ placing = true, confirmError = null, extra = 0 } = {}) {
  const calls = [];
  const room = {
    placing, home: { spaceId: 'space-1', name: '뿌꾸의 집', layoutVersion: 3 },
    need: 1, extra,
    summary() { return { rows: [{ id: 'fireplace', need: this.need, buy: this.need + (this.extra || 0) }] }; },
    async confirm() { calls.push('confirm'); if (confirmError) return confirmError; this.placing = null; return null; },
    bought(id, n) { calls.push(`bought:${id}:${n}`); this.need = 0; this.extra = 0; },
    layout() { return [{ itemId: 'fireplace', x: 0, z: 0, rot: 0 }]; },
    applySaved(items, version) { calls.push(`applied:${version}`); },
  };
  const context = {
    tryRoom: room, calls,
    save: { async buy(id, n) { calls.push(`buy:${id}:${n}`); return { ok: true }; } },
    housing: { api: { async saveLayout(spaceId, version, items) { calls.push(`save:${spaceId}:${version}:${items.length}`); return { items, layoutVersion: version + 1 }; } } },
    sfx: { coin() {}, miss() {} }, toast() {}, syncTryRoom() {},
  };
  vm.createContext(context);
  context.api = vm.runInContext(`({${block}})`, context);
  return { room, calls, api: context.api };
}

test('placing furniture is settled at its spot, bought and saved without pressing E', async () => {
  const h = fixture();
  assert.deepEqual(plain(await h.api.tryRoomApply()), { ok: true });
  assert.deepEqual(h.calls, ['confirm', 'buy:fireplace:1', 'bought:fireplace:1', 'save:space-1:3:1', 'applied:4']);
});

test('a spot that cannot hold the furniture stops before buying', async () => {
  const h = fixture({ confirmError: '여기에는 놓을 수 없어요' });
  assert.deepEqual(plain(await h.api.tryRoomApply()), { ok: false, message: '여기에는 놓을 수 없어요' });
  assert.deepEqual(h.calls, ['confirm']);
});

test('after buying the missing furniture, placing it in the home still works', async () => {
  const h = fixture();
  assert.deepEqual(plain(await h.api.tryRoomBuy()), { ok: true });
  assert.deepEqual(plain(await h.api.tryRoomApply()), { ok: true });
  assert.deepEqual(h.calls, ['buy:fireplace:1', 'bought:fireplace:1', 'confirm', 'save:space-1:3:1', 'applied:4']);
});

test('more than the missing count can be bought: the chosen count is bought, then placed as is', async () => {
  const h = fixture({ extra: 2 });
  assert.deepEqual(plain(await h.api.tryRoomApply()), { ok: true });
  assert.deepEqual(h.calls, ['confirm', 'buy:fireplace:3', 'bought:fireplace:3', 'save:space-1:3:1', 'applied:4']);
});

test('the apply button is not blocked while furniture is still being placed', () => {
  const button = view.slice(view.indexOf('engine.tryRoomApply') - 200, view.indexOf('engine.tryRoomApply'));
  assert.match(button, /disabled=\{!st\.changed \|\| !!short \|\| busy\}/);
  assert.doesNotMatch(button, /st\.placing/);
});
