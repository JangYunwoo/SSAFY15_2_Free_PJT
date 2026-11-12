// node --test agents/test/farm.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Farm, FARM, LOT_PRICE, cropFor } from '../farm.mjs';

/** 서버 흉내: 텃밭 없음 → 분양 → 씨 사기 → 심기 → 물 → (다음 방문) 수확 → 팔기 */
function server({ coins = 2000, farm = null, inventory = {} } = {}) {
  const calls = [];
  let st = { coins, farm, inventory: { ...inventory } };
  const view = () => st.farm && { ...st.farm, plots: st.farm.plots.map((p) => ({ ...p })) };
  const api = async (method, path, body, opts = {}) => {
    calls.push({ method, path, body, idem: !!opts.idem });
    const ok = (json) => ({ ok: true, status: 200, json });
    if (path === '/api/v1/me') return ok({ player: { coinBalance: st.coins } });
    if (path === '/api/v1/me/farms') return ok({ serverTime: 'now', timeScale: 1, farms: st.farm ? [view()] : [], inventory: { ...st.inventory } });
    if (path === '/api/v1/me/farm-lots') {
      st.coins -= LOT_PRICE;
      st.farm = { farmId: 'f1', name: '101호', plotCount: 2, plots: [{ slot: 1, cropCode: null, needsWater: false, harvestable: false }, { slot: 2, cropCode: null, needsWater: false, harvestable: false }] };
      return ok({ farm: view(), price: LOT_PRICE, coinBalance: st.coins });
    }
    if (path === '/api/v1/me/farm-shop/seeds') {
      const item = `SEED_${body.cropCode}`; const price = 20 * body.quantity; st.coins -= price;
      st.inventory[item] = (st.inventory[item] ?? 0) + body.quantity;
      return ok({ itemCode: item, quantity: st.inventory[item], price, coinBalance: st.coins });
    }
    let m = path.match(/\/api\/v1\/me\/farms\/f1\/plots\/(\d+)\/(plant|water|harvest)/);
    if (m) {
      const plot = st.farm.plots.find((p) => p.slot === +m[1]);
      if (m[2] === 'plant') { st.inventory[`SEED_${body.cropCode}`]--; Object.assign(plot, { cropCode: body.cropCode, needsWater: true }); return ok({ farm: view(), inventory: { ...st.inventory } }); }
      if (m[2] === 'water') { plot.needsWater = false; return ok({ farm: view() }); }
      const item = `CROP_${plot.cropCode}`; st.inventory[item] = (st.inventory[item] ?? 0) + 2;
      Object.assign(plot, { cropCode: null, harvestable: false });
      return ok({ farm: view(), harvested: [{ itemCode: item, quantity: 2 }], rare: false, inventory: { ...st.inventory } });
    }
    if (path === '/api/v1/me/farm-shop/crops/sell') {
      const amount = 45 * body.quantity; st.coins += amount; st.inventory[body.itemCode] = 0;
      return ok({ itemCode: body.itemCode, quantity: 0, amount, coinBalance: st.coins });
    }
    return { ok: false, status: 404, json: {} };
  };
  return { api, calls, st: () => st, ripen: () => st.farm.plots.forEach((p) => { if (p.cropCode) p.harvestable = true; }) };
}

/** 가짜 걷기: walkNear 는 길이 있으면(canWalk) 그 근처까지 걸어간 것으로 (path 없음 = 도착). 순간이동한 자리는 jumps 에 남긴다 */
function fakeWander({ canWalk = true } = {}) {
  const w = { x: 0, z: 0, path: null, warps: [], jumps: [], walks: [],
    teleportRaw(x, z, why) { w.x = x; w.z = z; if (why) w.warps.push(why); else w.jumps.push(w.place ?? 'world'); },
    teleport(t, why) { w.x = t.x; w.z = t.z; w.warps.push(why); },
    walkNear([x, z]) { if (!canWalk) return false; w.walks.push([x, z]); w.x = x; w.z = z; return true; } };
  return w;
}

const card = { nickname: '시험', risk: 20, saving: 50 };
const quick = { rng: () => 0.5, sleep: async () => {}, now: () => 1_000_000 };

test('작물 고르기: 모험심 · 지갑', () => {
  assert.equal(cropFor({ risk: 20 }, 5000), 'LETTUCE');
  assert.equal(cropFor({ risk: 50 }, 5000), 'TOMATO');
  assert.equal(cropFor({ risk: 90 }, 5000), 'STRAWBERRY');
  assert.equal(cropFor({ risk: 90 }, 300), 'LETTUCE', '돈이 없으면 싼 것');
});

test('후보: 텃밭이 없고 돈이 있으면 분양하러, 없으면 안 감', async () => {
  const s = server({ coins: 2000 });
  const farm = new Farm({ card, api: s.api, wander: fakeWander(), ...quick });
  assert.equal(farm.candidate(), null, '아직 안 읽음');
  await farm.refresh(true);
  assert.match(farm.candidate().about, /분양/);
  const poor = new Farm({ card, api: server({ coins: 300 }).api, wander: fakeWander(), ...quick });
  await poor.refresh(true);
  assert.equal(poor.candidate(), null);
});

