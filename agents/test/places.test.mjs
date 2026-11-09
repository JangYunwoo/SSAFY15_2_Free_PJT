// node --test agents/test/places.test.mjs — 장소 레지스트리 · 인구밀도 · 자리 예약 · 카지노 입장 · 제작 차 거래 (터미널 3)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlaceDirectory, SpotLease, weightedPick, releaseAllSpots } from '../places.mjs';
import { Casino, casinoFailure } from '../casino.mjs';
import { CarMarket, purchaseKey, rankListings } from '../carmarket.mjs';

const place = (placeId, o = {}) => ({ placeId, capacity: 16, humanReserve: 4, humans: 0, agents: 0, desiredAgents: 4, need: 4, status: 'UNDER', ...o });

test('장소 목록: 사람 몫까지 찬 곳은 안 들어가고, 모자란 곳은 더 · 넘친 곳은 덜 고른다', () => {
  const d = new PlaceDirectory();
  d.load([
    place('shop:casino'),
    place('mini:karaoke', { capacity: 4, humanReserve: 1, humans: 3, agents: 0, desiredAgents: 0, need: 0, status: 'OK' }),
    place('mini:claw', { capacity: 4, humanReserve: 1, humans: 0, agents: 3, desiredAgents: 1, need: -2, status: 'OVER' }),
    place('mini:kpop', { capacity: 4, humans: 4, status: 'FULL' }),
  ]);
  assert.equal(d.admits('shop:casino'), true);
  assert.equal(d.admits('mini:karaoke'), true, '사람 3 · 수용 4: 한 자리 남음');
  assert.equal(d.admits('mini:claw'), false, '에이전트 3 = 수용 4 − 사람 몫 1');
  assert.equal(d.admits('mini:kpop'), false);
  assert.equal(d.admits('mini:unknown'), true, '모르는 장소는 막지 않음');
  assert.ok(d.weight('shop:casino') > d.weight('mini:karaoke'));
  assert.equal(d.weight('mini:kpop'), 0);
  assert.equal(d.weight('mini:unknown'), 1);
});

test('장소 목록: 들어가고 나오면 숫자를 바로 고쳐 같은 실행기 에이전트가 한곳에 몰리지 않는다', () => {
  const d = new PlaceDirectory();
  d.load([place('shop:furniture', { capacity: 4, humanReserve: 1, desiredAgents: 1, need: 1 })]);
  d.bump('shop:furniture', 1);
  assert.equal(d.get('shop:furniture').status, 'OK');
  d.bump('shop:furniture', 1);
  assert.equal(d.get('shop:furniture').status, 'OVER');
  d.bump('shop:furniture', 1);
  assert.equal(d.admits('shop:furniture'), false, '수용 4 − 사람 몫 1 = 3');
  d.bump('shop:furniture', -3);
  assert.equal(d.get('shop:furniture').agents, 0);
});

test('장소 목록: 서버 장애면 지난 목록을 쓰고 30초 동안 다시 묻지 않는다', async () => {
  let t = 0, calls = 0, fail = false;
  const d = new PlaceDirectory({ now: () => t });
  const api = async () => { calls++; return fail ? null : { ok: true, json: { places: [place('shop:casino')] } }; };
  await d.refresh(api);
  assert.equal(calls, 1);
  await d.refresh(api);
  assert.equal(calls, 1, '캐시 안');
  t += 31_000; fail = true;
  await d.refresh(api);
  assert.equal(calls, 2);
  assert.ok(d.get('shop:casino'), '지난 목록 유지');
  t += 1000;
  await d.refresh(api);
  assert.equal(calls, 2, '실패 뒤 30초 쉼');
});

test('가중치 고르기: 0 은 안 뽑히고 모두 0 이면 null', () => {
  assert.equal(weightedPick(['a', 'b'], (x) => (x === 'a' ? 0 : 1), () => 0.01), 'b');
  assert.equal(weightedPick(['a'], () => 0), null);
});

