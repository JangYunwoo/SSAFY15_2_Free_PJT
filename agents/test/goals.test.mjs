import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Goals } from '../goals.mjs';

function apiOf({ coin = 10000, models = [], properties = [], loans = [], customization = {}, catalog = [], pick = null } = {}) {
  const calls = [];
  const api = async (method, path, body, opts) => {
    calls.push({ method, path, body, opts });
    if (path === '/api/v1/vehicle-models') return { ok: true, json: { coinBalance: coin, models } };
    if (path === '/api/v1/properties') return { ok: true, json: { items: properties } };
    if (path === '/api/v1/loans') return { ok: true, json: { loans } };
    if (path === '/api/v1/me/customization') return { ok: true, json: { coins: coin, inventory: {}, equipped: {}, house: [], revision: 0, ...customization } };
    if (path === '/api/v1/customization/items') return { ok: true, json: catalog };
    if (path.endsWith('/decide')) return { ok: true, json: { id: 9, pick: pick ?? body.rulePick, by: 'ai' } };
    return { ok: true, status: 201, json: { price: 1000 } };
  };
  return { api, calls };
}

test('차 목표: 가진 돈 안에서 가장 좋은 차를 사고 멱등 키·기록을 남긴다', async () => {
  const { api, calls } = apiOf({ models: [{ modelCode: 'fast', name: '빠른 차', price: 5000, owned: false }, { modelCode: 'too-much', price: 9000, owned: false }] });
  const g = new Goals({ card: { summary: '레이서', wish: '레이싱 1등', saving: 40 }, api });
  const r = await g.check();
  assert.equal(r.action, 'buy_car');
  const buy = calls.find((x) => x.path.includes('/vehicle-models/fast/purchase'));
  assert.ok(buy.opts.idem && buy.opts.key);
  assert.ok(calls.some((x) => x.path.endsWith('/journal')));
  assert.ok(calls.some((x) => x.path.includes('/decisions/9/result')));
});

test('집 목표: 현금이 충분하면 집을 사고, 부족하지만 계약금이 있으면 서버에 주택담보대출을 요청한다', async () => {
  const home = { parcelId: 'p1', name: '한남 집', price: 8000, status: 'AVAILABLE', requirements: { blockers: [] } };
  let f = apiOf({ coin: 10000, properties: [home] });
  let g = new Goals({ card: { summary: '저축러', wish: '2층 집', saving: 90 }, api: f.api });
  assert.equal((await g.check()).action, 'buy_home');
  assert.ok(f.calls.some((x) => x.path.includes('/property-parcels/p1/purchase')));
  f = apiOf({ coin: 2000, properties: [home] });
  g = new Goals({ card: { summary: '저축러', wish: '2층 집', saving: 90 }, api: f.api });
  assert.equal((await g.check()).action, 'mortgage_home');
  assert.ok(f.calls.some((x) => x.path === '/api/v1/loans/mortgage'));
});

test('대출이 있으면 지갑의 25% 이내에서 갚기 후보를 만든다', async () => {
  const { api, calls } = apiOf({ coin: 1000, loans: [{ loanId: 'l1', status: 'ACTIVE', owed: 900 }] });
  const g = new Goals({ card: { summary: '저축러', wish: '저축', saving: 90 }, api });
  assert.equal((await g.check()).action, 'repay_loan');
  const repay = calls.find((x) => x.path.includes('/loans/l1/repayments'));
  assert.equal(repay.body.amount, 250);
});

test('조건이 안 되면 구매나 대출을 시도하지 않는다', async () => {
  const { api, calls } = apiOf({ coin: 10, models: [{ modelCode: 'fast', price: 5000 }], properties: [{ parcelId: 'p', price: 8000, status: 'SOLD' }] });
  const g = new Goals({ card: { summary: '레이서', wish: '슈퍼카' }, api });
  assert.equal(await g.check(), null);
  assert.equal(calls.some((x) => x.method === 'POST'), false);
});

test('돈에 맞는 옷을 사서 바로 입는다', async () => {
  const catalog = [{ id: 'cap_red', name: '빨간 모자', kind: 'hat', slot: 'hat', price: 200 }];
  const { api, calls } = apiOf({ coin: 5000, catalog });
  const g = new Goals({ card: { summary: '멋쟁이', wish: '새 옷', talk: 70 }, api });
  assert.equal((await g.check()).action, 'buy_style');
  assert.ok(calls.some((call) => call.path.endsWith('/purchases') && call.body.itemId === 'cap_red'));
  assert.ok(calls.some((call) => call.method === 'PUT' && call.path.endsWith('/equipment') && call.body.slot === 'hat'));
});

test('집 가구를 사고 빈 자리에 배치한다', async () => {
  const catalog = [{ id: 'chair', name: '의자', kind: 'furniture', price: 300 }];
  const customization = { house: [{ itemId: 'rug', x: -2, z: -2, rot: 0 }], revision: 4 };
  const { api, calls } = apiOf({ coin: 5000, catalog, customization });
  const g = new Goals({ card: { summary: '집순이', wish: '가구', talk: 50 }, api });
  assert.equal((await g.check()).action, 'decorate_home');
  const saved = calls.find((call) => call.method === 'PUT' && call.path.endsWith('/house'));
  assert.equal(saved.body.revision, 4);
  assert.equal(saved.body.items.length, 2);
});
