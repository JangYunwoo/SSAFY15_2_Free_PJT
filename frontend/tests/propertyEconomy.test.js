import test from 'node:test';
import assert from 'node:assert/strict';
const { Housing, blockerText, PROPERTY_MESSAGES } = await import('../src/game/housing.js');

const fail = (status, code, message = code, details) => Object.assign(new Error(message), { status, code, details });

// 서버처럼 행동하는 가짜 부동산 API + 다시 받기 횟수를 세는 지갑 소스
function fakeServer() {
  const s = {
    calls: { wallet: 0, parcels: 0, mine: 0 },
    keys: { sell: [], claim: [] },
    coins: 1000,
  };
  s.api = {
    parcels: async () => { s.calls.parcels++; return { items: [{ parcelId: 'p1', price: 1500, status: 'AVAILABLE' }] }; },
    parcel: async (id) => ({ parcelId: id, price: 1500, status: 'AVAILABLE', requirements: { blockers: [] } }),
    mine: async () => { s.calls.mine++; return { items: [{ propertyId: 'h1' }], heldProperties: 1 }; },
    purchase: async () => ({ propertyId: 'h2', coinBalance: s.coins }),
    claimIncome: async (id, key) => { s.keys.claim.push(key); return s.claim(id, key); },
    sell: async (id, key) => { s.keys.sell.push(key); return s.sell(id, key); },
  };
  s.sources = {
    wallet: async () => { s.calls.wallet++; return { coinBalance: s.coins }; },
  };
  return s;
}

const resetCalls = (s) => { for (const k of Object.keys(s.calls)) s.calls[k] = 0; };
const refetchedAll = (s) => assert.deepEqual(s.calls, { wallet: 1, parcels: 1, mine: 1 });

test('sell retries reuse one idempotency key until the server answers', async () => {
  const s = fakeServer(), h = new Housing(s.api, s.sources);
  let n = 0;
  s.sell = () => { if (++n === 1) throw fail(0, 'NETWORK', '연결 실패'); s.coins += 1275; return { payout: 1275, fee: 75, coinBalance: s.coins }; };
  const lost = await h.sell('h1');
  assert.equal(lost.ok, false);
  const done = await h.sell('h1');
  assert.equal(done.ok, true);
  assert.equal(s.keys.sell[0], s.keys.sell[1]); // 응답을 못 받은 같은 판매 → 같은 키 → 두 번 팔리지 않음

  s.sell = () => { throw fail(409, 'PROPERTY_COLLATERALIZED', 'x', { loans: [] }); };
  const blocked = await h.sell('h1');
  assert.equal(blocked.message, PROPERTY_MESSAGES.PROPERTY_COLLATERALIZED);
  await h.sell('h1');
  assert.notEqual(s.keys.sell[2], s.keys.sell[3]); // 서버가 답한 거절 뒤에는 새 키
});

test('claim keeps its own key per property', async () => {
  const s = fakeServer(), h = new Housing(s.api, s.sources);
  let n = 0;
  s.claim = (id) => { if (++n <= 2) throw fail(0, 'NETWORK'); return { propertyId: id, claimedIncome: 25, coinBalance: 1025 }; };
  await h.claim('h1'); await h.claim('h1');
  const ok = await h.claim('h1');
  assert.equal(ok.claimedIncome, 25);
  assert.equal(new Set(s.keys.claim).size, 1);
  s.claim = (id) => ({ propertyId: id, claimedIncome: 0 });
  await h.claim('h2');
  assert.notEqual(s.keys.claim[3], s.keys.claim[0]);
});

test('every successful change refetches wallet, listings and my properties', async () => {
  const s = fakeServer(), h = new Housing(s.api, s.sources);
  s.sell = () => ({ payout: 1275, coinBalance: 2275 });
  s.claim = () => ({ claimedIncome: 6, coinBalance: 1006 });
  for (const run of [() => h.sell('h1'), () => h.claim('h1'), () => h.buy('p1')]) {
    resetCalls(s);
    const r = await run();
    assert.equal(r.ok, true);
    refetchedAll(s);
    assert.equal(r.fresh.coinBalance, s.coins);
    assert.equal(r.fresh.owned.heldProperties, 1);
  }
  // 거절된 변경은 다시 받지 않음
  resetCalls(s);
  s.sell = () => { throw fail(409, 'PROPERTY_COLLATERALIZED'); };
  assert.equal((await h.sell('h1')).fresh, undefined);
  assert.deepEqual(s.calls, { wallet: 0, parcels: 0, mine: 0 });
});

// 차고 칸 · 주차 제도 폐지 (V20261026021123): 차 때문에 판매가 막히는 문구 · 주차 함수는 없음
test('no parking or vehicle-capacity leftovers', () => {
  for (const code of ['PROPERTY_HAS_VEHICLES', 'VEHICLE_CAPACITY_EXCEEDED', 'GARAGE_FULL', 'STALE_VEHICLE_VERSION']) assert.equal(PROPERTY_MESSAGES[code], undefined, code);
  assert.equal(typeof new Housing({}, {}).park, 'undefined');
});

test('blocker texts explain why a property cannot be sold', () => {
  assert.equal(blockerText({ code: 'PROPERTY_COLLATERALIZED', details: { loanStatus: 'ACTIVE' } }), PROPERTY_MESSAGES.PROPERTY_COLLATERALIZED);
  assert.match(blockerText({ code: 'PROPERTY_COLLATERALIZED', details: { loanStatus: 'OVERDUE' } }), /연체/);
  assert.equal(blockerText({ code: 'SOMETHING_NEW', message: '서버 문구' }), '서버 문구');
  for (const code of ['PROPERTY_NOT_OWNED', 'PROPERTY_ALREADY_SOLD', 'PROPERTY_LIMIT_REACHED', 'ARITHMETIC_OVERFLOW'])
    assert.ok(PROPERTY_MESSAGES[code], code);
});

test('purchase refuses the sixth property with a clear message', async () => {
  const s = fakeServer(), h = new Housing(s.api, s.sources);
  s.api.purchase = async () => { throw fail(409, 'PROPERTY_LIMIT_REACHED'); };
  const r = await h.buy('p1');
  assert.equal(r.ok, false);
  assert.match(r.message, /5개/);
  assert.equal((await h.detail('p1')).price, 1500);
});
