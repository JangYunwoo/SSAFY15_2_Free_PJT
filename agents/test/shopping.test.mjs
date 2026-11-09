// node --test agents/test/shopping.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHOPS, ShopOccupancy, Shopping, shopOpen, wearableFor } from '../shopping.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Goals } from '../goals.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const card = { nickname: '쇼핑시험', spot: { x: 42.5, z: 90.5 }, talk: 50 };
const catalog = [
  { id: 'chair', kind: 'furniture', name: '의자', price: 300 },
  { id: 'lamp', kind: 'furniture', name: '스탠드', price: 400 },
  { id: 'tee', kind: 'top', slot: 'top', name: '티셔츠', price: 200 },
];

/** 서버 흉내: 상품 · 지갑 · 집 가구 원장, 구매는 코인을 빼고 아이템을 준다 (돈이 모자라면 422) */
function server({ coins = 20_000, house = [], buy = null } = {}) {
  const st = { coins, house: [...house], inventory: {}, revision: 3 };
  const calls = [];
  const api = async (method, path, body) => {
    calls.push({ method, path, body, place: api.wander?.place, x: api.wander?.x, z: api.wander?.z });
    const ok = (json) => ({ ok: true, status: 200, json });
    if (path === '/api/v1/customization/items') return ok(catalog);
    if (path === '/api/v1/me/customization') return ok({ coins: st.coins, house: st.house.map((h) => ({ ...h })), inventory: { ...st.inventory }, revision: st.revision });
    if (path === '/api/v1/me/customization/purchases') {
      if (buy) return buy(body);
      const item = catalog.find((i) => i.id === body.itemId);
      if (st.coins < item.price) return { ok: false, status: 422, json: { code: 'INSUFFICIENT_COIN' } };
      st.coins -= item.price; st.inventory[item.id] = (st.inventory[item.id] ?? 0) + 1;
      return ok({ itemId: item.id, price: item.price, coins: st.coins });
    }
    if (path === '/api/v1/me/customization/house') {
      if (body.revision !== st.revision) return { ok: false, status: 409, json: { code: 'LAYOUT_CHANGED' } };
      st.house = body.items; st.revision++;
      return ok({ house: st.house, revision: st.revision });
    }
    return { ok: false, status: 404, json: {} };
  };
  return { api, calls, st };
}

/** 가상 시계: sleep 하면 걸음도 같이 진행 */
function setup(opts = {}, { now0 = Date.parse('2026-11-07T12:00:00+09:00'), travelOk = true, shops = { furniture: SHOPS.furniture }, occupancy = new ShopOccupancy(), peopleIn = () => 0, who = card } = {}) {
  let t = now0;
  const wander = new Wanderer(grid, who, { rng: () => 0.5 });
  wander.autopilot = false;
  const s = server(opts);
  s.api.wander = wander;
  const places = [];
  const sleep = async (ms) => {
    for (let left = ms; left > 0; left -= 100) { t += Math.min(100, left); wander.step(Math.min(100, left) / 1000); places.push({ place: wander.place, x: wander.x, z: wander.z }); }
    await Promise.resolve();
  };
  const shopping = new Shopping({ card: who, api: s.api, wander, occupancy, shops, rng: () => 0.5, sleep, now: () => t, peopleIn });
  const trips = [];
  const travel = async (target, why) => {
    trips.push(why);
    if (!travelOk) return false;
    wander.x = target.x; wander.z = target.z;
    return true;
  };
  return { s, wander, shopping, travel, places, trips, now: () => t, advance: (ms) => { t += ms; } };
}

test('후보: 살 가구가 있으면 쇼핑, 집이 꽉 찼거나 지갑이 비면 안 감', async () => {
  const a = setup();
  await a.shopping.refresh(true);
  assert.equal(a.shopping.candidate()?.id, 'shopping');
  const full = setup({ house: Array.from({ length: 6 }, (_, i) => ({ itemId: `x${i}`, x: 0, z: 0 })) });
  await full.shopping.refresh(true);
  assert.equal(full.shopping.candidate(), null, '집에 놓을 자리가 없음');
  const poor = setup({ coins: 0 });
  await poor.shopping.refresh(true);
  assert.equal(poor.shopping.candidate(), null, '돈이 없음');
});