/** 자리 서버 흉내: 자리 PK 로 한 명만 · 사람이 들어오면 yield */
function spotServer(spots) {
  const held = new Map(); // spotId → owner
  const humanOn = new Set();
  const calls = [];
  const api = (owner) => async (method, path, body) => {
    calls.push(`${method} ${path.split('?')[0]}`);
    if (method === 'POST' && path === '/api/v1/agent/spots/reserve') {
      const free = spots.filter((s) => s.activity === body.activity && !held.has(s.id) && !humanOn.has(s.id));
      if (!free.length) return { ok: true, json: { reserved: false } };
      held.set(free[0].id, owner);
      return { ok: true, json: { reserved: true, spotId: free[0].id, x: free[0].x, z: free[0].z, place: free[0].place } };
    }
    if (method === 'POST' && path.includes('/renew')) {
      const id = decodeURIComponent(path.split('/')[5]);
      if (humanOn.has(id)) { held.delete(id); return { ok: true, json: { renewed: false, yield: true } }; }
      return { ok: true, json: { renewed: held.get(id) === owner } };
    }
    if (method === 'DELETE' && path === '/api/v1/agent/spots') {
      let n = 0; for (const [k, v] of held) if (v === owner) { held.delete(k); n++; }
      return { ok: true, json: { released: n } };
    }
    if (method === 'DELETE') { held.delete(decodeURIComponent(path.split('/').pop())); return { ok: true, json: { released: true } }; }
    return null;
  };
  return { api, held, humanOn, calls };
}

const CASINO_SPOTS = [
  { id: 'casino_slot_1', activity: 'casino_slot', place: 'shop:casino', x: -15.6, z: -6.58 },
  { id: 'casino_slot_2', activity: 'casino_slot', place: 'shop:casino', x: -15.6, z: -8.5 },
  { id: 'casino_idle_1', activity: 'casino_idle', place: 'shop:casino', x: -3, z: 12 },
];

test('자리 예약: 같은 자리는 한 명만 · 사람이 오면 비켜 줌 · 재시작 때 모두 반납', async () => {
  const srv = spotServer(CASINO_SPOTS);
  const a = new SpotLease({ api: srv.api('a') }), b = new SpotLease({ api: srv.api('b') }), c = new SpotLease({ api: srv.api('c') });
  const [ra, rb, rc] = await Promise.all([a, b, c].map((l) => l.reserve({ activity: 'casino_slot', place: 'shop:casino' })));
  assert.ok(ra && rb);
  assert.equal(rc, null, '슬롯 2자리에 3명: 한 명은 못 받음');
  assert.notEqual(ra.spotId, rb.spotId);
  srv.humanOn.add(ra.spotId);
  assert.equal(await a.renew(), false, '사람이 들어오면 연장 대신 양보');
  assert.equal(a.held, null);
  assert.equal(await releaseAllSpots(srv.api('b')), 1);
  assert.equal(srv.held.size, 0);
});

test('카지노 실패 분류: 위치(STALE_WORLD_STATE) · 잠김(CONTENT_LOCKED) · 돈 · 네트워크를 구분한다', () => {
  assert.equal(casinoFailure({ status: 403, json: { code: 'NOT_AT_CASINO' } }), 'STALE_WORLD_STATE');
  assert.equal(casinoFailure({ status: 403, json: { code: 'CASINO_TOO_FAR' } }), 'STALE_WORLD_STATE');
  assert.equal(casinoFailure({ status: 503, json: { code: 'CASINO_DISABLED' } }), 'CONTENT_LOCKED');
  assert.equal(casinoFailure({ status: 422, json: { code: 'INSUFFICIENT_COIN' } }), 'INSUFFICIENT_COIN');
  assert.equal(casinoFailure(null), 'NETWORK');
  assert.equal(casinoFailure({ status: 400, json: { code: 'X' } }), 'INVALID_REQUEST');
});

