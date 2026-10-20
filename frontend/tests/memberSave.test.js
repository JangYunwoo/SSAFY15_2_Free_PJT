import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location = { search: '' };
// 브라우저 저장소를 건드리면 바로 실패하게
const forbidden = () => { throw new Error('localStorage must not be used'); };
globalThis.localStorage = { getItem: forbidden, setItem: forbidden, removeItem: forbidden };
const { Save } = await import('../src/game/save.js');
const { authApi } = await import('../src/api/authApi.js');
const { profileApi } = await import('../src/api/profileApi.js');
const { prefs } = await import('../src/game/prefs.js');

// 회원별 프로필을 들고 있는 가짜 서버 (PATCH 는 보낸 칸만 통째로 바꿈)
const server = new Map();
let current = null, patches = [];
const blankProfile = () => ({ look: null, best: {}, dex: {}, house: [], settings: {}, position: null });
profileApi.get = async () => ({ ...blankProfile(), ...server.get(current) });
profileApi.patch = async (fields) => { patches.push({ player: current, fields }); server.set(current, { ...server.get(current), ...fields }); return profileApi.get(); };
const signIn = (save, id, nickname, coinBalance = 0) => { current = id; return save.adoptMember({ player: { id, nickname, coinBalance } }); };

test('member economy never falls back and member data lives on the server', async () => {
  server.clear(); patches = [];
  const save = new Save(), stable = save.data;
  await save.login('손님', save.data.look); save.data.coins = 777;
  await signIn(save, 'A', '회원A', 100);
  await save.login('다른이름', save.data.look);
  assert.equal(save.data.name, '회원A');
  assert.equal((await save.submit('fruit', 20, 999)).grantedCoins, 0);
  assert.equal(await save.spend(10, 'taxi'), false);
  assert.equal(await save.stamp('nightView', 50), 0);
  assert.equal((await save.buy('anything')).ok, false);
  assert.equal((await save.sell('anything')).ok, false);
  assert.equal((await save.changeLook({ eyes: 'other' }, 'clinic')).ok, false);
  assert.equal(save.data.coins, 100);
  save.savePosition(33, -8, 1);
  prefs.set('cam.fishing', true);
  await save.flush();
  assert.deepEqual(server.get('A').position, { x: 33, z: -8, ry: 1 });
  assert.equal(server.get('A').best.fruit, 20);
  assert.deepEqual(server.get('A').settings, { 'cam.fishing': true });

  await signIn(save, 'B', '회원B');
  assert.equal(save.lastPosition(), null); assert.equal(save.data.coins, 0);
  assert.equal(prefs.get('cam.fishing'), undefined);
  await signIn(save, 'A', '회원A', 100);
  assert.equal(save.lastPosition().x, 33); assert.equal(save.data.best.fruit, 20);
  assert.equal(prefs.get('cam.fishing'), true);

  save.expire(); assert.equal(save.member, true); assert.equal(save.data.coins, 0);
  save.guest(); assert.equal(save.data, stable); assert.equal(save.data.coins, 777); assert.equal(save.data.name, '손님');
  assert.ok(patches.every((p) => p.player === 'A'));
});

test('guests are never sent to the server and a failed profile load never overwrites it', async () => {
  server.clear(); patches = [];
  const save = new Save();
  await save.login('손님', save.data.look);
  save.savePosition(1, 2, 0); await save.submit('fruit', 5, 10);
  await save.flush();
  assert.equal(patches.length, 0);

  server.set('A', { best: { fruit: 99 } });
  const get = profileApi.get;
  profileApi.get = async () => { throw Object.assign(new Error('network'), { status: 0 }); };
  await signIn(save, 'A', '회원A');
  profileApi.get = get;
  await save.submit('fruit', 1, 0); save.savePosition(5, 5, 0);
  await save.flush();
  assert.equal(patches.length, 0);
  assert.equal(server.get('A').best.fruit, 99);
});

test('a failed first session check is retried and adopts the member', async () => {
  server.clear();
  authApi.me = async () => { throw Object.assign(new Error('network'), { status: 0 }); };
  const save = new Save(); await save.resume();
  assert.equal(save.member, false);
  current = 'A';
  authApi.me = async () => ({ player: { id: 'A', nickname: '회원A', coinBalance: 120 } });
  await save.resume();
  assert.equal(save.authenticated, true); assert.equal(save.data.coins, 120);
});

test('a drawn shirt is worn as a tee print and taken off when another top is put on', async () => {
  server.clear(); patches = [];
  const save = new Save();
  await signIn(save, 'C', '회원C');
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  save.wearPrint(id, '#ff6b8b');
  assert.equal(save.data.look.top, 'tee'); assert.equal(save.data.look.shirt, '#ff6b8b'); assert.equal(save.data.look.print, id);
  await save.flush();
  assert.equal(server.get('C').look.print, id);
  assert.equal((await save.changeLook({ top: 'tee' }, 'wear')).ok, true);
  assert.equal(save.data.look.print, undefined);
});
