import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location = { search: '' };
const storage = new Map();
globalThis.localStorage = { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) };
const { Save } = await import('../src/game/save.js');
const { authApi } = await import('../src/api/authApi.js');

test('member economy never falls back, guest data survives account changes and network failure', async () => {
  storage.clear(); const guest = { name: '손님', coins: 777, inventory: { souvenir: 2 } };
  storage.set('seoul-island-save-v2', JSON.stringify(guest));
  const save = new Save(), stable = save.data;
  save.adoptMember({ player: { id: 'A', nickname: '회원A', coinBalance: 100 } });
  await save.login('다른이름', save.data.look);
  assert.equal(save.data.name, '회원A');
  assert.equal((await save.submit('fruit', 20, 999)).grantedCoins, 0);
  assert.equal(await save.spend(10, 'taxi'), false);
  assert.equal(await save.stamp('nightView', 50), 0);
  assert.equal((await save.buy('anything')).ok, false);
  assert.equal((await save.sell('anything')).ok, false);
  assert.equal((await save.changeLook({ eyes: 'other' }, 'clinic')).ok, false);
  assert.equal(save.data.coins, 100);
  assert.equal(storage.get('seoul-island-save-v2'), JSON.stringify(guest));
  save.savePosition(33, -8, 1);
  save.adoptMember({ player: { id: 'B', nickname: '회원B', coinBalance: 0 } });
  assert.equal(save.lastPosition(), null); assert.equal(save.data.coins, 0);
  save.adoptMember({ player: { id: 'A', nickname: '회원A', coinBalance: 100 } });
  assert.equal(save.lastPosition().x, 33);
  authApi.me = async () => { throw Object.assign(new Error('network'), { status: 0 }); };
  const reopened = new Save(); await reopened.resume();
  assert.equal(reopened.member, true); assert.equal(reopened.authenticated, false);
  await reopened.submit('fruit', 20, 999); assert.equal(reopened.data.coins, 0);
  save.expire(); assert.equal(save.member, true); assert.equal(save.data.coins, 0);
  save.guest(); assert.equal(save.data, stable); assert.equal(save.data.coins, 777); assert.equal(save.data.name, '손님');
});

test('a member locked by a failed first check is unlocked once the session answers again', async () => {
  storage.clear();
  const save = new Save();
  save.adoptMember({ player: { id: 'A', nickname: '회원A', coinBalance: 100 } });
  authApi.me = async () => { throw Object.assign(new Error('network'), { status: 0 }); };
  const reopened = new Save(); await reopened.resume();
  assert.equal(reopened.authenticated, false);
  authApi.me = async () => ({ player: { id: 'A', nickname: '회원A', coinBalance: 120 } });
  await reopened.resume();
  assert.equal(reopened.authenticated, true); assert.equal(reopened.data.coins, 120);
});
