// node --test agents/test/home.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Home, HOME_PRICE, HOME_RESERVE, MAX_SPOT_TRIES, homeDoor } from '../home.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Goals } from '../goals.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const SPOTS = JSON.parse(readFileSync(join(ROOT, 'data', 'homespots.json'), 'utf8')).spots;
const card = { nickname: '집시험', spot: { x: 0.5, z: -20.5 }, wish: '포근한 집', likes: ['home'] };
const catalog = [{ id: 'sofa', kind: 'furniture', name: '소파', price: 500 }, { id: 'tee', kind: 'top', slot: 'top', price: 100 }];

/**
 * 서버 흉내 (원장): 지갑 · 내 집(산 것 · 놓은 자리) · 섬 위 집 목록 · 집 안 기록 · 가구 인벤토리 · 배치.
 * DB 처럼 실행기(Home)가 새로 만들어져도 남는다 (재시작 시험).
 */
function ledger({ coins = 30_000, others = [], blocked = new Set() } = {}) {
  return { coins, mine: null, others: [...others], blocked, presence: null, inventory: {}, layout: { layoutVersion: 1, items: [] }, purchases: 0 };
}

function serverApi(db, wander, { failEnter = false, ownerName = card.nickname, purchaseFails = null, spotCheck = 'on' } = {}) {
  const calls = [];
  const api = async (method, path, body) => {
    calls.push({ method, path, body, place: wander.place, x: wander.x, z: wander.z });
    const ok = (json) => ({ ok: true, status: 200, json });
    if (path === '/api/v1/me/properties') return ok({ maxProperties: 3, heldProperties: db.mine ? 1 : 0, items: db.mine ? [{ ...db.mine, homeSite: true }] : [] });
    if (path === '/api/v1/home-sites') {
      const mine = db.mine?.placement ? [{ propertyId: db.mine.propertyId, spaceId: db.mine.spaceId, ownerName, ...db.mine.placement }] : [];
      return ok({ items: [...db.others, ...mine] });
    }
    if (path.startsWith('/api/v1/home-sites/spot-check?')) {
      if (spotCheck === 'down') return { ok: false, status: 503, json: { code: 'SERVER_ERROR' } };
      const q = new URLSearchParams(path.split('?')[1]), x = +q.get('x'), z = +q.get('z');
      const reason = db.blocked.has(`${x},${z}`) ? 'NOT_BUILDABLE' : db.others.some((o) => Math.hypot(o.x - x, o.z - z) < 7) ? 'TAKEN' : null;
      return ok({ ok: reason === null, reason });
    }
    if (path === '/api/v1/home-sites/purchase') {
      if (purchaseFails) return purchaseFails();
      if (db.coins < HOME_PRICE) return { ok: false, status: 422, json: { code: 'INSUFFICIENT_COIN' } };
      if (db.mine) return { ok: false, status: 409, json: { code: 'HOME_LIMIT_REACHED' } };
      db.coins -= HOME_PRICE; db.purchases++;
      db.mine = { propertyId: 'p1', spaceId: '11111111-1111-1111-1111-111111111111', placement: null, homeLevel: 1 };
      return { ok: true, status: 201, json: { propertyId: 'p1', spaceId: db.mine.spaceId, price: HOME_PRICE, coinBalance: db.coins } };
    }
    let m = path.match(/^\/api\/v1\/me\/properties\/(.+)\/home-placement$/);
    if (m) {
      if (m[1] !== db.mine?.propertyId) return { ok: false, status: 404, json: { code: 'PROPERTY_NOT_OWNED' } };
      if (wander.place !== 'world') return { ok: false, status: 409, json: { code: 'NOT_ON_ISLAND' } };
      if (db.blocked.has(`${body.x},${body.z}`)) return { ok: false, status: 422, json: { code: 'HOME_SPOT_BLOCKED', reason: 'NOT_BUILDABLE' } };
      if (db.others.some((o) => Math.hypot(o.x - body.x, o.z - body.z) < 7)) return { ok: false, status: 409, json: { code: 'HOME_SPOT_TAKEN' } };
      db.mine.placement = { x: body.x, z: body.z, rot: body.rot, style: body.style, roof: body.roof, wall: body.wall, revision: 1 };
      return ok({ propertyId: db.mine.propertyId, placement: db.mine.placement, fee: 0, coinBalance: db.coins });
    }
    if (path === '/api/v1/me/space-presence') return db.presence ? ok({ spaceId: db.presence }) : { ok: true, status: 204, json: null };
    m = path.match(/^\/api\/v1\/spaces\/(.+)\/(enter|exit|placements)$/);
    if (m) {
      if (m[2] === 'enter') {
        if (failEnter) return { ok: false, status: 503, json: { code: 'SERVER_ERROR' } };
        db.presence = m[1];
        return ok({ spaceId: m[1], canEdit: m[1] === db.mine?.spaceId, homeLevel: 1, returnPosition: body.returnPosition });
      }
      if (m[2] === 'exit') { db.presence = null; return ok({ returnPosition: {} }); }
      if (method === 'GET') return ok({ ...db.layout, furnitureAllowance: { ...db.inventory } });
      if (body.layoutVersion !== db.layout.layoutVersion) return { ok: false, status: 409, json: { code: 'STALE_VERSION' } };
      db.layout = { layoutVersion: db.layout.layoutVersion + 1, items: body.items };
      return ok(db.layout);
    }
    m = path.match(/^\/api\/v1\/furniture\/(.+)\/purchase$/);
    if (m) {
      const item = catalog.find((i) => i.id === m[1]);
      if (db.coins < item.price) return { ok: false, status: 422, json: { code: 'INSUFFICIENT_COIN' } };
      db.coins -= item.price; db.inventory[item.id] = (db.inventory[item.id] ?? 0) + 1;
      return ok({ itemId: item.id, coinBalance: db.coins });
    }
    if (path === '/api/v1/customization/items') return ok(catalog);
    return { ok: false, status: 404, json: {} };
  };
  return { api, calls };
}