/** 카지노 서버 흉내: 서버 장소는 syncPlace 가 보내야 바뀐다 (실행기 기억이 아니라 섬 서버 위치로 판정) */
function casinoWorld({ syncWorks = true, disabled = false, spinPayout = () => 0 } = {}) {
  let t = Date.parse('2026-11-07T20:00:00+09:00');
  const w = { place: 'world', x: 0, z: 0, path: null, teleportRaw(x, z) { this.x = x; this.z = z; }, walkInside: ([x, z]) => { w.x = x; w.z = z; return true; } };
  const st = { serverPlace: 'world', coins: 9000, chips: 0, spins: 0 };
  const spots = spotServer(CASINO_SPOTS);
  const spotApi = spots.api('me');
  const calls = [];
  const api = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    if (path.startsWith('/api/v1/agent/spots')) return spotApi(method, path, body);
    if (path.startsWith('/api/v1/casino/')) {
      if (disabled) return { ok: false, status: 503, json: { code: 'CASINO_DISABLED' } };
      if (st.serverPlace !== 'shop:casino') return { ok: false, status: 403, json: { code: 'NOT_AT_CASINO' } };
      if (path === '/api/v1/casino/chips') return { ok: true, json: { balance: st.chips } };
      if (path === '/api/v1/casino/chips/exchange') {
        if (body.direction === 'BUY') { st.coins -= body.quantity * 100; st.chips += body.quantity; } else { st.chips -= body.quantity; st.coins += body.quantity * 100; }
        return { ok: true, json: {} };
      }
      if (path === '/api/v1/casino/slots/spins') { st.spins++; const payout = spinPayout(); st.chips += payout - 10; return { ok: true, json: { payout } }; }
    }
    if (path === '/api/v1/me') return { ok: true, json: { player: { coinBalance: st.coins } } };
    return { ok: false, status: 404, json: {} };
  };
  const life = { wander: w, shown: () => {}, syncPlace: async () => { if (syncWorks) st.serverPlace = w.place; } };
  const casino = new Casino({ card: { casino: 'sometimes' }, api, now: () => t, sleep: async (ms) => { t += ms; }, rng: () => 0.5,
    coins: () => st.coins, useSpots: true });
  return { casino, life, st, calls, spots, w };
}

test('카지노: 입장 → 서버 장소 동기화 → 슬롯 자리 예약 → 베팅 · 손익 → 자리 반납 · 밖으로 (잃는 결과도 정상)', async () => {
  const k = casinoWorld();
  const r = await k.casino.play(k.life);
  assert.notEqual(r.ok, false, r.summary);
  assert.equal(k.st.spins, 2);
  assert.equal(r.coins, -2000, '두 판 다 잃음: 돈을 복구해 주지 않는다');
  assert.deepEqual(r.serverProof, { game: 'slots', spins: 2, chipsBought: 20, chipsSold: 0, net: -2000 }, '터미널 1 계약: 서버 증거');
  assert.equal(r.worldProof.place, 'shop:casino', '월드 증거');
  assert.ok(k.calls.indexOf('POST /api/v1/agent/spots/reserve') < k.calls.indexOf('POST /api/v1/casino/chips/exchange'), '자리 먼저');
  assert.equal(k.spots.held.size, 0, '자리 반납');
  assert.equal(k.w.place, 'world');
});

test('카지노: 서버가 카지노 안으로 못 보면 한 번만 다시 보내고, 그래도 안 되면 잠금이 아니라 STALE_WORLD_STATE 로 30분 쉼', async () => {
  const k = casinoWorld({ syncWorks: false });
  const r = await k.casino.play(k.life);
  assert.equal(r.failure, 'STALE_WORLD_STATE');
  assert.equal(k.calls.filter((c) => c === 'POST /api/v1/casino/chips/exchange').length, 2, '한 번만 재시도');
  assert.equal(k.casino.candidate(), null, '쉬는 동안 다시 안 고름');
  assert.equal(k.spots.held.size, 0);
});

test('카지노: 닫혀 있으면(CONTENT_LOCKED) 6시간 쉬어 같은 실패를 반복하지 않는다', async () => {
  const k = casinoWorld({ disabled: true });
  const r = await k.casino.play(k.life);
  assert.equal(r.failure, 'CONTENT_LOCKED');
  assert.ok(k.casino.blockedUntil - k.casino.now() >= 6 * 60 * 60_000 - 10_000);
});

test('카지노: 슬롯 자리가 모두 차면 겹쳐 서지 않고 로비에서 구경만 (NO_SEAT)', async () => {
  const k = casinoWorld();
  const other = new SpotLease({ api: k.spots.api('other') });
  await other.reserve({ activity: 'casino_slot' });
  await new SpotLease({ api: k.spots.api('other2') }).reserve({ activity: 'casino_slot' });
  const r = await k.casino.play(k.life);
  assert.equal(r.failure, 'NO_SEAT');
  assert.equal(k.st.spins, 0, '베팅 안 함');
  assert.ok(!k.calls.includes('POST /api/v1/casino/chips/exchange'));
});

