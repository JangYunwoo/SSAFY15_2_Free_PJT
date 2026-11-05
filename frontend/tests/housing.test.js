import test from 'node:test';
import assert from 'node:assert/strict';
const { Housing, isDecoratableHome } = await import('../src/game/housing.js');

const fail = (status, code, message = code, details) => Object.assign(new Error(message), { status, code, details });

// 서버처럼 행동하는 가짜 API: 배치 버전을 검사하고 마지막 저장만 남김
function fakeApi() {
  const s = { calls: [], version: 0, items: [], presence: null, keys: [], furnitureKeys: [], allowance: { darkwood_wardrobe: 1, birch_stump_stool: 2 } };
  s.api = {
    parcels: async () => ({ items: [{ parcelId: 'p1', price: 1500, status: 'AVAILABLE' }] }),
    mine: async () => ({ items: [] }),
    purchase: async (parcelId, key) => { s.keys.push(key); return s.purchaseResult(parcelId, key); },
    purchaseFurniture: async (itemId, key) => { s.furnitureKeys.push(key); return s.furniturePurchaseResult(itemId, key); },
    enter: async (spaceId, returnPosition) => {
      s.calls.push(['enter', spaceId, returnPosition]);
      s.presence ||= { spaceId, returnPosition };
      return { spaceId, name: '종로 한옥 101호', layoutVersion: s.version, furnitureAllowance: s.allowance, items: s.items };
    },
    exit: async (spaceId) => { s.calls.push(['exit', spaceId]); const back = s.presence?.returnPosition; s.presence = null; return { returnPosition: back }; },
    presence: async () => s.presence,
    placements: async () => ({ layoutVersion: s.version, furnitureAllowance: s.allowance, items: s.items }),
    saveLayout: async (spaceId, version, items) => {
      s.calls.push(['save', version, items.length]);
      await new Promise((r) => setTimeout(r, 5));
      if (s.reject) throw s.reject;
      if (version !== s.version) throw fail(409, 'STALE_VERSION');
      s.version++; s.items = items;
      return { layoutVersion: s.version, items };
    },
  };
  return s;
}

test('furniture purchase retries with one key and updates the active home allowance', async () => {
  const s = fakeApi(), h = new Housing(s.api);
  await h.enter('sp1', { x: 0, z: 0, ry: 0 });
  let calls = 0;
  s.furniturePurchaseResult = (itemId) => {
    if (++calls === 1) throw fail(0, 'NETWORK', '연결 실패');
    s.allowance = { ...s.allowance, [itemId]: 1 };
    return { itemId, quantity: 1, price: 120, coinBalance: 880 };
  };
  assert.equal((await h.buyFurniture('cream_sofa')).ok, false);
  const bought = await h.buyFurniture('cream_sofa');
  assert.equal(bought.ok, true);
  assert.equal(h.allowance('cream_sofa'), 1);
  assert.equal(bought.coinBalance, 880);
  assert.equal(s.furnitureKeys[0], s.furnitureKeys[1]);
  s.furniturePurchaseResult = () => { throw fail(422, 'INSUFFICIENT_COIN', '냥이 모자랍니다.', { coinBalance: 5 }); };
  assert.equal((await h.buyFurniture('cream_sofa')).coinBalance, 5);
  assert.notEqual(s.furnitureKeys[1], s.furnitureKeys[2]);
});

test('purchase retries reuse the idempotency key only for unanswered requests', async () => {
  const s = fakeApi(), h = new Housing(s.api);
  let n = 0;
  s.purchaseResult = () => { n++; if (n === 1) throw fail(0, 'NETWORK', '연결 실패'); return { coinBalance: 0, spaceId: 'sp1' }; };
  assert.equal((await h.buy('p1')).ok, false);
  assert.equal((await h.buy('p1')).ok, true);
  assert.equal(s.keys[0], s.keys[1]); // 응답을 못 받은 같은 구매는 같은 키 → 두 번 빠지지 않음

  s.purchaseResult = () => { throw fail(422, 'INSUFFICIENT_COIN', 'x', { coinBalance: 10 }); };
  const poor = await h.buy('p1');
  assert.deepEqual([poor.ok, poor.message, poor.coinBalance], [false, '냥이 모자라요', 10]);
  s.purchaseResult = () => { throw fail(409, 'PARCEL_SOLD'); };
  assert.equal((await h.buy('p1')).message, '다른 주민이 먼저 산 집이에요');
  assert.notEqual(s.keys[2], s.keys[3]); // 서버가 답한 거절 뒤에는 새 키
});