function setup(db, opts = {}, { travelOk = true, who = card } = {}) {
  let t = Date.parse('2026-11-07T20:00:00+09:00');
  const wander = new Wanderer(grid, who, { rng: () => 0.5 });
  wander.autopilot = false;
  const { api, calls } = serverApi(db, wander, opts);
  const places = [];
  const sleep = async (ms) => {
    for (let left = ms; left > 0; left -= 200) { t += Math.min(200, left); wander.step(Math.min(200, left) / 1000); places.push({ place: wander.place, x: wander.x, z: wander.z }); }
    await Promise.resolve();
  };
  const home = new Home({ card: who, api, wander, spots: SPOTS, rng: () => 0.5, sleep, now: () => t, coins: () => db.coins });
  const trips = [];
  const travel = async (target, why) => { trips.push(why); if (!travelOk) return false; wander.x = target.x; wander.z = target.z; return true; };
  return { home, wander, calls, places, travel, trips, now: () => t, advance: (ms) => { t += ms; } };
}

test('집 자리 데이터: 서버 칸 지도로 구운 자리가 넉넉하고, 문 앞이 걷기 칸 가까이', () => {
  assert.ok(SPOTS.length >= 60, `자리 ${SPOTS.length}곳`);
  for (const s of SPOTS) {
    const d = homeDoor(s.x, s.z, s.rot);
    assert.ok(Math.abs(d.retX - s.ret.x) < 0.01 && Math.abs(d.retZ - s.ret.z) < 0.01, '문 계산이 굽기와 같음');
    assert.ok(Math.hypot(s.walk.x - s.ret.x, s.walk.z - s.ret.z) <= 5.01);
    assert.ok(grid.canWalk(s.walk.x, s.walk.z));
  }
});

test('후보: 집 없고 돈 · 목표가 맞으면 집 사기, 돈이 모자라면 안 감', async () => {
  const rich = setup(ledger({ coins: HOME_PRICE + HOME_RESERVE }));
  await rich.home.refresh(true);
  assert.equal(rich.home.candidate()?.id, 'home_buy');
  const poor = setup(ledger({ coins: HOME_PRICE }));
  await poor.home.refresh(true);
  assert.equal(poor.home.candidate(), null, '생활비까지 남아야 산다');
  const noWish = setup(ledger(), {}, { who: { ...card, wish: '세계 여행', likes: [] } });
  await noWish.home.refresh(true);
  assert.equal(noWish.home.candidate(), null, '집 목표가 없으면 사지 않음');
  const owner = setup(ledger(), {}, { who: { ...card, wish: '세계 여행', likes: [], goalTypes: ['HOME_OWNER'] } });
  await owner.home.refresh(true);
  assert.equal(owner.home.candidate()?.id, 'home_buy', '목표 종류가 내 집 마련이면 산다');
});

