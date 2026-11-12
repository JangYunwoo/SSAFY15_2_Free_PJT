// 🏊 수영장 자동 갈아입기 (swimChange.js · engine.enterWater · checkSwimRestore)
import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { CUSTOM_ITEMS, BARE, isSwim, tabItems, SWIM_TAB } from '../src/data/customization.js';
import { SwimChanger, pickSwim, rememberOutfit, rememberSwim, POOL_AREA_R } from '../src/game/swimChange.js';

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
beforeEach(() => store.clear());

const SWIMS = tabItems(SWIM_TAB).map((it) => it.id);
const TRUNKS = SWIMS.find((id) => CUSTOM_ITEMS[id].slot === 'bottom'), DRESS = SWIMS.find((id) => CUSTOM_ITEMS[id].slot === 'onepiece');
const HOODIE = Object.keys(CUSTOM_ITEMS).find((id) => CUSTOM_ITEMS[id].slot === 'top' && !isSwim(id));
const HAT = Object.keys(CUSTOM_ITEMS).find((id) => CUSTOM_ITEMS[id].slot === 'hat');

// 서버 대신: equip(수영복) 은 모자 · 얼굴 소품만 두고 옷을 벗김 · checkout 은 착장 그대로
function fakeSave({ inventory = {}, look = {}, member = true } = {}) {
  const calls = [];
  const save = {
    member, customReady: true, calls,
    data: { playerId: 'p1', inventory, look: { ...BARE, gender: 'f', ...look } },
    owned: (id) => inventory[id] || 0,
    async changeLook(patch, service) {
      calls.push(['wear', patch, service]);
      const [[slot, id]] = Object.entries(patch);
      save.data.look = { ...save.data.look, ...Object.fromEntries(Object.keys(BARE).filter((s) => !['hat', 'faceAcc', 'faceDeco'].includes(s) && !s.endsWith('Item')).map((s) => [s, BARE[s]])), [slot]: id };
      delete save.data.look.drawnTop; delete save.data.look.print;
      rememberSwim('p1', id);
      return { ok: true };
    },
    async checkout(outfit) { calls.push(['checkout', outfit]); save.data.look = { ...save.data.look, ...outfit }; return { ok: true }; },
    async applyDrawnTop(id) { calls.push(['drawnTop', id]); save.data.look.drawnTop = id; return { ok: true }; },
    async wearPrint(print, shirt) { calls.push(['print', print, shirt]); return { ok: true }; },
  };
  return save;
}

test('picks the last worn or bought swimsuit, any gender · otherwise the first owned in shop order', () => {
  assert.equal(pickSwim({}, null), null, 'no swimsuit');
  assert.equal(pickSwim({ [TRUNKS]: 1, [DRESS]: 1 }, null), SWIMS.find((id) => id === TRUNKS || id === DRESS));
  assert.equal(pickSwim({ [TRUNKS]: 1, [DRESS]: 1 }, TRUNKS), TRUNKS);
  assert.equal(pickSwim({ [DRESS]: 1 }, TRUNKS), DRESS, 'last one no longer owned');
  assert.equal(pickSwim({ [TRUNKS]: 1 }, HOODIE), TRUNKS, 'last is not a swimsuit');
});

test('remembered outfit keeps owned clothes and drawn/print tops · never something to buy', () => {
  const owns = (id) => id === HOODIE || id === HAT;
  const r = rememberOutfit({ top: HOODIE, hat: HAT, outer: 'not_owned_coat', bottom: TRUNKS, drawnTop: 'd1', print: 'p1', shirt: '#fff' }, owns);
  assert.equal(r.outfit.top, HOODIE); assert.equal(r.outfit.hat, HAT);
  assert.equal(r.outfit.outer, BARE.outer, 'not owned → bare');
  assert.equal(r.outfit.bottom, BARE.bottom, 'a swimsuit is not "the clothes to go back to"');
  assert.deepEqual([r.drawnTop, r.print, r.shirt], ['d1', 'p1', '#fff']);
});