test('입장 · 둘러보기 · 구매: 가게 안 방 좌표로 보이고, 실제 코인을 쓰고 아이템을 받아 집에 놓는다', async () => {
  const a = setup();
  const r = await a.shopping.session({ travel: a.travel, spots: grid.spots });
  assert.notEqual(r.ok, false, r.summary);
  assert.equal(r.count, 1);
  assert.ok(r.coins < 0, '코인을 썼다');
  assert.deepEqual(a.trips, ['shop:furniture'], '월드 이동으로 가게 문 앞까지');
  const inside = a.places.filter((p) => p.place === 'shop:furniture');
  assert.ok(inside.length > 50, '가게 안에서 머문 시간');
  assert.ok(inside.every((p) => Math.abs(p.x) <= 4.6 && Math.abs(p.z) <= 3.6), '가게 안에서는 방 좌표 (같은 가게 사람 화면에 보임)');
  assert.ok(new Set(inside.map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`)).size > 3, '진열대를 둘러보며 움직인다');
  const buy = a.s.calls.find((c) => c.path === '/api/v1/me/customization/purchases');
  assert.equal(buy.place, 'shop:furniture', '구매는 가게 안에서');
  assert.equal(Object.values(a.s.st.inventory).reduce((x, y) => x + y, 0), 1, '아이템 한 개 지급');
  assert.equal(a.s.st.house.length, 1, '산 가구를 집에 놓음');
  assert.equal(a.s.st.coins, 20_000 + r.coins);
  assert.equal(a.wander.place, 'world', '다 사고 나옴');
  assert.ok(Math.hypot(a.wander.x - 42.5, a.wander.z - 90.5) < 1, '가게 문 앞으로 나옴');
  assert.equal(a.shopping.candidate(), null, '산 직후에는 바로 또 가지 않음');
});

test('잔액 부족: 계산대에서 구매가 실패하면 실패로 끝내고 백오프 (같은 구매를 되풀이하지 않음)', async () => {
  const a = setup({ buy: () => ({ ok: false, status: 422, json: { code: 'INSUFFICIENT_COIN' } }) });
  const r = await a.shopping.session({ travel: a.travel, spots: grid.spots });
  assert.equal(r.ok, false);
  assert.equal(r.failure, 'INSUFFICIENT_COIN');
  assert.equal(a.s.calls.filter((c) => c.path === '/api/v1/me/customization/purchases').length, 1, '구매 요청은 한 번만');
  assert.equal(a.wander.place, 'world', '실패해도 가게 밖으로 나옴');
  assert.equal(a.shopping.candidate(), null, '쉬는 동안은 후보에서 빠짐');
  a.advance(16 * 60_000);
  await a.shopping.refresh(true);
  assert.equal(a.shopping.candidate()?.id, 'shopping', '쉼이 끝나면 다시 고를 수 있음');
});

test('네트워크 오류 · 서버 오류: 에이전트가 죽지 않고 실패로 끝남', async () => {
  const a = setup({ buy: () => { throw new Error('socket hang up'); } });
  const r = await a.shopping.session({ travel: a.travel, spots: grid.spots });
  assert.equal(r.failure, 'NETWORK');
  assert.equal(a.wander.place, 'world');
});

test('상점 닫힘: 들어가지 않고 실패, 실패가 이어지면 쉼이 길어진다', async () => {
  const closed = { furniture: { ...SHOPS.furniture, hours: [9, 10] } };
  const a = setup({}, { shops: closed });
  assert.equal(shopOpen(closed.furniture, a.now()), false);
  const r1 = await a.shopping.session({ travel: a.travel, spots: grid.spots });
  assert.equal(r1.failure, 'SHOP_CLOSED');
  assert.equal(a.trips.length, 0, '닫힌 가게로는 가지도 않음');
  const firstWait = a.shopping.blockedUntil - a.now();
  a.advance(firstWait + 1);
  const r2 = await a.shopping.session({ travel: a.travel, spots: grid.spots });
  assert.equal(r2.failure, 'SHOP_CLOSED');
  assert.ok(a.shopping.blockedUntil - a.now() > firstWait, '두 번째 쉼이 더 길다');
  assert.ok(a.s.calls.every((c) => c.path !== '/api/v1/me/customization/purchases'));
});

test('수용 인원: 가게가 꽉 차면 못 들어가고 다른 일로 (사람이 들어가 있어도 셈)', async () => {
  const occupancy = new ShopOccupancy();
  occupancy.enter('furniture', 'A', 3); occupancy.enter('furniture', 'B', 3);
  const a = setup({}, { occupancy, peopleIn: () => 1 });
  await a.shopping.refresh(true);
  assert.equal(a.shopping.candidate(), null, '에이전트 2 + 사람 1 = 3명');
  const r = await a.shopping.session({ travel: a.travel, spots: grid.spots });
  assert.equal(r.failure, 'SHOP_FULL');
  occupancy.leave('furniture', 'A');
  const b = setup({}, { occupancy, peopleIn: () => 1 });
  await b.shopping.refresh(true);
  assert.equal(b.shopping.candidate()?.id, 'shopping', '한 명 나가면 자리 생김');
});

test('수용 인원: 들어가 있는 동안 자리를 차지하고 나오면 비운다', async () => {
  const occupancy = new ShopOccupancy();
  const a = setup({}, { occupancy });
  let seen = 0;
  const sleep0 = a.shopping.sleep;
  a.shopping.sleep = async (ms) => { seen = Math.max(seen, occupancy.count('furniture')); return sleep0(ms); };
  await a.shopping.session({ travel: a.travel, spots: grid.spots });
  assert.equal(seen, 1);
  assert.equal(occupancy.count('furniture'), 0);
});

test('이동 실패: 가게에 못 가면 실패 · 가게 안에 들어가지 않음', async () => {
  const a = setup({}, { travelOk: false });
  const r = await a.shopping.session({ travel: a.travel, spots: grid.spots });
  assert.equal(r.failure, 'TRAVEL_FAILED');
  assert.ok(a.places.every((p) => p.place === 'world'));
});

test('살 게 사라짐: 둘러보는 사이 돈이 없어지면 구경만 하고 나옴 (성공, 구매 없음)', async () => {
  const a = setup();
  const refresh0 = a.shopping.refresh.bind(a.shopping);
  let n = 0;
  a.shopping.refresh = async (force) => { if (++n === 2) a.s.st.coins = 0; return refresh0(force); };
  const r = await a.shopping.session({ travel: a.travel, spots: grid.spots });
  assert.notEqual(r.ok, false);
  assert.equal(r.count, 0);
  assert.ok(a.s.calls.every((c) => c.path !== '/api/v1/me/customization/purchases'));
});

test('가게 문 자리: 걷기 지도 명소에 있거나, 문 좌표 16칸 안에 걷기 칸이 있다 (가구점 · 옷가게 · 성형외과 · 미용실)', () => {
  const shopping = new Shopping({ card, api: async () => ({ ok: false }), wander: new Wanderer(grid, card, { rng: () => 0.5 }) });
  for (const shop of Object.values(SHOPS)) {
    const spot = grid.spots.find((s) => s.id === shop.spot) ?? shopping.doorOf(shop);
    assert.ok(spot && grid.canWalk(spot.x, spot.z), shop.id);
  }
});

test('옷 · 얼굴 · 머리 고르기: 그 가게가 파는 칸 · 안 가진 것 · 안 입은 것 · 쓸 수 있는 냥의 15% 안', () => {
  const cat = [
    { id: 'tee', slot: 'top', kind: 'top', price: 200 }, { id: 'cap', slot: 'hat', kind: 'hat', price: 300 },
    { id: 'eyes', slot: 'eyeItem', kind: 'eyeItem', price: 300 }, { id: 'bob', slot: 'hairItem', kind: 'hairItem', price: 250 },
    { id: 'gift', slot: 'top', kind: 'top', price: 0, reward: true }, { id: 'chair', kind: 'furniture', price: 100 },
  ];
  const state = (inventory = {}, equipped = {}) => ({ coin: 10_000, catalog: cat, customization: { inventory, equipped } });
  assert.equal(wearableFor(SHOPS.boutique, state(), card, 10_000).slot === 'top' || wearableFor(SHOPS.boutique, state(), card, 10_000).slot === 'hat', true);
  assert.equal(wearableFor(SHOPS.clinic, state(), card, 10_000).id, 'eyes');
  assert.equal(wearableFor(SHOPS.salon, state(), card, 10_000).id, 'bob');
  assert.equal(wearableFor(SHOPS.salon, state({ bob: 1 }), card, 10_000), null, '이미 가짐');
  assert.equal(wearableFor(SHOPS.clinic, state({}, { eyeItem: 'eyes' }), card, 10_000), null, '이미 그 얼굴');
  assert.equal(wearableFor(SHOPS.salon, state(), card, 1000), null, '1000냥의 15% = 150냥 < 250냥');
});

test('미용실: 문 앞 → 가게 안 → 의자에 앉아 → 머리 사서 바로 바꾸고(원장 · 장비) 섬에 새 외모를 알린 뒤 나온다', async () => {
  const cat = [{ id: 'bob', slot: 'hairItem', kind: 'hairItem', name: '단발', price: 250 }];
  let t = Date.parse('2026-11-07T12:00:00+09:00');
  const wander = new Wanderer(grid, card, { rng: () => 0.5 });
  wander.autopilot = false;
  const st = { coins: 10_000, inventory: {}, equipped: {} };
  const calls = [];
  const api = async (method, path, body) => {
    calls.push({ method, path, body, place: wander.place });
    const ok = (json) => ({ ok: true, status: 200, json });
    if (path === '/api/v1/customization/items') return ok(cat);
    if (path === '/api/v1/me/customization') return ok({ coins: st.coins, house: [], inventory: { ...st.inventory }, equipped: { ...st.equipped } });
    if (path === '/api/v1/me/customization/purchases') { st.coins -= 250; st.inventory.bob = 1; return ok({ itemId: 'bob', price: 250 }); }
    if (path === '/api/v1/me/customization/equipment') { st.equipped[body.slot] = body.itemId; return ok({ equipped: st.equipped }); }
    return { ok: false, status: 404, json: {} };
  };
  const sleep = async (ms) => { for (let left = ms; left > 0; left -= 100) { t += Math.min(100, left); wander.step(Math.min(100, left) / 1000); } await Promise.resolve(); };
  const looks = [];
  const shopping = new Shopping({ card, api, wander, shops: { salon: SHOPS.salon }, rng: () => 0.5, sleep, now: () => t });
  shopping.onLook = (item) => looks.push({ item: item.id, place: wander.place });
  const trips = [];
  const r = await shopping.session({ travel: async (target, why) => { trips.push(why); wander.x = target.x; wander.z = target.z; return true; }, spots: grid.spots });
  assert.equal(r.count, 1, r.summary);
  assert.deepEqual(trips, ['shop:salon'], '가게 문 앞까지 걸어감 (명소 목록에 없으면 문 좌표 근처 걷기 칸)');
  const buy = calls.find((c) => c.path === '/api/v1/me/customization/purchases');
  const wear = calls.find((c) => c.path === '/api/v1/me/customization/equipment');
  assert.equal(buy.place, 'shop:salon', '가게 안에서 삼');
  assert.deepEqual(wear.body, { slot: 'hairItem', itemId: 'bob' });
  assert.equal(wear.place, 'shop:salon', '가게 안에서 바꿈');
  assert.deepEqual(looks, [{ item: 'bob', place: 'shop:salon' }], '섬에 새 외모 알림');
  assert.equal(st.equipped.hairItem, 'bob', '원장에 남음 (재접속해도 그대로)');
  assert.equal(wander.place, 'world', '나옴');
  assert.equal(shopping.candidate(), null, '바로 또 가지 않음 (방문 간격 · 외모 바꾼 간격)');
});

test('Wanderer.walkInside: 실내에서만, 높이 0 으로 곧장 걷는다', () => {
  const w = new Wanderer(grid, card, { rng: () => 0.5 });
  assert.equal(w.walkInside([1, 1]), false, '섬 위에서는 안 씀');
  w.place = 'shop:furniture'; w.teleportRaw(0, 2.6);
  assert.equal(w.walkInside([2, -1]), true);
  let pose;
  for (let i = 0; i < 40; i++) pose = w.step(0.1);
  assert.equal(pose.y, 0);
  assert.equal(w.path, null);
  assert.deepEqual([w.x, w.z], [2, -1]);
});

test('큰 결정: 직접 쇼핑하는 에이전트는 가구를 몰래 사지 않음 (메인스토리 꾸미기는 예외)', () => {
  const goals = new Goals({ card: { nickname: '하람' }, api: async () => ({}) });
  const state = { coin: 50_000, loans: [], vehicles: [], properties: [], customization: { house: [], inventory: {}, equipped: {} }, catalog };
  assert.ok(goals.actions(state).some((a) => a.id === 'decorate_home'), '예전 방식');
  goals.shopsInPerson = true;
  assert.ok(!goals.actions(state).some((a) => a.id === 'decorate_home'));
  assert.ok(goals.storyActions(state).some((a) => a.id === 'decorate_home'), '스토리 단계는 그대로');
});

test('생활 루프: 쇼핑 후보가 들어가고, 고르면 가게 안 쇼핑을 실행 · 끝나면 free', async () => {
  const { Life } = await import('../life.mjs');
  const wander = new Wanderer(grid, card, { rng: () => 0.5 });
  const life = new Life({ wander, card, api: async () => ({ ok: true, json: {} }), sleep: async () => {}, rng: () => 0.5 });
  let ran = null;
  life.shopping = { candidate: () => ({ id: 'shopping', about: '가구점', shop: 'furniture' }), refresh: async () => null,
    session: async (opts) => { ran = opts; assert.equal(life.state, 'shopping'); return { summary: '삼', count: 1 }; } };
  assert.ok(life.candidates().some((c) => c.id === 'shopping'));
  const r = await life.perform({ kind: 'shopping' });
  assert.equal(r.count, 1);
  assert.equal(typeof ran.travel, 'function');
  assert.equal(life.state, 'free');
  life.shopping = { candidate: () => null };
  assert.ok(!life.candidates().some((c) => c.id === 'shopping'), '살 게 없으면 후보 없음');
});

// Value: protects=다른 실행기 · 사람이 쓰는 계산대 · 진열대 앞에 겹쳐 서지 않고, 계산대가 계속 차 있으면 구매하지 않음; fails_when=자리 예약 없이 같은 계산대 좌표에서 결제; why_new=11-07 터미널 3 자리 lease; seam=Shopping useSpots · SpotLease; no_claim=실제 서버 lease 만료
test('자리 예약: 계산대가 계속 차 있으면 기다리다 구경만 하고, 비어 있으면 예약하고 사고 반납한다', async () => {
  for (const counterFree of [false, true]) {
    const a = setup();
    const held = new Set();
    const base = a.s.api;
    const api = async (method, path, body, opts) => {
      if (path === '/api/v1/agent/spots/reserve') {
        if (body.activity === 'shop_counter' && !counterFree) return { ok: true, json: { reserved: false } };
        const id = `${body.activity}_${held.size + 1}`; held.add(id);
        return { ok: true, json: { reserved: true, spotId: id, x: 0, z: -1.15, place: body.place } };
      }
      if (method === 'DELETE' && path.startsWith('/api/v1/agent/spots/')) { held.delete(decodeURIComponent(path.split('/').pop())); return { ok: true, json: {} }; }
      return base(method, path, body, opts);
    };
    api.wander = a.wander;
    a.shopping.api = api;
    a.shopping.useSpots = true;
    const r = await a.shopping.session({ travel: a.travel, spots: grid.spots });
    const bought = a.s.calls.some((c) => c.path === '/api/v1/me/customization/purchases');
    assert.equal(bought, counterFree, counterFree ? '계산대 예약 뒤 구매' : '계산대가 차 있으면 안 삼');
    if (!counterFree) assert.match(r.summary, /구경만/);
    assert.equal(held.size, 0, '모든 자리 반납');
    assert.equal(a.wander.place, 'world');
  }
});