test('집 구매: 자리까지 걸어가서 사고 세운다 → 섬 집 목록에 내 이름으로 보이고, 이어서 내 집에서 생활', async () => {
  const db = ledger();
  const a = setup(db);
  const r = await a.home.buy({ travel: a.travel });
  assert.notEqual(r.ok, false, r.summary);
  assert.equal(db.purchases, 1);
  assert.equal(db.coins, 30_000 - HOME_PRICE, '실제 코인 차감');
  assert.ok(db.mine.placement, '섬에 놓임');
  const place = a.calls.find((c) => c.path.endsWith('/home-placement'));
  assert.ok(Math.hypot(place.x - SPOTS.find((s) => s.x === db.mine.placement.x && s.z === db.mine.placement.z).ret.x, place.z - SPOTS.find((s) => s.x === db.mine.placement.x && s.z === db.mine.placement.z).ret.z) < 1.5,
    '집 자리 앞까지 실제로 가서 세움');
  await a.home.refresh(true);
  assert.equal(a.home.homes.find((h) => h.propertyId === 'p1')?.ownerName, card.nickname, '지도 목록의 주인 = 나');
  assert.equal(a.home.candidate()?.id, 'home_life');
  const life = await a.home.live({ travel: a.travel });
  assert.notEqual(life.ok, false, life.summary);
  const inside = a.places.filter((p) => p.place === `space:${db.mine.spaceId}`);
  assert.ok(inside.length > 50, '집 안에서 지냄');
  assert.ok(inside.every((p) => Math.abs(p.x) <= 4.6 && Math.abs(p.z) <= 3.6), '집 안은 방 좌표');
  assert.equal(db.layout.items.length, 1, '가구를 사서 놓음');
  assert.equal(db.inventory.sofa, 1);
  assert.equal(db.presence, null, '나올 때 서버에도 나감');
  assert.equal(a.wander.place, 'world');
  assert.equal(a.home.candidate(), null, '방금 다녀왔으면 한동안 안 감');
});

test('자리 실패: 막힌 자리 · 남이 먼저 지은 자리는 건너뛰고 다음 자리, 최대 시도 수를 넘기지 않음', async () => {
  const a0 = setup(ledger());
  await a0.home.refresh(true);
  const order = a0.home.freeSpots();
  const blocked = new Set(order.slice(0, 2).map((s) => `${s.x},${s.z}`));
  // 미리 묻기가 안 되는(옛 서버) 경우: 놓을 때 서버가 막고 다음 자리로
  const db = ledger({ blocked });
  const a = setup(db, { spotCheck: 'down' });
  const r = await a.home.buy({ travel: a.travel });
  assert.notEqual(r.ok, false, r.summary);
  assert.equal(a.calls.filter((c) => c.path.endsWith('/home-placement')).length, 3, '두 곳 실패 뒤 세 번째 자리');
  assert.equal(db.purchases, 1, '집은 한 번만 삼');
  // 미리 묻기가 되면: 막힌 두 곳은 걷지도 놓지도 않고 세 번째에 바로
  const db2 = ledger({ blocked });
  const a2 = setup(db2);
  assert.notEqual((await a2.home.buy({ travel: a2.travel })).ok, false);
  assert.equal(a2.calls.filter((c) => c.path.endsWith('/home-placement')).length, 1);
  assert.equal(a2.trips.length, 1, '통과한 자리로만 걸어감');
  const all = setup(ledger({ blocked: new Set(SPOTS.map((s) => `${s.x},${s.z}`)) }), { spotCheck: 'down' });
  const bad = await all.home.buy({ travel: all.travel });
  assert.equal(bad.failure, 'NO_HOME_SPOT');
  assert.equal(all.calls.filter((c) => c.path.endsWith('/home-placement')).length, MAX_SPOT_TRIES);
  assert.equal(all.home.candidate(), null, '실패 뒤 쉼');
});

test('재시작 복원: 사기만 하고 못 세운 집은 새 실행기가 원장을 읽고 놓기부터 이어서 (다시 사지 않음)', async () => {
  const db = ledger({ blocked: new Set(SPOTS.map((s) => `${s.x},${s.z}`)) });
  const a = setup(db, { spotCheck: 'down' }); // 묻기는 통과했는데 놓기 직전에 막힌 경우와 같음
  await a.home.buy({ travel: a.travel });
  assert.equal(db.purchases, 1);
  assert.equal(db.mine.placement, null);
  db.blocked = new Set();
  const b = setup(db); // 실행기 재시작 (메모리 없음, 원장만 남음)
  await b.home.refresh(true);
  assert.equal(b.home.candidate()?.id, 'home_buy');
  const r = await b.home.buy({ travel: b.travel });
  assert.notEqual(r.ok, false, r.summary);
  assert.equal(db.purchases, 1, '두 번 사지 않음');
  assert.ok(db.mine.placement);
  const c = setup(db); // 또 재시작: 소유권 · 위치가 그대로
  await c.home.refresh(true);
  assert.deepEqual(c.home.mine.placement, db.mine.placement);
  assert.equal(c.home.candidate()?.id, 'home_life');
});

