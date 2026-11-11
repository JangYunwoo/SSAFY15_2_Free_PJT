import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
globalThis.location = { search: '' };
// 브라우저 저장소를 건드리면 바로 실패하게
const forbidden = () => { throw new Error('localStorage must not be used'); };
globalThis.localStorage = { getItem: forbidden, setItem: forbidden, removeItem: forbidden };
const { Save } = await import('../src/game/save.js');
const { authApi } = await import('../src/api/authApi.js');
const { customizationApi } = await import('../src/api/customizationApi.js');
const { profileApi } = await import('../src/api/profileApi.js');
const { prefs } = await import('../src/game/prefs.js');
const { walletApi } = await import('../src/api/walletApi.js');
const { defaultLook } = await import('../src/game/character.js');
const { ui } = await import('../src/game/ui.js');
customizationApi.buy = async () => { throw Object.assign(new Error('없는 아이템'), { status: 400 }); };
let customState = null;
customizationApi.state = async () => structuredClone(customState || { configured: true, look: defaultLook(), coins: ui.get().player?.coins || 0, inventory: {}, house: [], revision: 0 });
customizationApi.applyDesign = async (_slot, designVersionId, _revision, shirt) => {
  customState = { configured: true, look: { ...defaultLook(), top: 'tee', print: designVersionId, shirt }, coins: 0, inventory: {}, house: [], revision: 1 };
};
customizationApi.removeDesign = async () => {
  customState = { configured: true, look: defaultLook(), coins: 0, inventory: {}, house: [], revision: 2 };
};
customizationApi.equip = async () => { if (customState) delete customState.look.print; };
let drawnHairCall = null;
customizationApi.applyDrawnHair = async (creationId, expectedRevision, key) => {
  drawnHairCall = { creationId, expectedRevision, key };
  customState = {
    configured: true,
    look: { ...defaultLook(), drawnHair: creationId },
    coins: 0,
    inventory: {},
    house: [],
    revision: expectedRevision + 1,
  };
};
let drawnTopCall = null;
customizationApi.applyDrawnTop = async (creationId, expectedRevision, key) => {
  drawnTopCall = { creationId, expectedRevision, key };
  customState = { configured: true, look: { ...defaultLook(), top: 'tee', drawnTop: creationId, drawnTopMode: 'surface' }, coins: 0, inventory: {}, house: [], revision: expectedRevision + 1 };
};

