// 12단계: 디자인 거래(사용권) 화면 규칙 · 원격 외형 동기화 (늦게 온 메시지 · 다시 접속 · 주소 만료 · 그림 다시 안 받기)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { invalidateSession } from '../src/api/v1.js';
import { applyLicense, buyDesign, chassisNames, fitsChassis, keyRing, marketErrorText, sellDesign } from '../src/vehicle/designMarket.js';
import { RemoteCar, ModelCache, artImage, clearArtCache } from '../src/game/remoteCars.js';
import { chassisTemplateFor } from '../src/vehicle/chassisSides.js';
import { compositeBoth, rawRgbaSha256 } from '../src/vehicle/compositor.js';
import { defaultCustomization } from '../src/vehicle/customization.js';
import { encodePng } from '../src/vehicle/png.js';
import { template, VEHICLE } from './vehicleTestUtil.js';

test('a retry of the same action reuses its key until a definite answer; a network failure keeps it, success or 4xx drops it', () => {
  let n = 0;
  const ring = keyRing(() => `k${++n}`);
  assert.equal(ring.key('buy:a'), 'k1');
  ring.settle('buy:a', { status: 0, code: 'NETWORK' });
  assert.equal(ring.key('buy:a'), 'k1', 'no answer → same key, so the server runs it at most once');
  ring.settle('buy:a', { status: 503 });
  assert.equal(ring.key('buy:a'), 'k1');
  ring.settle('buy:a');
  assert.equal(ring.key('buy:a'), 'k2', 'after success the next purchase is a new action');
  ring.settle('buy:a', { status: 409, code: 'DESIGN_ALREADY_LICENSED' });
  assert.equal(ring.key('buy:a'), 'k3');
  assert.notEqual(ring.key('buy:b'), ring.key('buy:a'));
});

test('compatible chassis is shown before buying; error codes read as plain words', () => {
  const it = { compatibleBodyClasses: ['OPEN', 'SUV'] };
  assert.equal(fitsChassis(it, 'SUV'), true);
  assert.equal(fitsChassis(it, 'KEI'), false);
  assert.equal(fitsChassis(it, undefined), true, 'no chassis = base open car');
  assert.equal(chassisNames(['OPEN', 'SUV']), '오픈카 · SUV');
  assert.equal(chassisNames([]), '맞는 차종 없음');
  assert.match(marketErrorText({ code: 'DESIGN_ALREADY_LICENSED' }), /이미 산/);
  assert.equal(marketErrorText({ code: 'DESIGN_NOT_SELLABLE', message: '산 디자인은 다시 팔 수 없어요.' }), '산 디자인은 다시 팔 수 없어요.');
});

test('market requests: buy/apply/sell carry the Idempotency-Key, price and target car come from the caller, never a client total', async () => {
  invalidateSession();
  const reqs = [];
  globalThis.fetch = async (url, o = {}) => {
    reqs.push({ url: String(url), method: o.method, key: o.headers?.['Idempotency-Key'], body: o.body ? JSON.parse(o.body) : undefined });
    return new Response(JSON.stringify({}), { status: 201 });
  };
  await buyDesign('L1', 'k-buy');
  await applyLicense('C1', { vehicleAssetId: 'V1', activate: false }, 'k-apply');
  await sellDesign({ customizationId: 'P1', price: 300 }, 'k-sell');
  const [buy, apply, sell] = reqs.filter((r) => r.method === 'POST' && r.key);
  assert.match(buy.url, /\/design-listings\/L1\/purchase$/); assert.equal(buy.key, 'k-buy'); assert.equal(buy.body, undefined);
  assert.match(apply.url, /\/design-licenses\/C1\/apply$/); assert.deepEqual(apply.body, { vehicleAssetId: 'V1', activate: false });
  assert.deepEqual(sell.body, { customizationId: 'P1', price: 300 });
});

async function artFixture() {
  const base = await template(), t = chassisTemplateFor('OPEN', base);
  const doc = { ...defaultCustomization(VEHICLE), decals: [{ ref: { kind: 'stock', stockId: 'star-01' }, side: 'left', x: 0.5, y: 0.66, scale: 0.1, rotation: 0, flipX: false, opacity: 1 }] };
  const sides = compositeBoth(t, doc);
  const png = { l: await encodePng({ width: t.size.width, height: t.size.height, data: sides.left }), r: await encodePng({ width: t.size.width, height: t.size.height, data: sides.right }) };
  return { base, t, png, hash: { l: await rawRgbaSha256(sides.left), r: await rawRgbaSha256(sides.right) } };
}

test('sticker art is fetched once per content hash: re-signed URLs (reconnect, late join) do not download again; a failed or expired URL is retried', async () => {
  clearArtCache();
  const { t, png, hash } = await artFixture();
  const asked = [];
  let expired = true;
  const load = async (url) => { asked.push(url); if (url.includes('old') && expired) throw new Error('403 expired'); return png.l; };
  await assert.rejects(artImage({ url: 'https://s/old-l', hash: hash.l }, t.size, load));
  const a = await artImage({ url: 'https://s/new-l?sig=1', hash: hash.l }, t.size, load);
  const b = await artImage({ url: 'https://s/new-l?sig=2', hash: hash.l }, t.size, load);
  assert.equal(a, b);
  assert.deepEqual(asked, ['https://s/old-l', 'https://s/new-l?sig=1']);
  expired = false;
});

test('remote car: a late (lower seq) look is dropped, a newer one applies; reconnect with the same look keeps the body and does not refetch', async () => {
  clearArtCache();
  const { base, png, hash } = await artFixture();
  const asked = [];
  const art = { template: async () => base, load: async (url) => { asked.push(url); return png[url.includes('-l') ? 'l' : 'r']; } };
  const card = (seq, color, sig = 1) => ({ vehicleAssetId: 'v1', glb: null, seq, tpl: { bodyClass: 'OPEN', grade: 'COMMON',
    look: { b: color, s: '#FFFFFF', f: 'matte', k: `p@${color}`, art: { l: { u: `https://s/a-l?${sig}`, h: hash.l }, r: { u: `https://s/a-r?${sig}`, h: hash.r } } } } });
  const car = new RemoteCar(new THREE.Scene(), new ModelCache(() => Promise.reject(new Error('no glb'))), art);
  car.setVehicle(card(10, '#2266CC'));
  assert.equal(await car.artReady, true);
  const first = car.body;
  assert.equal(car.setVehicle(card(9, '#FF0000')), false, 'older message after a newer one is ignored');
  assert.equal(car.body, first);
  car.setVehicle(card(11, '#2266CC', 2)); // 다시 접속: 같은 모습 · 새 서명 주소
  assert.equal(car.body, first, 'same look → same body');
  car.setVehicle(card(12, '#00AA44', 3)); // 디자인을 바꿈 (같은 스티커 그림)
  assert.equal(await car.artReady, true);
  assert.notEqual(car.body, first);
  assert.equal(asked.length, 2, 'the two sticker images were downloaded once in total');
  // 순서 번호 없는 예전 서버 메시지도 그대로 받는다
  car.setVehicle({ vehicleAssetId: 'v2', glb: null, tpl: { bodyClass: 'SUV', grade: 'COMMON' } });
  assert.equal(car.body.userData.chassis.bodyClass, 'SUV');
  car.dispose();
});