test('재시작 복원: 집 안에서 꺼졌으면 다음 시작 때 먼저 나간다', async () => {
  const db = ledger();
  db.presence = '11111111-1111-1111-1111-111111111111';
  const a = setup(db);
  assert.equal(await a.home.recover(), db.presence ?? '11111111-1111-1111-1111-111111111111');
  assert.equal(db.presence, null);
  assert.equal(await a.home.recover(), null, '안에 없으면 아무것도 안 함');
});

test('소유권 불일치: 지도 목록의 주인이 내가 아니면 그 집에 들어가지 않음', async () => {
  const db = ledger();
  const a = setup(db);
  await a.home.buy({ travel: a.travel });
  const b = setup(db, { ownerName: '다른사람' });
  const r = await b.home.live({ travel: b.travel });
  assert.equal(r.failure, 'OWNERSHIP_MISMATCH');
  assert.ok(!b.calls.some((c) => c.path.endsWith('/enter')), '입장 요청을 보내지 않음');
});

test('남의 집 공간: 서버가 canEdit=false (내 집 아님) 이면 바로 나오고 실패', async () => {
  const db = ledger();
  const a = setup(db);
  await a.home.buy({ travel: a.travel });
  db.mine.spaceId = '22222222-2222-2222-2222-222222222222'; // 원장끼리 어긋남 흉내: 서버는 이 공간이 내 것이 아니라고 함
  const b = setup(db);
  b.home.ownHome = () => db.mine;
  const orig = b.home.api;
  b.home.api = async (method, path, body) => {
    const r = await orig(method, path, body);
    return path.endsWith('/enter') ? { ...r, json: { ...r.json, canEdit: false } } : r;
  };
  const r = await b.home.live({ travel: b.travel });
  assert.equal(r.failure, 'OWNERSHIP_MISMATCH');
  assert.equal(db.presence, null, '들어갔던 기록도 지움');
  assert.equal(b.wander.place, 'world');
});

test('실패 경로: 돈 부족 구매 · 이동 실패 · 입장 실패 모두 쉼을 두고 멈추지 않음', async () => {
  const poor = setup(ledger(), { purchaseFails: () => ({ ok: false, status: 422, json: { code: 'INSUFFICIENT_COIN' } }) });
  const r1 = await poor.home.buy({ travel: poor.travel });
  assert.equal(r1.failure, 'INSUFFICIENT_COIN');
  assert.equal(poor.home.candidate(), null);
  const stuck = setup(ledger(), {}, { travelOk: false });
  const r2 = await stuck.home.buy({ travel: stuck.travel });
  assert.equal(r2.failure, 'TRAVEL_FAILED');
  assert.ok(!stuck.calls.some((c) => c.path === '/api/v1/home-sites/purchase'), '못 갔으면 사지 않음');
  const db = ledger();
  const a = setup(db);
  await a.home.buy({ travel: a.travel });
  const closed = setup(db, { failEnter: true });
  const r3 = await closed.home.live({ travel: closed.travel });
  assert.equal(r3.failure, 'SERVER_ERROR');
  assert.equal(closed.wander.place, 'world');
  const wait1 = closed.home.blockedUntil - closed.now();
  closed.advance(wait1 + 1);
  await closed.home.live({ travel: closed.travel });
  assert.ok(closed.home.blockedUntil - closed.now() > wait1, '연달아 실패하면 쉼이 길어짐');
});

test('큰 결정: 직접 집을 세우는 에이전트는 큰 결정 루프에서 집(필지)을 따로 사지 않음 (메인스토리 첫 집은 예외)', () => {
  const goals = new Goals({ card: { nickname: '하람', wish: '포근한 집', saving: 50 }, api: async () => ({}) });
  const homes = [{ parcelId: 'h1', name: '작은 집', price: 3000, status: 'AVAILABLE', requirements: { blockers: [] } }];
  const state = { coin: 50_000, loans: [], vehicles: [], properties: homes, customization: { house: [], inventory: {}, equipped: {} }, catalog: [] };
  assert.ok(goals.actions(state).some((a) => a.id === 'buy_home'), '예전 방식');
  goals.homesInPerson = true;
  assert.ok(!goals.actions(state).some((a) => a.id === 'buy_home' || a.id === 'mortgage_home'));
  assert.ok(goals.storyActions(state).some((a) => a.id === 'buy_home'), '스토리 첫 집 단계는 그대로');
});

