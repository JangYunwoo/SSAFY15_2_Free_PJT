import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location = { search: '' };
const forbidden = () => { throw new Error('localStorage must not be used'); };
globalThis.localStorage = { getItem: forbidden, setItem: forbidden, removeItem: forbidden };
const { market, onReviewed } = await import('../src/game/market.js');
const { marketApi } = await import('../src/api/marketApi.js');
const { prefs } = await import('../src/game/prefs.js');

// 가짜 서버 거래소
const ME = 'p-me', OTHER = 'p-other';
let server;
const reset = () => {
  server = { listings: [], designs: [], licenses: [], sales: [], listed: [] };
  prefs.replace({});
};
const at = '2026-10-20T00:00:00Z';
marketApi.listings = async () => server.listings;
marketApi.myDesigns = async () => server.designs;
marketApi.licenses = async () => server.licenses;
marketApi.sales = async () => server.sales;
marketApi.earnings = async () => ({ saleCount: server.sales.length, grossCoins: 300, earnedCoins: 285, platformFees: 15 });
marketApi.list = async (designVersionId, price) => {
  server.listed.push({ designVersionId, price });
  server.listings.push({ id: `l-${designVersionId}`, designVersionId, sellerPlayerId: ME.slice(1), price, listingVersion: 1, title: '내 티', creatorNickname: '나', templateId: 'top-v1', soldCount: 0, createdAt: at });
};

test('server listings, my designs and licenses become the shapes the shop screens read', async () => {
  reset();
  server.listings = [{ id: 'l1', designVersionId: 'v1', sellerPlayerId: OTHER.slice(1), price: 300, listingVersion: 2, title: '레몬 택시', creatorNickname: '모카', templateId: 'vehicle-l1-v1', soldCount: 3, createdAt: at }];
  server.licenses = [{ designVersionId: 'v1', title: '레몬 택시', templateId: 'vehicle-l1-v1', createdAt: at }];
  server.designs = [{ id: 'd2', title: '별 티', versions: [{ id: 'v2', templateId: 'top-v1', moderationStatus: 'PENDING_REVIEW', createdAt: at }] }];
  server.sales = [{ id: 's1', designVersionId: 'v9', title: '곰 의자', templateId: 'chair-v1', buyerNickname: '도토리', price: 300, creatorEarnings: 285, createdAt: at }];
  prefs.set('market.price.v2', 500);
  await market.refresh({ key: ME });

  const [car] = market.listings('car');
  assert.equal(car.name, '레몬 택시'); assert.equal(car.creatorName, '모카'); assert.equal(car.soldCount, 3);
  assert.equal(car.owned, true); assert.equal(market.canBuy({ key: ME }, car, 9999), '이미 산 작품이에요');
  assert.match(car.art, /\/design-versions\/v1\/preview$/);
  const [tee] = market.mine({ key: ME }, 'top');
  assert.equal(tee.review, 'pending'); assert.equal(tee.price, 500); assert.equal(tee.active, true);
  assert.equal(market.listings('top').length, 0, '검수 중인 작품은 상점에 안 나옴');
  const e = market.earnings();
  assert.equal(e.net, 285); assert.equal(e.sales[0].buyerName, '도토리'); assert.equal(e.sales[0].kind, 'furniture');
});

test('an approved design with a saved price is listed once, the saved price is cleared and the creator is told', async () => {
  reset();
  server.designs = [{ id: 'd2', title: '별 티', versions: [{ id: 'v2', templateId: 'top-v1', moderationStatus: 'PENDING_REVIEW', createdAt: at }] }];
  prefs.set('market.price.v2', 500);
  await market.refresh({ key: ME });
  const told = [];
  const off = onReviewed((l) => told.push(l.review));
  server.designs[0].versions[0].moderationStatus = 'APPROVED';
  await market.refresh();
  off();
  assert.deepEqual(server.listed, [{ designVersionId: 'v2', price: 500 }]);
  assert.equal(prefs.get('market.price.v2'), undefined);
  assert.deepEqual(told, ['approved']);
  const [tee] = market.mine({ key: ME }, 'top');
  assert.equal(tee.listingId, 'l-v2'); assert.equal(market.canBuy({ key: ME }, tee, 9999), '내가 만든 작품이에요');
});

test('a kept design stays mine without review or price, and can be put up for sale later', async () => {
  reset();
  const submitted = [];
  marketApi.submit = async (designId, versionId) => {
    submitted.push(versionId);
    server.designs.find((d) => d.id === designId).versions[0].moderationStatus = 'PENDING_REVIEW';
  };
  server.designs = [{ id: 'd3', title: '내 차', versions: [{ id: 'v3', templateId: 'vehicle-l1-v1', moderationStatus: 'DRAFT', createdAt: at }] }];
  await market.refresh({ key: ME });
  const [car] = market.mine({ key: ME }, 'car');
  assert.equal(car.review, 'kept'); assert.equal(car.active, false);
  assert.equal(market.usable(car), true); assert.equal(market.canSell(car), true);
  assert.equal(market.listings('car').length, 0, '소장한 작품은 상점에 안 나옴');

  await market.sell({ key: ME }, car.id, 700);
  assert.deepEqual(submitted, ['v3']);
  const sent = market.get(car.id);
  assert.equal(sent.review, 'pending'); assert.equal(sent.active, true); assert.equal(sent.price, 700);
  assert.equal(market.canSell(sent), false);
  await assert.rejects(market.sell({ key: ME }, car.id, 700));

  server.designs[0].versions[0].moderationStatus = 'APPROVED';
  await market.refresh();
  assert.deepEqual(server.listed, [{ designVersionId: 'v3', price: 700 }]);
});

test('an approved design whose sale was stopped goes back on sale without another review', async () => {
  reset();
  const submitted = [];
  marketApi.submit = async (designId, versionId) => { submitted.push(versionId); };
  server.designs = [{ id: 'd4', title: '곰 의자', versions: [{ id: 'v4', templateId: 'chair-v1', moderationStatus: 'APPROVED', createdAt: at }] }];
  await market.refresh({ key: ME });
  const [chair] = market.mine({ key: ME }, 'furniture');
  assert.equal(chair.review, 'approved'); assert.equal(chair.active, false);
  assert.equal(market.usable(chair), false, '가구 놓기는 아직');
  await market.sell({ key: ME }, chair.id, 400);
  assert.deepEqual(submitted, []);
  assert.deepEqual(server.listed, [{ designVersionId: 'v4', price: 400 }]);
});

test('a kept car made by AI 3D is linked to my saved car and named in the garage', async () => {
  reset();
  server.designs = [{ id: 'd5', title: '분홍 붕붕', versions: [{ id: 'v5', templateId: 'vehicle-l1-v1', moderationStatus: 'DRAFT', createdAt: at }] }];
  await market.refresh({ key: ME });
  const [car] = market.mine({ key: ME }, 'car');
  assert.equal(market.carAsset(car), null);
  market.linkCar(car.versionId, 'asset-1');
  assert.equal(market.carAsset(car), 'asset-1');
  assert.equal(market.carName('asset-1'), '분홍 붕붕');
  assert.equal(market.carName('asset-2'), null);
});

test('guests see an empty, locked market', async () => {
  reset();
  await market.refresh(null);
  assert.equal(market.online(), false);
  assert.equal(market.listings('car').length, 0);
});