test('카지노: 베팅 중 사람이 그 슬롯에 오면 남은 판을 접고 칩을 되판다', async () => {
  const k = casinoWorld();
  const origin = k.casino.sleep;
  let n = 0;
  k.casino.sleep = async (ms) => { if (++n === 2) for (const id of k.spots.held.keys()) k.spots.humanOn.add(id); return origin(ms); };
  const r = await k.casino.play(k.life);
  assert.ok(k.st.spins < 2, '양보 뒤 더 안 돌림');
  assert.equal(k.st.chips, 0, '남은 칩은 되팜');
  assert.notEqual(r.failure, 'STALE_WORLD_STATE');
});

const listing = (o = {}) => ({ id: o.id ?? 'l1', status: 'ACTIVE', price: 3000, sellerNickname: '유저', drawn: true, createdAt: '2026-11-07T00:00:00Z', vehicleAssetId: 'v1', ...o });

test('제작 차 매물 고르기: 에이전트 매물 · 새 매물 · 고가 · 예산 밖은 빼고 그린 차 · 싼 차 우선', () => {
  const now = Date.parse('2026-11-07T12:00:00Z');
  const items = [
    listing({ id: 'agent', sellerNickname: '에이전트1' }),
    listing({ id: 'fresh', createdAt: '2026-11-07T11:50:00Z' }),
    listing({ id: 'pricey', price: 25000 }),
    listing({ id: 'budget', price: 6000 }),
    listing({ id: 'plain', drawn: false, price: 2000 }),
    listing({ id: 'best', price: 1500 }),
  ];
  const ranked = rankListings(items, { coins: 10000, now, agentNames: new Set(['에이전트1']) }).map((l) => l.id);
  assert.deepEqual(ranked.slice(0, 2), ['best', 'plain']);
  assert.ok(!ranked.includes('agent') && !ranked.includes('fresh') && !ranked.includes('pricey') && !ranked.includes('budget'));
  assert.equal(purchaseKey('a01', 'l1'), purchaseKey('a01', 'l1'), '재전송은 같은 키');
  assert.notEqual(purchaseKey('a01', 'l1'), purchaseKey('a02', 'l1'));
  assert.match(purchaseKey('a01', 'l1'), /^[A-Za-z0-9_.:-]{1,100}$/);
});

test('제작 차 거래: 먼저 팔린 매물(409)은 다음 매물 → 사면 내 차로 고르고 기록 · 정책 거절이면 하루 쉼', async () => {
  let t = Date.parse('2026-11-07T12:00:00Z');
  const calls = [], events = [];
  let policy = false;
  const api = async (method, path, body, opts) => {
    calls.push({ method, path, key: opts?.key });
    if (path.startsWith('/api/v1/market/vehicle-listings?')) return { ok: true, json: { items: [listing({ id: 'l1', price: 1000 }), listing({ id: 'l2', price: 2000, vehicleAssetId: 'v2', drawn: false })] } };
    if (path.endsWith('/l1/purchase')) return { ok: false, status: 409, json: { code: 'LISTING_SOLD' } };
    if (path.endsWith('/l2/purchase')) return policy ? { ok: false, status: 403, json: { code: 'AGENT_VEHICLE_POLICY' } } : { ok: true, json: { vehicleAssetId: 'v2' } };
    if (path === '/api/v1/worlds') return { ok: true, json: [{ id: 'w1', code: 'seoul-island' }] };
    if (path === '/api/v1/me/worlds/w1/active-vehicle') return { ok: true, json: {} };
    return { ok: false, status: 404 };
  };
  const m = new CarMarket({ card: { loginId: 'car01', nickname: '차사랑', wish: '슈퍼카 갖기' }, api, now: () => t, rng: () => 0.5, coins: () => 10000,
    onEvent: (type, payload) => events.push({ type, payload }) });
  const r = await m.tick({ hasVehicle: false });
  assert.equal(r.ok, true, r.summary);
  assert.equal(r.vehicleAssetId, 'v2');
  assert.ok(calls.some((c) => c.method === 'PUT' && c.path === '/api/v1/me/worlds/w1/active-vehicle'), '내 차로 고름');
  assert.equal(events[0].type, 'car_market.bought');
  assert.equal(await m.tick({ hasVehicle: true }), null, '6시간 안에는 다시 안 봄');
  t += 7 * 60 * 60_000; policy = true;
  const blocked = await m.tick({ hasVehicle: false });
  assert.equal(blocked.failure, 'FORBIDDEN');
  t += 7 * 60 * 60_000;
  assert.equal(await m.tick({ hasVehicle: false }), null, '정책 거절 뒤 하루 쉼');
});

