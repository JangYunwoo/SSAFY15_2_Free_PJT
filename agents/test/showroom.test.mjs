import test from 'node:test';
import assert from 'node:assert/strict';
import { Showroom } from '../showroom.mjs';

function fixture({ licensed = true, coins = 10000, arrived = true, active = true, owned = false } = {}) {
  const calls = [], bought = []; let t = 1000;
  const api = async (method, path, body, opts) => {
    calls.push({ method, path, body, opts });
    if (path.endsWith('/profile')) return { ok: true, json: { licensed } };
    if (path === '/api/v1/agent/lifestyle') return { ok: true, json: { activeVehicleId: active ? 'asset-1' : null } };
    if (path === '/api/v1/agent/showroom') return { ok: true, json: { coinBalance: coins, models: [
      { modelCode: 'open-common', starter: true, price: 0 },
      { modelCode: 'kei-common', name: 'KEI', price: 1000, owned },
    ] } };
    return { ok: true, json: { active, vehicleAssetId: 'asset-1' } };
  };
  const life = { wander: { driving: true }, travelAndWait: async () => arrived, syncPlace: async () => assert.equal(life.wander.driving, false) };
  const showroom = new Showroom({ api, card: { loginId: 'a', nickname: 'A' }, now: () => t, onBought: (id) => bought.push(id) });
  return { showroom, life, calls, bought, advance: (ms) => t += ms };
}
test('license and budget are required before scheduling a dealership visit', async () => {
  for (const options of [{ licensed: false }, { coins: 0 }]) {
    const f = fixture(options); await f.showroom.refresh();
    assert.equal(f.showroom.candidate(), null);
    assert.equal(f.calls.some((c) => c.method === 'POST'), false);
  }
});
test('arrival and server active selection are required before using the bought car', async () => {
  for (const options of [{ arrived: false }, { active: false }]) {
    const f = fixture(options); await f.showroom.refresh();
    assert.equal((await f.showroom.session(f.life)).ok, false);
    assert.deepEqual(f.bought, []);
    if (!options.arrived && options.arrived !== undefined) assert.equal(f.calls.some((c) => c.method === 'POST'), false);
  }
});
test('dealership purchase is idempotent and activates the exact returned asset', async () => {
  const f = fixture(); await f.showroom.refresh();
  assert.equal(f.showroom.candidate().id, 'car_shop');
  await f.showroom.session(f.life);
  assert.deepEqual(f.bought, ['asset-1']);
  assert.equal(f.calls.find((c) => c.method === 'POST').path, '/api/v1/agent/showroom/kei-common/purchase');
  assert.ok(f.calls.find((c) => c.method === 'POST').opts.key);
});
test('an already paid model can recover a real car even with no remaining balance', async () => {
  const f = fixture({ owned: true, coins: 0 });await f.showroom.refresh();
  assert.equal(f.showroom.candidate().id, 'car_shop');
});
test('daily spending and big-purchase limits are refreshed before payment', async () => {
  for (const [spend, big] of [[false, true], [true, false]]) {
    const f = fixture(); let refreshed = false;
    f.showroom.budget = { refresh: async () => { refreshed = true; }, canSpend: () => spend, canBigPurchase: () => big };
    await f.showroom.refresh();
    assert.equal((await f.showroom.session(f.life)).skipped, true);
    assert.equal(refreshed, true);
    assert.equal(f.calls.some((c) => c.method === 'POST'), false);
    assert.deepEqual(f.bought, []);
  }
});
test('다른 에이전트가 먼저 산 차면 돈을 쓰지 않고 바로 다른 차를 다시 고른다', async () => {
  let t = 1000; const calls = [];
  const api = async (method, path) => {
    calls.push({ method, path });
    if (path.endsWith('/profile')) return { ok: true, json: { licensed: true } };
    if (path === '/api/v1/agent/showroom') return { ok: true, json: { coinBalance: 10000, models: [{ modelCode: 'kr-kei-ttokttok', name: '똑똑이 경차', price: 4800 }] } };
    return { ok: false, json: { code: 'SHOWROOM_TAKEN' } };
  };
  const s = new Showroom({ api, card: { loginId: 'a', nickname: 'A' }, now: () => t });
  await s.refresh();
  const r = await s.session({ wander: {}, travelAndWait: async () => true });
  assert.equal(r.skipped, true);
  assert.equal(s.choice, null);
  t += 1; await s.refresh();
  assert.equal(calls.filter((c) => c.path === '/api/v1/agent/showroom').length, 2, '1분을 기다리지 않고 목록을 다시 본다');
});
