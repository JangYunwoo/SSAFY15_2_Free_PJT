// node --test agents/test/farmtower.test.mjs — 농장 빌딩 안에서 실제로 일하기 (2026-11-07 생활 동선 3)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Farm, FARM, FLOOR_CAPACITY, TOWER, cellFront, floorOf } from '../farm.mjs';
import { ShopOccupancy } from '../shopping.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const card = { nickname: '농부시험', spot: { x: 35.5, z: 77.5 }, risk: 20, likes: ['farming'] };

/**
 * 서버 흉내 (원장): 텃밭 · 인벤토리 · 지갑. 거두기는 Idempotency-Key 가 같으면 처음 결과를 그대로 돌려주고(보상 한 번),
 * 이미 거둔 칸은 409. stealBefore: 이 칸들은 요청 직전에 다른 요청이 먼저 거둬 감 (동시 수확 경쟁).
 */
function server({ coins = 2000, farms, inventory = {}, stealBefore = new Set() } = {}) {
  const st = { coins, farms, inventory: { ...inventory }, grants: 0 };
  const seen = new Map();
  const calls = [];
  const view = (f) => ({ ...f, plots: f.plots.map((p) => ({ ...p })) });
  const api = async (method, path, body, opts = {}) => {
    calls.push({ method, path, key: opts.key ?? null, place: api.wander?.place, x: api.wander?.x, z: api.wander?.z, anim: api.wander?.anim });
    const ok = (json) => ({ ok: true, status: 200, json });
    if (path === '/api/v1/me') return ok({ player: { coinBalance: st.coins } });
    if (path === '/api/v1/me/farms') return ok({ farms: st.farms.map(view), inventory: { ...st.inventory } });
    const m = path.match(/\/api\/v1\/me\/farms\/(\w+)\/plots\/(\d+)\/(plant|water|harvest)/);
    if (m) {
      const farm = st.farms.find((f) => f.farmId === m[1]);
      const plot = farm.plots.find((p) => p.slot === +m[2]);
      if (m[3] === 'harvest') {
        if (opts.key && seen.has(opts.key)) return seen.get(opts.key); // 같은 키 다시: 처음 응답 그대로 (원장에 한 번)
        if (stealBefore.has(plot.slot)) { stealBefore.delete(plot.slot); Object.assign(plot, { cropCode: null, harvestable: false }); }
        if (!plot.harvestable) return { ok: false, status: 409, json: { code: 'FARM_NOT_READY' } };
        const item = `CROP_${plot.cropCode}`; st.inventory[item] = (st.inventory[item] ?? 0) + 1; st.grants++;
        Object.assign(plot, { cropCode: null, harvestable: false, plantedAt: null });
        const r = ok({ farm: view(farm), harvested: [{ itemCode: item, quantity: 1 }], rare: false, inventory: { ...st.inventory } });
        if (opts.key) seen.set(opts.key, r);
        return r;
      }
      if (m[3] === 'plant') { st.inventory[`SEED_${body.cropCode}`]--; Object.assign(plot, { cropCode: body.cropCode, needsWater: true, plantedAt: 't1' }); return ok({ farm: view(farm), inventory: { ...st.inventory } }); }
      plot.needsWater = false; return ok({ farm: view(farm) });
    }
    if (path === '/api/v1/me/farm-shop/seeds') {
      const item = `SEED_${body.cropCode}`; st.coins -= 20 * body.quantity; st.inventory[item] = (st.inventory[item] ?? 0) + body.quantity;
      return ok({ itemCode: item, quantity: st.inventory[item], price: 20 * body.quantity, coinBalance: st.coins });
    }
    if (path === '/api/v1/me/farm-shop/crops/sell') { const amount = 45 * body.quantity; st.coins += amount; st.inventory[body.itemCode] = 0; return ok({ amount, quantity: 0, coinBalance: st.coins }); }
    return { ok: false, status: 404, json: {} };
  };
  return { api, calls, st };
}

const ripeFarm = (lotNo, plots = 2) => ({ farmId: `f${lotNo}`, name: `${lotNo}번`, lotNo, floor: floorOf(lotNo), plotCount: plots,
  plots: Array.from({ length: plots }, (_, slot) => ({ slot, cropCode: 'LETTUCE', harvestable: true, needsWater: false, plantedAt: `p${slot}` })) });

function setup(srv, { occupancy = null, who = card } = {}) {
  let t = Date.parse('2026-11-07T10:00:00+09:00');
  const wander = new Wanderer(grid, who, { rng: () => 0.5 });
  wander.autopilot = false;
  srv.api.wander = wander;
  const places = [];
  const sleep = async (ms) => {
    for (let left = ms; left > 0; left -= 200) { t += Math.min(200, left); wander.step(Math.min(200, left) / 1000); places.push({ place: wander.place, x: wander.x, z: wander.z, anim: wander.anim }); }
    await Promise.resolve();
  };
  const farm = new Farm({ card: who, api: srv.api, wander, rng: () => 0.5, sleep, now: () => t, occupancy });
  return { farm, wander, places, now: () => t, advance: (ms) => { t += ms; } };
}
const travel = async () => true;