test('enter, save in order, exit back to the world position', async () => {
  const s = fakeApi(), h = new Housing(s.api);
  const back = { x: 12.5, z: -30, ry: 1.2 };
  await h.enter('sp1', back);
  assert.equal(h.active, true);
  assert.equal(h.allowance('birch_stump_stool'), 2);
  assert.equal(h.allowance('white_toilet'), 0);

  // 빠르게 여러 번 바뀌어도 한 번에 하나씩, 마지막 배치가 남음
  h.save([{ itemId: 'darkwood_wardrobe', x: 0, z: 0, rot: 1, extra: 'drop' }]);
  h.save([{ itemId: 'darkwood_wardrobe', x: 1, z: 0, rot: 1 }]);
  await h.save([{ itemId: 'darkwood_wardrobe', x: 2, z: 0, rot: 1 }, { itemId: 'birch_stump_stool', x: 0, z: 1 }]);
  await h.flush();
  assert.deepEqual(s.items, [{ itemId: 'darkwood_wardrobe', x: 2, z: 0, rot: 1 }, { itemId: 'birch_stump_stool', x: 0, z: 1, rot: 0 }]);
  assert.ok(s.calls.filter((c) => c[0] === 'save').length <= 2);

  // 재접속: 서버가 공간을 기억
  const again = new Housing(s.api);
  assert.equal((await again.presence()).spaceId, 'sp1');
  const entered = await again.enter('sp1', { x: 0, z: 0, ry: 0 });
  assert.equal(entered.items.length, 2);

  assert.deepEqual(await again.exit(), back);
  assert.equal(again.active, false);
  assert.equal(await again.presence(), null);
});

test('rejected saves restore the server layout', async () => {
  const s = fakeApi(), h = new Housing(s.api);
  s.items = [{ itemId: 'darkwood_wardrobe', x: 0, z: 0, rot: 0 }]; s.version = 3;
  await h.enter('sp1', { x: 0, z: 0, ry: 0 });
  s.version = 4; // 다른 탭이 먼저 저장
  let restored = null;
  const rejected = await h.save([], (items, msg) => { restored = { items, msg }; });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.house.length, 1);
  assert.equal(restored.items.length, 1);
  assert.equal(restored.msg, 'STALE_VERSION');
  await h.save([]); // 다시 받은 버전으로는 저장됨
  assert.equal(s.items.length, 0);

  s.reject = fail(422, 'FURNITURE_NOT_OWNED');
  restored = null;
  await h.save([{ itemId: 'white_toilet', x: 0, z: 0, rot: 0 }], (items) => { restored = items; });
  assert.deepEqual(restored, []);
});

test('checked placement commits only after the server accepts it', async () => {
  const s = fakeApi(), h = new Housing(s.api);
  await h.enter('sp1', { x: 0, z: 0, ry: 0 });
  const item = { itemId: 'birch_stump_stool', x: 0, z: 0, rot: 0 };
  assert.equal((await h.saveChecked([item])).ok, true);
  assert.deepEqual(s.items, [item]);
  s.reject = fail(422, 'FURNITURE_NOT_OWNED', '배치 불가');
  assert.deepEqual(await h.saveChecked([]), { ok: false, message: '배치 불가', items: [item] });
  assert.deepEqual(s.items, [item]);
});

test('logout drops the space so a late reply never leaks into the next account', async () => {
  const s = fakeApi(), h = new Housing(s.api);
  const slow = s.api.enter;
  s.api.enter = async (...a) => { await new Promise((r) => setTimeout(r, 10)); return slow(...a); };
  const pending = h.enter('sp1', { x: 0, z: 0, ry: 0 });
  h.reset();
  await assert.rejects(pending, (e) => e.code === 'SESSION_CHANGED');
  assert.equal(h.active, false);
  await h.save([{ itemId: 'darkwood_wardrobe', x: 0, z: 0, rot: 0 }]);
  assert.equal(s.calls.filter((c) => c[0] === 'save').length, 0);
});

