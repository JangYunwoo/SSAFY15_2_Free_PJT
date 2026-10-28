import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location = { search: '' };
const storage = new Map();
globalThis.localStorage = { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) };
const { Save } = await import('../src/game/save.js');
const { defaultLook } = await import('../src/game/character.js');
const { customizationApi: api } = await import('../src/api/customizationApi.js');
const { layoutError } = await import('../src/game/placementRules.js');
const { profileApi } = await import('../src/api/profileApi.js');
profileApi.get = async () => ({ look: null, house: [], best: {}, dex: {}, settings: {}, position: null });
const state = () => ({ configured: true, revision: 1, coins: 1000, inventory: {}, house: [], look: defaultLook() });
const member = (id = 'A') => {
  const save = new Save(); save.adoptMember({ player: { id, nickname: id, coinBalance: 1000 } }); return save;
};
test('server appearance, simultaneous accessories, inventory and layout survive a fresh session without local cosmetics', async () => {
  storage.clear();
  const server = { ...state(), look: { ...defaultLook(), top: 'hoodie_yellow', hat: 'cap_red', faceAcc: 'glasses_round', backAcc: 'backpack_yellow' },
    inventory: { hoodie_yellow: 1, chair_wood: 2 }, house: [{ itemId: 'chair_wood', x: 0, z: 0, rot: 1 }] };
  api.state = async () => structuredClone(server);
  const first = member(); await first.loadCustomization(); first.guest(); storage.clear();
  const second = member(); await second.loadCustomization();
  assert.deepEqual(second.data.look, server.look); assert.deepEqual(second.data.house, server.house);
  assert.equal(second.data.inventory.chair_wood, 2);
  assert.equal(storage.size, 0);
});
test('an uncertain purchase retries with the same key and uses fresh state instead of an old replay snapshot', async () => {
  api.state = async () => state(); const save = member(); await save.loadCustomization();
  const keys = [];
  api.buy = async (id, count, key) => { keys.push(key); if (keys.length === 1) throw Object.assign(new Error('network'), { status: 0 }); return { coins: 1 }; };
  assert.equal((await save.buy('chair_wood')).ok, false);
  api.state = async () => ({ ...state(), coins: 700, inventory: { chair_wood: 1 } });
  assert.equal((await save.buy('chair_wood')).ok, true);
  assert.equal(keys[0], keys[1]); assert.equal(save.data.coins, 700); assert.equal(save.data.inventory.chair_wood, 1);
});
test('a late response cannot overwrite a different account', async () => {
  api.state = async () => state(); const save = member(); await save.loadCustomization();
  let resolve; api.buy = () => new Promise((r) => { resolve = r; });
  const request = save.buy('chair_wood');
  save.adoptMember({ player: { id: 'B', nickname: 'B', coinBalance: 9 } }); resolve(state());
  assert.equal((await request).ok, false); assert.equal(save.playerId, 'B'); assert.equal(save.data.coins, 9);
});
test('failed house save keeps the last confirmed layout', async () => {
  api.state = async () => state(); const save = member(); await save.loadCustomization();
  api.house = async () => { throw Object.assign(new Error('overlap'), { status: 422 }); };
  assert.equal((await save.saveHouse([{ itemId: 'chair_wood', x: 0, z: 0, rot: 0 }])).ok, false);
  assert.deepEqual(save.data.house, []);
});
test('placement checks rotated footprints, overlaps, walls and entrance', () => {
  const chair = { itemId: 'chair_wood', x: 0, z: 0, rot: 0 };
  assert.equal(layoutError([chair, { ...chair, x: 1, rot: 1 }]), null);
  assert(layoutError([chair, chair])); assert(layoutError([{ ...chair, x: 4.5 }]));
  assert(layoutError([{ ...chair, z: 3 }])); assert(layoutError([{ itemId: 'bed_pink', x: 3.5, z: 0, rot: 1 }]));
});

test('legacy profile print cannot override server-backed generated clothing', async () => {
  storage.clear();
  const legacy = { ...defaultLook(), top: 'tee', print: '0f8fad5b-d9cb-469f-a165-70867728950e', shirt: '#FF0000' };
  profileApi.get = async () => ({ look: legacy, house: [], best: {}, dex: {}, settings: {}, position: null });
  api.state = async () => ({ ...state(), look: { ...defaultLook(), shirt: '#00FF00' } });
  const save = new Save();
  await save.adoptMember({ player: { id: 'A', nickname: 'A', coinBalance: 1000 } });
  await save.loadCustomization();
  assert.equal(save.data.look.print, undefined);
  assert.equal(save.data.look.shirt, '#00FF00');
});

test('the clinic sells eyebrows, eyes, nose, mouth and cheeks, each for a price', async () => {
  const { CLINIC_PARTS, customItems } = await import('../src/data/customization.js');
  assert.deepEqual(CLINIC_PARTS.map(([, k]) => k), ['brows', 'eyes', 'nose', 'mouth', 'cheek']);
  for (const [slot, k] of CLINIC_PARTS) {
    const sold = customItems('face').filter((it) => it.slot === slot);
    assert(sold.length > 0, k);
    for (const it of sold) { assert(it.price > 0, it.id); assert.deepEqual(Object.keys(it.patch), [k], it.id); }
  }
  storage.clear();
  const save = new Save(); save.guest(); save.data.coins = 450;
  assert.equal((await save.changeLook({ brows: 'arch', cheek: 'heart' }, 'clinic')).ok, true);
  assert.equal(save.data.coins, 0);
  assert.equal(save.data.look.brows, 'arch'); assert.equal(save.data.look.cheek, 'heart');
  assert.equal((await save.changeLook({ brows: 'thick' }, 'clinic')).ok, false); // 기본 눈썹은 옷장에서
});