test('빌딩 좌표가 브라우저 farmTowerLayout.js 와 같다', async () => {
  const layout = await import(pathToFileURL(join(ROOT, '..', 'frontend', 'src', 'game', 'farmTowerLayout.js')).href);
  assert.deepEqual(TOWER.sites.map((s) => [s.index, +s.x.toFixed(3), +s.z.toFixed(3)]), layout.LOT_SITES.map((s) => [s.index, +s.x.toFixed(3), +s.z.toFixed(3)]));
  assert.ok(Math.abs(TOWER.elevator.z - layout.ELEVATOR.spot.z) < 0.01 && Math.abs(TOWER.gate.z - layout.EXIT_GATE.spawn.z) < 0.01);
  for (const lotNo of [1, 7, 16, 23]) for (const slot of [0, 3]) {
    const c = layout.lotCell(layout.indexOnFloor(lotNo), slot), f = cellFront(lotNo, slot);
    assert.ok(Math.abs(c.x - f.x) < 0.01, '칸 바로 앞');
    assert.ok(f.z > c.z + c.d / 2 && f.z < c.z + c.d / 2 + 1.2, '칸 남쪽 흙길');
    assert.equal(floorOf(lotNo), layout.floorOf(lotNo));
  }
});

test('농장 입장 · 정상 수확: 빌딩 안 내 텃밭 칸 앞에 앉아서 거두고, 같은 층 사람에게 보이는 층 좌표로 움직인다', async () => {
  const srv = server({ farms: [ripeFarm(3)] });
  const a = setup(srv);
  await a.farm.refresh(true);
  assert.equal(a.farm.candidate().weight, 2 * 1.6, '다 자란 작물 · 농사 성향이면 더 자주');
  const r = await a.farm.session({ travel });
  assert.notEqual(r.ok, false, r.summary);
  assert.match(r.summary, /2칸 수확/);
  const inside = a.places.filter((p) => p.place === 'shop:farmtower:1');
  assert.ok(inside.length > 20, '빌딩 1층 안에서 지냄');
  assert.ok(inside.every((p) => p.x >= -18.5 && p.x <= 18.5 && p.z >= -18.9 && p.z <= 17.9), '테라스 안 층 좌표');
  const harvests = srv.calls.filter((c) => c.path.endsWith('/harvest'));
  assert.equal(harvests.length, 2);
  for (const [i, h] of harvests.entries()) {
    const front = cellFront(3, i);
    assert.equal(h.place, 'shop:farmtower:1', '거두기는 빌딩 안에서');
    assert.ok(Math.hypot(h.x - front.x, h.z - front.z) < 0.3, '그 칸 앞에서');
    assert.equal(h.anim, 'sit', '쪼그려 앉아서');
    assert.equal(h.key, `harvest:f3:${i}:p${i}`, '칸마다 고정 키');
  }
  assert.equal(srv.st.grants, 2, '원장에 두 번 (칸마다 한 번)');
  assert.equal(a.wander.place, 'world', '끝나면 빌딩 밖');
});

test('위층 텃밭: 엘리베이터로 그 층에 올라가 일하고 1층으로 내려와 나온다', async () => {
  const srv = server({ farms: [ripeFarm(20, 1)] });
  const a = setup(srv);
  await a.farm.refresh(true);
  await a.farm.session({ travel });
  const h = srv.calls.find((c) => c.path.endsWith('/harvest'));
  assert.equal(h.place, 'shop:farmtower:2');
  const order = [...new Set(a.places.map((p) => p.place))];
  assert.deepEqual(order.filter((p) => p.startsWith('shop:farmtower')), ['shop:farmtower:1', 'shop:farmtower:2'], '1층 → 2층');
  const last = a.places.filter((p) => p.place.startsWith('shop:farmtower')).at(-1);
  assert.equal(last.place, 'shop:farmtower:1', '내려와서 1층 출입문으로');
});

test('동시 수확 충돌: 다른 요청이 먼저 거둬 간 칸(409)은 진 경쟁으로 넘기고 보상은 원장에 한 번만, 멈추지 않음', async () => {
  const srv = server({ farms: [ripeFarm(5)], stealBefore: new Set([0]) });
  const a = setup(srv);
  await a.farm.refresh(true);
  const r = await a.farm.session({ travel });
  assert.notEqual(r.ok, false);
  assert.match(r.summary, /1칸 수확/);
  assert.equal(srv.st.grants, 1, '내 쪽 보상은 남은 한 칸만');
  assert.equal(a.wander.place, 'world');
});