test('그린 차를 사면 섬 차 선택이 아니라 그린 탈것 소환 선택으로 내 차가 된다 (DRAWN_VEHICLE 은 active-vehicle 이 거절)', async () => {
  const calls = [];
  const api = async (method, path) => {
    calls.push({ method, path });
    if (path.startsWith('/api/v1/market/vehicle-listings?')) return { ok: true, json: { items: [listing({ id: 'd1', price: 1000, vehicleAssetId: 'dv1', drawn: true })] } };
    if (path.endsWith('/d1/purchase')) return { ok: true, json: { vehicleAssetId: 'dv1', tradeId: 't1' } };
    if (path === '/api/v1/me/drawn-vehicles/dv1/active') return { ok: true, json: { id: 'dv1' } };
    return { ok: false, status: 404 };
  };
  const m = new CarMarket({ card: { loginId: 'car02', nickname: '그림차', wish: '슈퍼카 갖기' }, api, now: () => Date.now(), rng: () => 0.5, coins: () => 10000 });
  const r = await m.tick({ hasVehicle: false });
  assert.equal(r.ok, true, r.summary);
  assert.equal(r.drawnVehicleId, 'dv1');
  assert.equal(r.vehicleAssetId, undefined, '섬 차(t:vehicle)로 보내지 않음');
  assert.equal(r.worldProof.activeVehicle, true);
  assert.ok(calls.some((c) => c.method === 'PUT' && c.path === '/api/v1/me/drawn-vehicles/dv1/active'), '그린 차 소환 선택');
  assert.ok(!calls.some((c) => c.path.includes('/active-vehicle')), '섬 차 선택은 안 부름');
});

test('그린 차 소환 선택이 실패하면 보관으로 남고 내 차로 치지 않는다', async () => {
  const api = async (method, path) => {
    if (path.startsWith('/api/v1/market/vehicle-listings?')) return { ok: true, json: { items: [listing({ id: 'd2', price: 1000, vehicleAssetId: 'dv2', drawn: true })] } };
    if (path.endsWith('/d2/purchase')) return { ok: true, json: { vehicleAssetId: 'dv2' } };
    return { ok: false, status: 404 };
  };
  const m = new CarMarket({ card: { loginId: 'car03', nickname: '그림둘', wish: '슈퍼카 갖기' }, api, now: () => Date.now(), rng: () => 0.5, coins: () => 10000 });
  const r = await m.tick({ hasVehicle: false });
  assert.equal(r.ok, true);
  assert.equal(r.worldProof.activeVehicle, false);
  assert.match(r.summary, /보관/);
});

test('제작 차 거래: 차 목표가 없는 성향은 거래소를 보지 않는다', async () => {
  const m = new CarMarket({ card: { nickname: '검소', wish: '조용히 낚시' }, api: async () => { throw new Error('호출 안 됨'); }, coins: () => 99999 });
  assert.equal(await m.tick({ hasVehicle: false }), null);
});

test('사람이 몰려 들어와 사람 몫을 침범하면 에이전트가 먼저 나간다 (shouldYield)', () => {
  const d = new PlaceDirectory();
  d.load([place('mini:karaoke', { capacity: 4, humanReserve: 1, humans: 3, agents: 2 }), place('mini:claw', { capacity: 4, humanReserve: 1, humans: 0, agents: 3 })]);
  assert.equal(d.shouldYield('mini:karaoke'), true, '사람 3 + 에이전트 2 > 수용 4');
  assert.equal(d.shouldYield('mini:claw'), false, '사람이 없으면 양보할 일 없음');
  assert.equal(d.shouldYield('mini:unknown'), false);
});

test('부하 시뮬레이션 10 → 30 → 50명 (24시간 모의): 수용 초과 · 사람 몫 침범 · 같은 자리 두 명 · 전원 대기 0', async () => {
  const { simulate } = await import('../tools/simulate-places.mjs');
  for (const agents of [10, 30, 50]) {
    const r = simulate({ agents, seed: 3 });
    assert.equal(r.capacityExceeded, 0, `${agents}명 수용 초과`);
    assert.equal(r.humanReserveViolations, 0, `${agents}명 사람 몫 침범`);
    assert.equal(r.doubleBookedSpots, 0, `${agents}명 같은 자리`);
    assert.equal(r.allIdleSteps, 0, `${agents}명 전원 대기`);
    assert.ok(r.indoorShare > 0.2, `${agents}명 실내 비율 ${r.indoorShare}`);
    assert.ok(r.maxShareOneType < 0.6, `${agents}명 한 종류 쏠림 ${r.maxShareOneType}`);
  }
});