test('E at the pool: changes into the swimsuit, then back to the same clothes after leaving', async () => {
  const save = fakeSave({ inventory: { [TRUNKS]: 1, [HOODIE]: 1, [HAT]: 1 }, look: { top: HOODIE, hat: HAT, drawnTop: 'drawn-1' } });
  const sw = new SwimChanger(save);
  assert.equal(await sw.change(), true);
  assert.deepEqual(save.calls[0], ['wear', { bottom: TRUNKS }, 'wear']);
  assert.equal(save.data.look.bottom, TRUNKS);
  assert.ok(sw.state, 'remembers the clothes (survives a reconnect)');
  assert.equal(sw.shouldRestore({ inWater: true, nearPool: false, onIsland: true }), false, 'still in the water');
  assert.equal(sw.shouldRestore({ inWater: false, nearPool: true, onIsland: true }), false, 'on the pool deck');
  assert.equal(sw.shouldRestore({ inWater: false, nearPool: false, onIsland: true }), true, 'walked away');
  assert.equal(sw.shouldRestore({ inWater: false, nearPool: true, onIsland: false }), true, 'went into a building');
  assert.equal(await sw.restore(), true);
  const [, outfit] = save.calls.find((c) => c[0] === 'checkout');
  assert.equal(outfit.top, HOODIE); assert.equal(outfit.hat, HAT); assert.equal(outfit.bottom, BARE.bottom);
  assert.deepEqual(save.calls.at(-1), ['drawnTop', 'drawn-1'], 'drawn top goes back on');
  assert.equal(sw.state, null);
  assert.equal(await sw.restore(), false, 'nothing left to restore');
});

test('wearing a swimsuit by hand is left alone · changing clothes by hand cancels the auto restore', async () => {
  const save = fakeSave({ inventory: { [DRESS]: 1 }, look: { onepiece: DRESS } });
  const sw = new SwimChanger(save);
  assert.equal(await sw.change(), true, 'already in a swimsuit');
  assert.equal(save.calls.length, 0);
  assert.equal(sw.state, null, 'walks around in it freely');
  const save2 = fakeSave({ inventory: { [TRUNKS]: 1, [HOODIE]: 1 } }), sw2 = new SwimChanger(save2);
  await sw2.change();
  save2.data.look.bottom = BARE.bottom; save2.data.look.top = HOODIE; // 직접 갈아입음
  assert.equal(await sw2.restore(), false);
  assert.equal(sw2.state, null);
  assert.ok(!save2.calls.some((c) => c[0] === 'checkout'));
});

test('no swimsuit, guests and failed wears do not change anything', async () => {
  assert.equal(await new SwimChanger(fakeSave()).change(), false);
  assert.equal(await new SwimChanger(fakeSave({ inventory: { [TRUNKS]: 1 }, member: false })).change(), false);
  const save = fakeSave({ inventory: { [TRUNKS]: 1 } });
  save.changeLook = async () => ({ ok: false });
  const sw = new SwimChanger(save);
  assert.equal(await sw.change(), false);
  assert.equal(sw.state, null);
});

test('engine: E at the pool changes clothes first · leaving the pool area or the island restores', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.ok(/async function enterWater\(it\)[\s\S]{0,400}await swimChanger\.change\(\)/.test(engine), 'enterWater changes into a swimsuit');
  assert.ok(engine.indexOf('const swimChanger = new SwimChanger(save);') < engine.indexOf('function setMode('), 'declared before setMode can run');
  assert.ok(/checkSwimRestore\(performance\.now\(\)\); \/\/ 자동으로 갈아입힌 수영복/.test(engine), 'checked every second on the island');
  assert.ok(/if \(m !== 'world' && save\.member\) \{ swimCheckAt = 0; checkSwimRestore/.test(engine), 'checked when leaving the island view');
  assert.ok(/swimLookChanged\(\); toast\(AUTO_SWIM_TOAST\)/.test(engine) && /if \(ok\) \{ swimLookChanged\(\); toast\(RESTORED_TOAST\)/.test(engine), 'redraws my resident and tells the others');
  assert.ok(/function swimLookChanged\(\) \{ interior\?\.setLook\(S\.look\); if \(mode === 'world'\) rebuildPlayer\(\); net\.lookChanged\(S\.look\); \}/.test(engine));
  assert.ok(POOL_AREA_R >= 10 && POOL_AREA_R <= 20);
});