test('같은 칸 거두기를 다시 보내도(재시도) 같은 키라 원장 보상은 한 번', async () => {
  const srv = server({ farms: [ripeFarm(2, 1)] });
  const a = setup(srv);
  await a.farm.refresh(true);
  const farm = a.farm.farm, plot = farm.plots[0];
  const key = a.farm.harvestKey(farm, plot);
  const r1 = await srv.api('POST', `/api/v1/me/farms/${farm.farmId}/plots/0/harvest`, undefined, { idem: true, key });
  const r2 = await srv.api('POST', `/api/v1/me/farms/${farm.farmId}/plots/0/harvest`, undefined, { idem: true, key });
  assert.ok(r1.ok && r2.ok);
  assert.equal(srv.st.grants, 1);
  assert.equal(srv.st.inventory.CROP_LETTUCE, 1);
});

test('수확물 없음: 자라는 중이면 가끔 둘러보러 가서 잠깐 보고 나온다 (실패 · 멈춤 없음)', async () => {
  const growing = { ...ripeFarm(4), plots: [{ slot: 0, cropCode: 'TOMATO', harvestable: false, needsWater: false, plantedAt: 'x' }] };
  const srv = server({ farms: [growing] });
  const a = setup(srv);
  await a.farm.refresh(true);
  assert.equal(a.farm.candidate()?.about, '농장 빌딩 텃밭 둘러보기');
  const r = await a.farm.session({ travel });
  assert.notEqual(r.ok, false);
  assert.equal(r.count, 0);
  assert.match(r.summary, /둘러봄/);
  assert.ok(a.places.some((p) => p.place === 'shop:farmtower:1'), '빌딩 안에 들어가 보긴 함');
  assert.ok(!srv.calls.some((c) => c.path.endsWith('/harvest')), '거둘 게 없으면 거두기 요청 없음');
  assert.equal(a.farm.candidate(), null, '방금 봤으면 한동안 안 감');
  a.advance(41 * 60_000);
  assert.ok(a.farm.candidate(), '시간이 지나면 다시 둘러보러');
});

test('층 수용 인원: 내 텃밭 층이 꽉 차면 들어가지 않고 다른 일로, 나올 때 자리를 비운다', async () => {
  const occupancy = new ShopOccupancy();
  for (let i = 0; i < FLOOR_CAPACITY; i++) occupancy.enter('farmtower:1', `other${i}`, FLOOR_CAPACITY);
  const srv = server({ farms: [ripeFarm(1)] });
  const a = setup(srv, { occupancy });
  await a.farm.refresh(true);
  const r = await a.farm.session({ travel });
  assert.equal(r.failure, 'FARM_FULL');
  assert.ok(!a.places.some((p) => p.place.startsWith('shop:farmtower')), '안 들어감');
  assert.equal(a.wander.place, 'world');
  assert.equal(a.farm.candidate(), null, '잠시 쉼');
  occupancy.leave('farmtower:1', 'other0');
  a.advance(11 * 60_000);
  const r2 = await a.farm.session({ travel });
  assert.notEqual(r2.ok, false);
  assert.equal(occupancy.count('farmtower:1'), FLOOR_CAPACITY - 1, '일 마치고 나오면 내 자리 반납');
});

test('여러 에이전트가 같은 층에서 동시에 각자 텃밭을 거둔다 (수용 인원 안)', async () => {
  const occupancy = new ShopOccupancy();
  const runs = [1, 2, 3].map((lotNo) => {
    const srv = server({ farms: [ripeFarm(lotNo, 1)] });
    return { srv, a: setup(srv, { occupancy, who: { ...card, nickname: `농부${lotNo}` } }) };
  });
  let peak = 0;
  for (const { a } of runs) { const s0 = a.farm.sleep; a.farm.sleep = async (ms) => { peak = Math.max(peak, occupancy.count('farmtower:1')); return s0(ms); }; }
  for (const { a } of runs) await a.farm.refresh(true);
  const results = await Promise.all(runs.map(({ a }) => a.farm.session({ travel })));
  assert.ok(results.every((r) => r.ok !== false));
  assert.equal(peak, 3, '셋이 같은 층에 같이 있음');
  assert.ok(runs.every(({ srv }) => srv.st.grants === 1));
  assert.equal(occupancy.count('farmtower:1'), 0);
});

test('생활 루프: 농사 후보의 무게(weight)를 규칙 선택에 반영한다', async () => {
  const { Life } = await import('../life.mjs');
  const wander = new Wanderer(grid, card, { rng: () => 0.5 });
  const life = new Life({ wander, card, api: async () => ({ ok: true, json: {} }), sleep: async () => {}, rng: () => 0.5 });
  let i = 0;
  const seq = Array.from({ length: 400 }, (_, k) => (k * 0.618) % 1);
  life.rng = () => seq[i++ % seq.length];
  const pick = (weight) => { let n = 0; for (let k = 0; k < 200; k++) if (life.rulePick([{ id: 'farming', weight }, { id: 'explore' }]) === 'farming') n++; return n; };
  assert.ok(pick(4) > pick(0.5), '무게가 크면 더 자주 고름');
});

test('FARM 좌표: 빌딩 문 앞 · 광장이 섬 위 (걸어서 문까지)', () => {
  assert.ok(Math.hypot(FARM.field.x - FARM.plaza.x, FARM.field.z - FARM.plaza.z) <= 14);
});