test('첫 방문: 선착장까지 가서 수상택시 → 분양 → 씨 사서 심고 물 주고 → 돌아온다', async () => {
  const s = server({ coins: 2000 });
  const w = fakeWander();
  const logs = [];
  const farm = new Farm({ card, api: s.api, wander: w, log: (m) => logs.push(m), ...quick });
  await farm.refresh(true);
  const travelled = [];
  const r = await farm.session({ travel: async (t, why) => { travelled.push(why); return true; } });
  assert.deepEqual(travelled, ['pier:jamwon']);
  assert.deepEqual(w.warps, ['taxi', 'taxi'], '갈 때 · 올 때 수상택시 알림');
  assert.ok(Math.hypot(w.x - FARM.pier.x, w.z - FARM.pier.z) < 1, '끝나면 선착장');
  const paths = s.calls.filter((c) => c.method === 'POST').map((c) => c.path.replace('/api/v1/me', ''));
  assert.deepEqual(paths, ['/farm-lots', '/farm-shop/seeds', '/farms/f1/plots/1/plant', '/farms/f1/plots/1/water', '/farms/f1/plots/2/plant', '/farms/f1/plots/2/water']);
  assert.ok(s.calls.filter((c) => c.method === 'POST').every((c) => c.idem), '바꾸는 요청은 모두 Idempotency-Key');
  assert.equal(s.st().inventory.SEED_LETTUCE, 0, '산 씨앗을 다 심음');
  assert.match(r.summary, /텃밭 분양 · 상추 2칸 심음/);
  assert.equal(r.coins, -(LOT_PRICE + 40));
  assert.equal(farm.candidate(), null, '심은 게 자라는 동안은 갈 이유 없음');
});

test('다 자라면 거두어 팔고, 빈 칸에 다시 심는다', async () => {
  const s = server({ coins: 500, farm: { farmId: 'f1', name: '101호', plotCount: 1, plots: [{ slot: 1, cropCode: 'LETTUCE', needsWater: false, harvestable: true }] } });
  const w = fakeWander();
  const farm = new Farm({ card, api: s.api, wander: w, ...quick });
  await farm.refresh(true);
  assert.match(farm.candidate().about, /거두기/);
  const r = await farm.session({ travel: async () => true });
  const paths = s.calls.filter((c) => c.method === 'POST').map((c) => c.path.replace('/api/v1/me', ''));
  assert.deepEqual(paths, ['/farms/f1/plots/1/harvest', '/farm-shop/seeds', '/farms/f1/plots/1/plant', '/farms/f1/plots/1/water', '/farm-shop/crops/sell']);
  assert.equal(r.coins, 90 - 20, '팔아서 번 것 − 씨앗값');
  assert.match(r.summary, /1칸 수확 · 상추 1칸 심음 · 작물 팔기/);
});

test('선착장까지 못 가면 아무것도 안 한다', async () => {
  const s = server({ coins: 2000 });
  const farm = new Farm({ card, api: s.api, wander: fakeWander(), ...quick });
  await farm.refresh(true);
  const r = await farm.session({ travel: async () => false });
  assert.equal(r.count, 0);
  assert.equal(s.calls.filter((c) => c.method === 'POST').length, 0);
});

test('길이 없으면 순간이동하지 않는다: 농장 빌딩 앞까지 못 걸어가면 그만두고 수상택시로 돌아온다 (2026-11-12)', async () => {
  const s = server({ coins: 500, farm: { farmId: 'f1', name: '101호', plotCount: 1, plots: [{ slot: 1, cropCode: 'LETTUCE', needsWater: false, harvestable: true }] } });
  const w = fakeWander({ canWalk: false });
  const farm = new Farm({ card, api: s.api, wander: w, ...quick });
  await farm.refresh(true);
  const r = await farm.session({ travel: async () => true });
  assert.equal(r.ok, false);
  assert.equal(r.failure, 'TRAVEL_FAILED');
  assert.ok(!w.jumps.includes('world'), '섬 위에서 순간이동 없음');
  assert.deepEqual(w.warps, ['taxi', 'taxi'], '갈 때 · 올 때 수상택시만');
  assert.equal(s.calls.filter((c) => c.path.includes('/harvest')).length, 0, '빌딩에 안 들어갔으니 수확도 없음');
});

test('밭은 걸어서 가고, 섬 위 순간이동은 없다 (건물 문 · 엘리베이터 출입만 자리 이동)', async () => {
  const s = server({ coins: 500, farm: { farmId: 'f1', name: '101호', plotCount: 1, plots: [{ slot: 1, cropCode: 'LETTUCE', needsWater: false, harvestable: true }] } });
  const w = fakeWander();
  const farm = new Farm({ card, api: s.api, wander: w, ...quick });
  await farm.refresh(true);
  await farm.session({ travel: async () => true });
  assert.deepEqual(w.walks, [[FARM.field.x, FARM.field.z], [FARM.shop.x, FARM.shop.z]], '빌딩 앞 · 가게 앞까지 걸어감 (순간이동 대신)');
});