test('콘텐츠 인구 계획 (작업지시 1번): 쉬는(PAUSED) 콘텐츠는 안 들어가고, 모자란 활성 콘텐츠의 활동을 더 고른다', () => {
  const d = new PlaceDirectory();
  d.load([
    { placeId: 'mini:karaoke', capacity: 6, humanReserve: 1, humans: 0, agents: 0, need: 3, active: true, status: 'UNDER', activities: ['minigame'] },
    { placeId: 'mini:claw', capacity: 6, humanReserve: 1, humans: 0, agents: 0, need: 3, active: true, status: 'UNDER', activities: ['minigame'] },
    { placeId: 'mini:kpop', capacity: 6, humanReserve: 1, humans: 0, agents: 0, need: 0, active: false, status: 'PAUSED', activities: ['minigame'] },
    { placeId: 'shop:casino', capacity: 16, humanReserve: 4, humans: 0, agents: 0, need: 0, active: false, status: 'PAUSED', activities: ['casino'] },
    { placeId: 'shop:furniture', capacity: 4, humanReserve: 1, humans: 0, agents: 0, need: 1, status: 'UNDER', activities: ['shopping'] },
  ]);
  assert.equal(d.admits('mini:kpop'), false, '쉬는 콘텐츠');
  assert.equal(d.admits('mini:karaoke'), true);
  assert.deepEqual(d.contentNeed('minigame'), { need: 6, active: 2, paused: 1 });
  assert.equal(d.activityWeight('minigame'), 2, '모자람 6명 → 2배');
  assert.equal(d.activityWeight('casino'), 0.2, '카지노는 지금 쉼');
  assert.equal(d.activityWeight('shopping'), 1, '가게는 계획 밖 (active 칸 없음)');
  assert.equal(new PlaceDirectory().activityWeight('minigame'), 1, '목록을 못 받으면 1배');
});

test('차 팔기 (작업지시 4번): 안 타는 판매 가능 차를 시세(같은 티어 중간값 ±10%)로 한 대만 내놓는다', async () => {
  const { askPrice } = await import('../carmarket.mjs');
  assert.equal(askPrice([{ price: 1000 }, { price: 3000 }, { price: 2000 }], {}, () => 0.5), 2000);
  assert.equal(askPrice([], {}, () => 0.5), 2000, '시세가 없으면 2000냥');
  assert.equal(askPrice([{ price: 10, tier: { code: 'A' } }], { tier: { code: 'A' } }, () => 0), 100, '최소 100냥');
  const calls = [];
  const api = async (method, path, body) => {
    calls.push({ method, path, body });
    if (path === '/api/v1/me/market/vehicles') return { ok: true, json: { items: [{ vehicleAssetId: 'riding', sellable: true }, { vehicleAssetId: 'spare', sellable: true }] } };
    if (path.startsWith('/api/v1/market/vehicle-listings?')) return { ok: true, json: { items: [{ price: 1500 }] } };
    if (method === 'POST' && path === '/api/v1/market/vehicle-listings') return { ok: true, json: { id: 'L1' } };
    return { ok: false, status: 404 };
  };
  const m = new CarMarket({ card: { loginId: 'seller1', nickname: '팔이', wish: '슈퍼카' }, api, rng: () => 0.5, coins: () => 10_000 });
  const r = await m.sellSpare({ activeIds: ['riding'] });
  assert.equal(r.ok, true);
  assert.equal(r.vehicleAssetId, 'spare', '지금 타는 차는 안 팖');
  assert.equal(calls.find((c) => c.method === 'POST').body.price, 1500);
  const busy = new CarMarket({ card: { nickname: '팔이2' }, api: async (method, path) => (path === '/api/v1/me/market/vehicles' ? { ok: true, json: { items: [{ vehicleAssetId: 'x', sellable: true, listing: { id: 'L' } }] } } : { ok: false }), rng: () => 0.5 });
  assert.equal(await busy.sellSpare(), null, '이미 하나 팔고 있으면 안 내놓음');
});