test('생활 루프: 집 후보가 들어가고 home_buy · home_life 를 실행', async () => {
  const { Life } = await import('../life.mjs');
  const wander = new Wanderer(grid, card, { rng: () => 0.5 });
  const life = new Life({ wander, card, api: async () => ({ ok: true, json: {} }), sleep: async () => {}, rng: () => 0.5 });
  const ran = [];
  life.home = { candidate: () => ({ id: 'home_life', about: '집' }), refresh: async () => null,
    buy: async () => { ran.push('buy'); return { count: 1 }; }, live: async () => { ran.push('live'); assert.equal(life.state, 'home'); return { count: 1 }; } };
  assert.ok(life.candidates().some((c) => c.id === 'home_life'));
  await life.perform({ kind: 'home_buy' });
  await life.perform({ kind: 'home_life' });
  assert.deepEqual(ran, ['buy', 'live']);
  assert.equal(life.state, 'free');
});

test('Wanderer: 걷기 칸 밖 몇 걸음(walkNear)만 곧장, 칸 밖에서 출발해도 길 찾기가 된다', () => {
  const w = new Wanderer(grid, card, { rng: () => 0.5 });
  const s = SPOTS[0];
  w.x = s.walk.x; w.z = s.walk.z;
  assert.equal(w.walkNear([s.walk.x + 40, s.walk.z]), false, '멀면 안 됨');
  assert.equal(w.walkNear([s.ret.x, s.ret.z]), true);
  for (let i = 0; i < 60 && w.path; i++) w.step(0.1);
  assert.ok(Math.hypot(w.x - s.ret.x, w.z - s.ret.z) < 0.01, '문 앞 도착');
  const target = grid.spots[0];
  assert.equal(w.walkTo(target, { why: 'next', drive: false }), true, '문 앞(칸 밖)에서도 다음 목적지로 출발');
  w.place = 'shop:furniture';
  assert.equal(w.walkNear([0, 0]), false, '실내에서는 walkInside 로');
});

// ---------- 2026-11-13 사람과 같은 자리 규칙 (선로 · 장애물 · 간격): 걷기 · 사기 전에 서버에 묻고, 자리가 없으면 사지 않음 ----------
test('서버가 막은 자리(선로 · 장애물)는 걸어가지도 사지도 않고 다음 자리로, 시도 횟수 제한 뒤 backoff', async () => {
  const db = ledger({ blocked: new Set(SPOTS.map((s) => `${s.x},${s.z}`)) });
  const s = setup(db);
  const r = await s.home.buy({ travel: s.travel });
  assert.equal(r.ok, false);
  assert.equal(r.failure, 'NO_HOME_SPOT');
  assert.equal(db.purchases, 0, '자리가 없으면 사지 않음 (돈 그대로)');
  assert.equal(db.coins, 30_000);
  assert.equal(s.trips.length, 0, '막힌 자리로 걸어가지 않음');
  assert.equal(s.calls.filter((c) => c.path.startsWith('/api/v1/home-sites/spot-check?')).length, MAX_SPOT_TRIES, '시도 횟수 제한');
  assert.ok(s.home.blockedUntil > s.now(), '다음 시도는 쉬었다가');
});

test('빈 자리가 하나도 없으면(다른 집이 다 차지) 묻지도 사지도 않고 보류', async () => {
  const db = ledger({ others: SPOTS.map((sp, i) => ({ propertyId: `o${i}`, ownerName: '남', x: sp.x, z: sp.z, rot: sp.rot })) });
  const s = setup(db);
  const r = await s.home.buy({ travel: s.travel });
  assert.equal(r.failure, 'NO_HOME_SPOT');
  assert.equal(db.purchases, 0);
  assert.equal(s.calls.filter((c) => c.path.startsWith('/api/v1/home-sites/spot-check?')).length, 0);
});

test('미리 묻기가 실패해도(옛 서버) 놓을 때 서버 판정으로 막히고, 통과한 자리에만 집이 선다', async () => {
  const bad = SPOTS.slice(0, 1).map((sp) => `${sp.x},${sp.z}`);
  const db = ledger({ blocked: new Set(bad) });
  const s = setup(db, { spotCheck: 'down' });
  await s.home.refresh(true);
  const r = await s.home.buy({ travel: s.travel });
  assert.equal(r.count, 1);
  assert.ok(!bad.includes(`${db.mine.placement.x},${db.mine.placement.z}`));
  assert.equal(db.purchases, 1, '한 번만 삼');
});
