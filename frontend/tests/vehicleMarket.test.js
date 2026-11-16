import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MarketSession } from '../src/api/marketApi.js';
import { invalidateSession, V1Error } from '../src/api/v1.js';
import { vehicleMarket, vehicleMarketMessage, validPrice } from '../src/api/vehicleMarketApi.js';
import ko from '../src/i18n/locales/ko.js';
const storage = new Map();
globalThis.localStorage = { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) };
const response = (data, status = 200, headers) => new Response(JSON.stringify(data), { status, headers });
const token = () => response({ headerName: 'X-CSRF-TOKEN', token: 'test-only-csrf' });
const reset = () => { storage.clear(); invalidateSession(); };

test('opening a listing enables the rotatable preview only when its detail provides a model', () => {
  const ui = readFileSync(new URL('../src/components/VehicleMarket.jsx', import.meta.url), 'utf8');
  assert.match(ui, /onClick=\{\(\) => choose\(l\)\}/);
  assert.match(ui, /setMine\(value\.filter\(\(vehicle\) => vehicle\.sellable\)\)/);
  assert.match(ui, /<DrawnListingPreview key=\{selected\.id\} saved=\{selected\.drawnPreview\} \/>/);
  assert.match(ui, /selected\.previewUrl \? [\s\S]*?<VehiclePreview key=\{selected\.id\} url=\{selected\.previewUrl\} height=\{240\} views \/>/);
  assert.match(ui, /: selected\.status === 'ACTIVE' && <p>\{t\('marketVehicleNoPreview'\)\}<\/p>/);
  assert.equal(ko.marketVehicleNoPreview, '3D 미리보기를 사용할 수 없어요.');
});

// Value: a lost purchase response must not lead to a second debit, and the displayed price is pinned by If-Match.
test('vehicle purchase sends ETag, CSRF and player header, and retries with the same key', async () => {
  reset(); const sent = []; let failed = false;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/auth/csrf')) return token();
    if (options.method === 'GET') return response({ id: 'L1', price: 100, status: 'ACTIVE' }, 200, { ETag: '"3"' });
    sent.push({ url, options });
    if (!failed) { failed = true; throw new TypeError('response lost after commit'); }
    return response({ tradeId: 'T1', paidCoins: 100 }, 201);
  };
  const api = vehicleMarket(new MarketSession('A')), detail = await api.detail('L1');
  assert.equal(detail.etag, '"3"');
  await assert.rejects(api.buy('L1', detail.etag), { code: 'NETWORK' });
  assert.equal((await vehicleMarket(new MarketSession('A')).buy('L1', detail.etag)).tradeId, 'T1');
  assert.match(sent[0].url, /\/api\/v1\/market\/vehicle-listings\/L1\/purchase$/);
  assert.equal(sent[0].options.headers['Idempotency-Key'], sent[1].options.headers['Idempotency-Key']);
  assert.equal(sent[0].options.headers['If-Match'], '"3"');
  assert.equal(sent[0].options.headers['X-CSRF-TOKEN'], 'test-only-csrf');
  assert.equal(sent[0].options.headers['X-Player-ID'], 'A');
  assert.equal(sent[0].options.body, undefined);
});

// Value: the client can only name a vehicle and a price; no file URL or seller can be smuggled into the listing.
test('listing sends only the vehicle id and price', async () => {
  reset(); const bodies = [];
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/auth/csrf')) return token();
    bodies.push(JSON.parse(options.body)); return response({ id: 'L2', status: 'ACTIVE' }, 201);
  };
  await vehicleMarket(new MarketSession('A')).list('asset-1', 250);
  assert.deepEqual(bodies[0], { vehicleAssetId: 'asset-1', price: 250 });
});

test('server refusal codes become player-facing messages', () => {
  assert.equal(vehicleMarketMessage(new V1Error(409, 'VEHICLE_NOT_SELLABLE', 'x', { reason: 'NOT_VALIDATED' })), '검사를 통과하지 못했어요');
  assert.equal(vehicleMarketMessage(new V1Error(409, 'VEHICLE_NOT_SELLABLE', 'x', { reason: 'NOT_CREATOR' })), '직접 만든 차만 판매할 수 있어요');
  assert.equal(vehicleMarketMessage(new V1Error(409, 'LISTING_SOLD', 'x')), '이미 다른 주민이 산 차예요.');
  assert.equal(vehicleMarketMessage(new V1Error(409, 'VEHICLE_ALREADY_PURCHASED', 'x')), ko.marketVehicleAlreadyPurchased);
  assert.equal(vehicleMarketMessage(new V1Error(409, 'UNKNOWN', '서버 문구')), '서버 문구');
  assert.ok(validPrice('100')); assert.ok(!validPrice(0)); assert.ok(!validPrice(1.5)); assert.ok(!validPrice(1000000001));
});

test('거래소 (작업지시 4번): 티어는 매물에 있는 것만 · 성능 한 줄 · 전체 화면 · 탭 기본 차량 | 주민 작품 | 내 판매 목록', async () => {
  const { tiersOf, statsLine } = await import('../src/api/vehicleMarketApi.js');
  const rows = [{ tier: { code: 'PREMIUM', label: '고급' } }, { tier: { code: 'COMMON', label: '기본' } }, { tier: { code: 'PREMIUM', label: '고급' } }, {}];
  assert.deepEqual(tiersOf(rows).map((x) => x.code), ['PREMIUM', 'COMMON']);
  assert.deepEqual(tiersOf(null), []);
  const t = (k, v) => `${k}:${v.speed}/${v.accel}/${v.steer}`;
  assert.equal(statsLine({ speed: 120, accel: 95, steer: 110 }, t), 'marketStatsLine:120/95/110');
  assert.equal(statsLine(null, t), '');
  const { readFileSync } = await import('node:fs');
  const shop = readFileSync(new URL('../src/components/ShopPanel.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(shop, /EXCHANGE_TABS = \[\['models', 'shopTabModels'\], \['market', 'shopTabMarket'\], \['mine', 'shopTabMySales'\]\]/);
  assert.match(shop, /tab === 'models' \? <VehicleModelShop/);
  // 기본 #shopPanel 의 translateY(-50%) 가 남으면 전체 화면 패널이 위로 절반 밀려 위가 잘린다
  assert.match(css, /#shopPanel\.shop-exchange \{ position: fixed; inset: 12px; transform: none;/);
});

test('copy sale copy explains original retention and hides purchase actions after buying', () => {
  const ui = readFileSync(new URL('../src/components/VehicleMarket.jsx', import.meta.url), 'utf8');
  assert.match(ui, /selected\.purchased \? <span>\{t\('marketVehicleAlreadyPurchased'\)\}/);
  assert.match(ko.marketVehicleSellDesc, /원본은 유지/);
  assert.match(ko.marketVehicleBuyDesc, /복제/);
});
