import assert from 'node:assert/strict';
import { test } from 'node:test';
import { repairButtonText, repairRows, showRepairShop } from '../src/vehicle/repairShop.js';
import { repairVehicle, vehicleDurability } from '../src/api/vehicleApi.js';
import { invalidateSession } from '../src/api/v1.js';
import { i18n } from '../src/i18n.js';

i18n.set('ko');

// 정비소 (13번 5장 · 10장 #9): 서버가 끄면 안 보임, 금액은 서버 값만 보여 주고 수리 요청에는 본문이 없다

const data = {
  enabled: true, weeklyCap: 300, weeklyRemaining: 60, slowBelow: 70, slowPct: 3,
  items: [
    { vehicleAssetId: 'a', durability: 100, slowed: false, cost: 0, charge: 0 },
    { vehicleAssetId: 'b', durability: 80, slowed: false, cost: 96, charge: 60 },
    { vehicleAssetId: 'c', durability: 50, slowed: true, cost: 240, charge: 0 },
  ],
};

test('꺼짐 · 고칠 차 없음이면 정비소를 그리지 않는다', () => {
  assert.equal(showRepairShop({ enabled: false, items: [] }), false);
  assert.equal(showRepairShop({ ...data, items: [data.items[0]] }), false);
  assert.equal(showRepairShop(data), true);
  assert.deepEqual(repairRows({ enabled: false, items: data.items }), []);
});

test('고칠 차는 내구도 낮은 순, 주 상한 할인 · 무료를 글자로', () => {
  const rows = repairRows(data, (id) => `차${id}`);
  assert.deepEqual(rows.map((r) => r.id), ['c', 'b']);
  assert.equal(rows[0].label, '차c · 내구도 50% (속도 −3%)');
  assert.equal(repairButtonText(rows[0]), '수리 (이번 주 상한을 넘어 무료)');
  assert.equal(repairButtonText(rows[1]), '수리 · 60냥 (주 상한으로 36냥 할인)');
  assert.equal(repairButtonText({ cost: 48, charge: 48, free: false }), '수리 · 48냥');
});

test('API 주소: 목록 GET, 수리 POST 는 본문 없이 Idempotency-Key 만', async () => {
  invalidateSession();
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), method: options.method, body: options.body, key: options.headers?.['Idempotency-Key'] });
    const body = String(url).endsWith('/auth/csrf') ? { headerName: 'X-CSRF', token: 't' } : { ok: true };
    return { ok: true, status: 200, text: async () => JSON.stringify(body), headers: { get: () => null } };
  };
  try {
    await vehicleDurability();
    await repairVehicle('car-1', 'k-1');
  } finally {
    globalThis.fetch = oldFetch;
  }
  const get = calls.find((c) => c.url.endsWith('/me/vehicles/durability'));
  assert.equal(get.method, 'GET');
  const post = calls.find((c) => c.url.endsWith('/me/vehicles/car-1/repair'));
  assert.equal(post.method, 'POST');
  assert.equal(post.body, undefined);
  assert.equal(post.key, 'k-1');
});