test('줄 서기 (작업지시 1번 대기열): 차 있으면 서버가 준 줄 자리로 가서 기다리고, 앞이 빠지면 앞으로, 차례가 오면 자리를 받는다', async () => {
  const answers = [
    { reserved: false, queued: true, position: 2, standAt: { x: 0, z: 2 } },
    { reserved: false, queued: true, position: 2, standAt: { x: 0, z: 2 } },
    { reserved: false, queued: true, position: 1, standAt: { x: 0, z: 1 } },
    { reserved: true, spotId: 'counter', x: 0, z: 0 },
  ];
  const bodies = [], walked = [], lines = [];
  const api = async (method, path, body) => { if (path === '/api/v1/agent/spots/reserve') { bodies.push(body); return { ok: true, json: answers.shift() }; } return { ok: true, json: {} }; };
  const lease = new SpotLease({ api, uuid: () => 'u' });
  const got = await lease.waitInLine({ activity: 'shop_counter', place: 'shop:furniture', sleep: async () => {}, walk: async (p) => walked.push(p), onLine: (n) => lines.push(n), rng: () => 0 });
  assert.equal(got.spotId, 'counter');
  assert.ok(bodies.every((b) => b.queue === true && b.place === 'shop:furniture'), '줄 서기 요청');
  assert.deepEqual(lines, [2, 1], '줄 위치가 바뀔 때만 알림');
  assert.deepEqual(walked, [{ x: 0, z: 2 }, { x: 0, z: 1 }], '앞사람이 빠지면 한 칸 앞으로');
});

test('줄 서기: 시간 안에 차례가 안 오면 줄에서 빠지고 null · 줄이 아닌 거절은 기다리지 않음', async () => {
  let t = 0;
  const calls = [];
  const api = async (method, path) => {
    calls.push(`${method} ${path}`);
    return path === '/api/v1/agent/spots/reserve' ? { ok: true, json: { reserved: false, queued: true, position: 3 } } : { ok: true, json: {} };
  };
  const lease = new SpotLease({ api, uuid: () => 'u' });
  const got = await lease.waitInLine({ activity: 'casino_slot', place: 'shop:casino', maxMs: 10_000, now: () => t, sleep: async (ms) => { t += ms; }, rng: () => 0 });
  assert.equal(got, null);
  assert.ok(calls.some((c) => c.startsWith('DELETE /api/v1/agent/spots/queue?place=shop%3Acasino&activity=casino_slot')), '줄에서 빠짐');

  const refusing = new SpotLease({ api: async () => ({ ok: true, json: { reserved: false, reason: '사람과 너무 가까움' } }), uuid: () => 'u' });
  let slept = 0;
  assert.equal(await refusing.waitInLine({ activity: 'x', place: 'p', sleep: async () => { slept++; } }), null);
  assert.equal(slept, 0);
});

test('1108 회귀: 차 구매는 판매 글 버전을 If-Match 로 보낸다 — 예전엔 서버가 428 IF_MATCH_REQUIRED 로 모든 에이전트 구매를 거절', async () => {
  const calls = [];
  const api = async (method, path, body, opts) => {
    calls.push({ method, path, opts });
    if (path.startsWith('/api/v1/market/vehicle-listings?')) return { ok: true, json: { items: [listing({ id: 'd9', price: 1000, vehicleAssetId: 'dv9', drawn: true, listingVersion: 3 })] } };
    if (path.endsWith('/d9/purchase')) {
      if (opts?.headers?.['If-Match'] !== '"3"') return { ok: false, status: 428, json: { code: 'IF_MATCH_REQUIRED' } };
      return { ok: true, json: { vehicleAssetId: 'dv9', tradeId: 't9' } };
    }
    if (path === '/api/v1/me/drawn-vehicles/dv9/active') return { ok: true, json: {} };
    return { ok: false, status: 404, json: {} };
  };
  const m = new CarMarket({ card: { loginId: 'car09', nickname: '버전차', wish: '슈퍼카 갖기' }, api, now: () => Date.now(), rng: () => 0.5, coins: () => 10000 });
  const r = await m.shop();
  assert.equal(r.ok, true, r.summary);
  assert.equal(r.drawnVehicleId, 'dv9');
  const buy = calls.find((c) => c.path.endsWith('/purchase'));
  assert.equal(buy.opts.idem, true, '멱등 키도 그대로');
});