test('wallpaper and floor paint retry with one key and map server errors', async () => {
  const s = fakeApi(), calls = [];
  const h = new Housing(s.api, { wallet: async () => ({ coinBalance: 700 }) });
  let n = 0;
  s.api.paint = async (spaceId, part, { color, pattern }, key) => {
    calls.push([part, key, pattern]);
    if (++n === 1) throw fail(0, 'NETWORK', '연결 실패');
    if (color === '#BAD') throw fail(400, part === 'floor' ? 'INVALID_FLOOR' : 'INVALID_WALLPAPER');
    if (part === 'stairs' && pattern) throw fail(409, 'NO_STAIRS');
    return { spaceId, [part]: color, ...(pattern && { [`${part}Pattern`]: pattern }), price: 300, coinBalance: 700 };
  };
  assert.equal((await h.paint('sp1', 'wallpaper', '#3d4f7a')).ok, false);
  const ok = await h.paint('sp1', 'wallpaper', '#3d4f7a');
  assert.deepEqual([ok.ok, ok.wallpaper, ok.price, ok.fresh.coinBalance], [true, '#3d4f7a', 300, 700]);
  assert.equal(calls[0][1], calls[1][1]); // 응답을 못 받은 같은 벽지는 같은 키 → 두 번 빠지지 않음
  const floor = await h.paint('sp1', 'floor', '#7a5a3c');
  assert.deepEqual([floor.ok, floor.floor, calls[2][0]], [true, '#7a5a3c', 'floor']);
  assert.notEqual(calls[2][1], calls[1][1]); // 벽지 · 바닥은 다른 작업
  assert.equal((await h.paint('sp1', 'wallpaper', '#BAD')).message, '고를 수 없는 벽지 색이에요');
  assert.equal((await h.paint('sp1', 'floor', '#BAD')).message, '고를 수 없는 바닥 색이에요');
  // 무늬: 색 대신 pattern 을 보냄 · 색과 다른 작업 (다른 키)
  const tile = await h.paint('sp1', 'wallpaper', null, 'pink_tile');
  assert.deepEqual([tile.ok, tile.wallpaperPattern, calls.at(-1)[2]], [true, 'pink_tile', 'pink_tile']);
  assert.notEqual(calls.at(-1)[1], calls[1][1]);
  assert.equal((await h.paint('sp1', 'stairs', null, 'wood_light')).message, '계단은 2층집부터 꾸밀 수 있어요');
});

// 가구점 놓아 보기 · 홈데코가 같은 기준으로 내 집을 고름: 내 부동산 목록에는 텃밭 · 짓는 중인 땅 · 파는 중인 매물도 섞여 있음
//  (가구점은 예전에 spaceId 가 있는 첫 항목을 골라 텃밭이 먼저 오면 내 집을 못 불러왔음)
test('꾸밀 수 있는 내 집: 지어진 · 쓰는 중인 집만 (텃밭 · 짓는 중 · 파는 중 · 공간 없음 빼고)', () => {
  const home = { spaceId: 's1', status: 'ACTIVE', propertyClass: 'HOME', developmentStage: 'BUILT' };
  assert.equal(isDecoratableHome(home), true);
  assert.equal(isDecoratableHome({ ...home, developmentStage: undefined }), true); // 아파트 세대처럼 단계가 없는 집
  assert.equal(isDecoratableHome({ ...home, propertyClass: 'FARM' }), false);
  assert.equal(isDecoratableHome({ ...home, developmentStage: 'CONSTRUCTING' }), false);
  assert.equal(isDecoratableHome({ ...home, status: 'LISTED' }), false);
  assert.equal(isDecoratableHome({ ...home, spaceId: null }), false);
  const mine = [{ ...home, spaceId: 'farm', propertyClass: 'FARM' }, { ...home, spaceId: 'land', developmentStage: 'LAND' }, home];
  assert.deepEqual(mine.filter(isDecoratableHome).map((m) => m.spaceId), ['s1']);
});