// 회원별 프로필을 들고 있는 가짜 서버 (PATCH 는 보낸 칸만 통째로 바꿈)
const server = new Map();
let current = null, patches = [];
const renameRequests = [];
globalThis.fetch = async (url, options = {}) => {
  if (String(url).endsWith('/api/v1/auth/csrf')) {
    return new Response(JSON.stringify({ headerName: 'X-CSRF-TOKEN', token: 'test-token' }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  }
  if (!String(url).endsWith('/api/v1/me/onboarding/nickname')) throw new Error(`unexpected request: ${url}`);
  const { nickname } = JSON.parse(options.body);
  renameRequests.push(nickname);
  return new Response(JSON.stringify({
    account: { id: current, role: 'USER' },
    player: { id: current, nickname, coinBalance: ui.get().player?.coins || 0 },
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const blankProfile = () => ({ look: null, best: {}, dex: {}, house: [], settings: {}, position: null });
profileApi.get = async () => ({ ...blankProfile(), ...server.get(current) });
profileApi.patch = async (fields) => { patches.push({ player: current, fields }); server.set(current, { ...server.get(current), ...fields }); return profileApi.get(); };
const signIn = (save, id, nickname, coinBalance = 0, role = 'USER') => { current = id; return save.adoptMember({ account: { id, role }, player: { id, nickname, coinBalance } }); };

test('member role is published from the authenticated server response', async () => {
  const save = new Save();
  await signIn(save, 'admin-player', 'admin', 0, 'ADMIN');
  assert.equal(ui.get().account.role, 'ADMIN');
  save.expire();
  assert.equal(ui.get().account.role, null);
});

test('member economy never falls back and member data lives on the server', async () => {
  server.clear(); patches = []; renameRequests.length = 0;
  const save = new Save(), stable = save.data;
  await save.login('손님', save.data.look); save.data.coins = 777;
  await signIn(save, 'A', '회원A', 100);
  await save.login('다른이름', save.data.look);
  assert.equal(save.data.name, '다른이름');
  assert.deepEqual(renameRequests, ['다른이름']);
  assert.equal((await save.submit('fruit', 20, 999)).grantedCoins, 0);
  assert.equal(await save.spend(10, 'taxi'), false);
  assert.equal(await save.stamp('nightView', 50), 0);
  assert.equal((await save.buy('anything')).ok, false);
  assert.equal((await save.changeLook({ eyes: 'other' }, 'clinic')).ok, false);
  assert.equal(save.data.coins, 100);
  save.savePosition(33, -8, 1);
  prefs.set('cam.fishing', true);
  await save.flush();
  assert.deepEqual(server.get('A').position, { x: 33, z: -8, ry: 1 });
  assert.equal(server.get('A').best?.fruit, undefined, '서버 제출에 실패한 점수는 프로필에 저장하지 않는다');
  assert.deepEqual(server.get('A').settings, { 'cam.fishing': true });

  await signIn(save, 'B', '회원B');
  assert.equal(save.lastPosition(), null); assert.equal(save.data.coins, 0);
  assert.equal(prefs.get('cam.fishing'), undefined);
  await signIn(save, 'A', '회원A', 100);
  assert.equal(save.lastPosition().x, 33); assert.equal(save.data.best.fruit, undefined);
  assert.equal(prefs.get('cam.fishing'), true);

  save.expire(); assert.equal(save.member, true); assert.equal(save.data.coins, 0);
  save.guest(); assert.equal(save.data, stable); assert.equal(save.data.coins, 777); assert.equal(save.data.name, '손님');
  assert.ok(patches.every((p) => p.player === 'A'));
});

test('member scores wait for server acceptance and an old invalid best can decrease', async () => {
  server.clear(); patches = [];
  server.set('score-owner', { best: { homerun: 10000 } });
  const save = new Save(); await signIn(save, 'score-owner', '타자', 100);
  let resolve;
  save.tickets.submit = () => new Promise(done => { resolve = done; });
  const pending = save.submit('homerun', 15000, 99999);
  assert.equal(save.data.best.homerun, 10000, '서버 응답 전에 점수를 기록하지 않는다');
  resolve({ accepted: false, reason: 'score_rate', best: 650, newBest: false, coins: 0, coinBalance: 100 });
  const rejected = await pending;
  assert.equal(rejected.best, 650); assert.equal(save.data.best.homerun, 650);
  assert.equal(rejected.isBest, false); assert.equal(rejected.grantedCoins, 0);
  await save.flush(); assert.equal(patches.some(p => p.fields.best), false);
  save.tickets.submit = async () => ({ accepted: true, best: 750, newBest: true, coins: 750, coinBalance: 850 });
  const valid = await save.submit('homerun', 750, 99999);
  assert.equal(valid.best, 750); assert.equal(valid.isBest, true); assert.equal(valid.grantedCoins, 750);
  save.reset();
});

test('failed or taste submissions never promote a client score to a member best', async () => {
  const save = new Save(); await signIn(save, 'score-other', '타자', 100);
  save.data.best.homerun = 650;
  save.tickets.submit = async () => { throw new Error('network'); };
  assert.equal((await save.submit('homerun',10000,10000)).isBest, false);
  assert.equal(save.data.best.homerun,650);
  save.tickets.submit = async () => ({ accepted: true, reason: 'taste', taste: true, best: 650, newBest: false, coins: 0, coinBalance: 100 });
  const taste = await save.submit('homerun',750,750);
  assert.equal(taste.best,650); assert.equal(taste.isBest,false);
  save.reset();
});

test('member can edit the prefilled resident name', async () => {
  const source = await readFile(new URL('../src/components/MakeScreen.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /readOnly=\{!!account\}/);
  assert.match(source, /value=\{name\} maxLength=\{8\}/);
});

test('paid nickname change updates name and balance only after server success', async () => {
  server.clear();
  const save = new Save();
  await signIn(save, 'rename-user', '기존이름', 15_000);
  const original = authApi.renameNickname;
  const keys = [];
  let lost = true;
  authApi.renameNickname = async (nickname, key) => {
    keys.push(key);
    if (lost) { lost = false; throw Object.assign(new Error('서버에 연결하지 못했어요.'), { status: 0, code: 'NETWORK' }); }
    return { player: { id: 'rename-user', nickname, coinBalance: 5_000 } };
  };
  assert.equal((await save.renameNickname('새이름')).ok, false);
  assert.deepEqual(await save.renameNickname('새이름'), { ok: true, nickname: '새이름', coinBalance: 5_000 });
  assert.ok(keys[0]);
  assert.equal(keys[1], keys[0], '응답을 못 받은 같은 변경은 같은 Idempotency-Key 로 다시 보낸다 (두 번 차감 안 됨)');
  assert.equal(ui.get().player.nickname, '새이름');
  assert.equal(ui.get().player.coins, 5_000);

  authApi.renameNickname = async () => { throw Object.assign(new Error('이미 사용 중인 닉네임입니다.'), { status: 409 }); };
  assert.deepEqual(await save.renameNickname('중복이름'), { ok: false, message: '이미 사용 중인 닉네임입니다.' });
  assert.equal(ui.get().player.nickname, '새이름');
  assert.equal(ui.get().player.coins, 5_000);
  authApi.renameNickname = original;
});

test('title screen uses GitLab when configured, keeps safe login fallback, and has no guest entry', async () => {
  const source = await readFile(new URL('../src/components/TitleScreen.jsx', import.meta.url), 'utf8');
  assert.match(source, /\/api\/v1\/auth\/gitlab\/start/);
  assert.match(source, /onAuth\('login'\)/);
  assert.match(source, /gitlabEnabled === true &&/);
  assert.doesNotMatch(source, /손님으로 체험하기/);
});

test('a delayed wallet refresh cannot overwrite a newer purchase balance', async () => {
  server.clear();
  const save = new Save();
  await signIn(save, 'wallet-user', '지갑주민', 1_000);
  let resolveWallet;
  const originalWallet = walletApi.wallet;
  walletApi.wallet = () => new Promise((resolve) => { resolveWallet = resolve; });

  const refresh = save.refreshCoins();
  save.setCoins(500);
  resolveWallet({ coinBalance: 1_000 });
  await refresh;
  walletApi.wallet = originalWallet;

  assert.equal(save.data.coins, 500);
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
  const originalSession = authApi.session;
  const originalMe = authApi.me;
  authApi.session = async () => { throw Object.assign(new Error('network'), { status: 0 }); };
  const save = new Save(); await save.resume();
  assert.equal(save.member, false);
  current = 'A';
  authApi.session = async () => ({ authenticated: true });
  authApi.me = async () => ({ player: { id: 'A', nickname: '회원A', coinBalance: 120 } });
  await save.resume();
  assert.equal(save.authenticated, true); assert.equal(save.data.coins, 120);
  authApi.session = originalSession;
  authApi.me = originalMe;
});

test('anonymous startup does not request the protected me endpoint', async () => {
  const originalSession = authApi.session;
  const originalMe = authApi.me;
  let meCalls = 0, expected;
  authApi.session = async (value) => { expected = value; return { authenticated: false }; };
  authApi.me = async () => { meCalls++; throw new Error('unexpected /me request'); };
  const save = new Save();
  assert.equal(await save.resume(), false);
  assert.equal(save.member, false);
  assert.equal(meCalls, 0);
  assert.equal(expected, false);
  authApi.session = originalSession;
  authApi.me = originalMe;
});

test('returning member marks the session check as expected for server diagnostics', async () => {
  const originalSession = authApi.session;
  let expected;
  authApi.session = async (value) => { expected = value; return { authenticated: false }; };
  const save = new Save();
  save.member = true; save.authenticated = true; save.data.playerId = 'known-player';
  assert.equal(await save.resume(), false);
  assert.equal(expected, true);
  assert.equal(save.authenticated, false);
  authApi.session = originalSession;
});

test('a drawn shirt is worn as a tee print and taken off when another top is put on', async () => {
  server.clear(); patches = []; customState = null;
  const save = new Save();
  await signIn(save, 'C', '회원C');
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  assert.equal((await save.wearPrint(id, '#ff6b8b')).ok, true);
  assert.equal(save.data.look.top, 'tee'); assert.equal(save.data.look.shirt, '#ff6b8b'); assert.equal(save.data.look.print, id);
  assert.equal(save.customRevision, 1);
  assert.equal(server.get('C')?.look?.print, undefined, '생성 상의는 프로필 PATCH가 아니라 커스터마이징 서버에 저장한다');
  assert.equal((await save.changeLook({ top: 'tee' }, 'wear')).ok, true);
  assert.equal(save.data.look.print, undefined);
  await save.flush();
});

test('a saved hair drawing is applied with the current customization revision', async () => {
  server.clear(); patches = []; customState = null; drawnHairCall = null;
  const save = new Save();
  await signIn(save, 'H', 'hair-user');
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const before = save.customRevision;

  assert.equal((await save.applyDrawnHair(id)).ok, true);
  assert.equal(drawnHairCall.creationId, id);
  assert.equal(drawnHairCall.expectedRevision, before);
  assert.ok(drawnHairCall.key);
  assert.equal(save.data.look.drawnHair, id);
  assert.equal(save.customRevision, before + 1);
});

test('a saved top drawing is applied with the current customization revision', async () => {
  server.clear(); patches = []; customState = null; drawnTopCall = null;
  const save = new Save(); await signIn(save, 'T', 'top-user');
  const id = '1f8fad5b-d9cb-469f-a165-70867728950e', before = save.customRevision;
  assert.equal((await save.applyDrawnTop(id)).ok, true);
  assert.deepEqual({ creationId: drawnTopCall.creationId, expectedRevision: drawnTopCall.expectedRevision }, { creationId: id, expectedRevision: before });
  assert.ok(drawnTopCall.key); assert.equal(save.data.look.drawnTop, id); assert.equal(save.customRevision, before + 1);
});

test('member taxi fare is paid on the server and a lost reply is retried with the same key', async () => {
  server.clear();
  const calls = [];
  let reply = 'lost';
  walletApi.rideTaxi = async (destination, key) => {
    calls.push({ destination, key });
    if (reply === 'lost') throw Object.assign(new Error('서버에 연결하지 못했어요.'), { status: 0, code: 'NETWORK' });
    if (reply === 'poor') throw Object.assign(new Error('택시비가 모자랍니다.'), { status: 422, code: 'INSUFFICIENT_COIN', details: { fare: 80, coinBalance: 3 } });
    return { fare: 30, coinBalance: 70 };
  };
  const save = new Save();
  await signIn(save, 'A', '회원A', 100);
  assert.equal((await save.rideTaxi('남산타워', 30)).ok, false);
  assert.equal(save.data.coins, 100);
  reply = 'ok';
  assert.deepEqual(await save.rideTaxi('남산타워', 30), { ok: true, fare: 30 }, '회원 요금은 서버가 정한 값');
  assert.equal(save.data.coins, 70);
  assert.equal(calls[0].key, calls[1].key);
  await save.rideTaxi('남산타워', 30);
  assert.notEqual(calls[2].key, calls[1].key);
  reply = 'poor';
  assert.deepEqual(await save.rideTaxi('잠실', 80), { ok: false, message: '냥이 모자라요' });
  assert.equal(save.data.coins, 3);

  reply = 'ok'; calls.length = 0;
  walletApi.rideTaxi = async (...args) => {
    const [destination, key, parcelId, at] = args;
    calls.push({ destination, key, parcelId, at, args });
    return { fare: 0, coinBalance: 0 };
  };
  await save.rideTaxi('남산타워', 30, undefined, { x: 4.123, z: -12.5 });
  assert.deepEqual(calls[0].at, { x: 4.12, z: -12.5 }, '일반 목적지는 내릴 자리를 보내 서버가 요금을 정한다');
  assert.ok(!calls[0].args.includes(30), '화면이 계산한 요금은 서버로 보내지 않는다');
  const walletSource = await readFile(new URL('../src/api/walletApi.js', import.meta.url), 'utf8');
  assert.doesNotMatch(walletSource.match(/rideTaxi:.*$/m)[0], /fare/, '택시 요청 본문에 요금이 없다 (13번 9-3)');
  await save.rideTaxi('내 집', 0, 'parcel-1', { x: 1, z: 2 });
  assert.equal(calls[1].at, null, '내 부동산(무료)은 자리를 보내지 않는다');

  save.guest(); save.data.coins = 50; calls.length = 0;
  assert.deepEqual(await save.rideTaxi('남산타워', 30), { ok: true });
  assert.equal(save.data.coins, 20);
  assert.equal(calls.length, 0);
});
