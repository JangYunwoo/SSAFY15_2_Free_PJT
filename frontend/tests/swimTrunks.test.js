import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, outfitOf, PNG_SIZE } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, SWIM_TAB, tabItems, tabSlot, wearableBy, swimReady, pickSwimsuit, swimBackOf, swimRestoreSteps } = await import('../src/data/customization.js');
const { swimPlan, loadSwimMemo, saveSwimMemo } = await import('../src/game/swimWear.js');
const { GANGWON_POOL, POOL_DEPTH, poolSink, inPoolWater, inPoolEdge, nearPool, poolEntrySpot } = await import('../src/game/gangwonPool.js');
const { clearOfColliders } = await import('../src/game/collision.js');

const TRUNKS = ['swim_trunks_stripe_navy', 'swim_trunks_palm_teal', 'swim_trunks_hibiscus_coral', 'swim_trunks_sideline_red',
  'swim_trunks_gingham_mint', 'swim_trunks_duck_yellow', 'swim_trunks_wave_blue', 'swim_trunks_sunset'];
const DRESSES = ['swim_gingham_tail_green', 'swim_dot_bunny_tail_black', 'swim_sailor_duck_tail_blue'];
const man = (patch) => ({ ...defaultLook(), gender: 'm', ...patch });
const woman = (patch) => ({ ...defaultLook(), gender: 'f', hairStyle: 'bob', ...patch });
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };

test('남자 수영 반바지 8종: 하의 부위 · 수영복 · 2000냥 · 남자만 · 그림 PNG 1024×1024 RGBA', () => {
  for (const id of TRUNKS) {
    const it = CUSTOM_ITEMS[id];
    assert.deepEqual([it?.slot, it?.kind, it?.category, it?.style, it?.price, it?.gender], ['bottom', 'bottom', 'swim', 'swimtrunks', 2000, 'm'], id);
    assert.ok(it.png && !it.reward, id);
    const file = new URL(`../public/textures/${it.png}.png`, import.meta.url);
    assert.ok(existsSync(file), it.png);
    assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6], it.png);
  }
});

test('수영복 칸: 남자는 수영 반바지만 · 여자는 크롭 수영복만 · 벗는 부위는 남자 하의 · 여자 한벌옷 · 하의 칸에는 안 섞임', () => {
  assert.deepEqual(tabItems(SWIM_TAB, 'm').map((it) => it.id).sort(), [...TRUNKS].sort());
  assert.deepEqual(tabItems(SWIM_TAB, 'f').map((it) => it.id).sort(), [...DRESSES].sort());
  assert.equal(tabSlot(SWIM_TAB, 'm'), 'bottom');
  assert.equal(tabSlot(SWIM_TAB, 'f'), 'onepiece');
  assert.ok(!tabItems('bottom', 'm').some((it) => it.category === 'swim'));
  assert.ok(tabItems('bottom', 'f').some((it) => it.id === 'jeans_light'), '성별이 없는 옷은 누구나');
  assert.equal(wearableBy(CUSTOM_ITEMS.swim_trunks_sunset, 'f'), false);
  assert.equal(wearableBy(CUSTOM_ITEMS.swim_gingham_tail_green, 'm'), false);
  assert.equal(wearableBy(CUSTOM_ITEMS.jeans_light, 'm'), true);
});

test('수영 반바지: 기본 티(= 상의 안 입음) 면 맨 상체 · 다른 상의를 입으면 그대로 · 짧은 무늬 반바지 메시', () => {
  assert.equal(outfitOf(man({ bottom: 'swim_trunks_palm_teal' })).top.style, 'bare');
  assert.equal(outfitOf(man({ top: 'hoodie_yellow', bottom: 'swim_trunks_palm_teal' })).top.style, 'hoodie');
  assert.equal(outfitOf(man({ bottom: 'jeans_light' })).top.style, 'tee', '다른 하의는 기본 티 그대로');
  const av = new Avatar(man({ bottom: 'swim_trunks_wave_blue' }));
  assert.ok(av.meshes.some((m) => m.userData.part === 'bottom'), '반바지 메시');
});

test('수영장에 들어갈 수 있는 차림: 크롭 수영복 · 수영 반바지 (수영 반바지 위에 한벌옷이면 안 됨) · 일상복은 안 됨', () => {
  assert.equal(swimReady(woman({ onepiece: 'swim_dot_bunny_tail_black' })), true);
  assert.equal(swimReady(man({ bottom: 'swim_trunks_sunset' })), true);
  assert.equal(swimReady(man({ bottom: 'swim_trunks_sunset', onepiece: 'dress_pink' })), false);
  assert.equal(swimReady(man({ bottom: 'jeans_light' })), false);
  assert.equal(swimReady(woman({ onepiece: 'dress_pink' })), false);
});

test('갈아입을 수영복: 고른 수영복 → 없으면 가진 것 중 새것 · 내 성별 것만', () => {
  const inv = { swim_trunks_palm_teal: 1, swim_trunks_sunset: 1, swim_gingham_tail_green: 1 };
  assert.equal(pickSwimsuit(inv, 'm', 'swim_trunks_palm_teal'), 'swim_trunks_palm_teal');
  assert.equal(pickSwimsuit(inv, 'm', 'swim_trunks_wave_blue'), 'swim_trunks_sunset', '안 가진 수영복을 골랐으면 가진 것 중');
  assert.equal(pickSwimsuit(inv, 'm', 'swim_gingham_tail_green'), 'swim_trunks_sunset', '다른 성별 수영복은 건너뜀');
  assert.equal(pickSwimsuit(inv, 'f'), 'swim_gingham_tail_green');
  assert.equal(pickSwimsuit({ jeans_light: 1 }, 'm'), null);
});

test('갈아입기 계획: 수영복이 없으면 막음 · 있으면 한 부위만 입고 전 옷을 기억 · 되돌리기는 기억한 옷 그대로', () => {
  const m = man({ top: 'hoodie_yellow', bottom: 'jeans_light' });
  assert.equal(swimPlan(m, {}, {}, 'swim').action, 'need');
  const wear = swimPlan(m, { swim_trunks_duck_yellow: 1 }, {}, 'swim');
  assert.deepEqual([wear.action, wear.steps, wear.back], ['wear', [['bottom', 'swim_trunks_duck_yellow']], { bottom: 'jeans_light', onepiece: 'none' }]);
  assert.equal(swimPlan(man({ bottom: 'swim_trunks_duck_yellow' }), {}, {}, 'swim').action, 'none', '이미 수영복');
  // 되돌리기: 수영 반바지는 하의만 · 크롭 수영복은 상의 → 하의 · 원래 한벌옷이었으면 한벌옷 하나
  assert.deepEqual(swimPlan(man({ bottom: 'swim_trunks_duck_yellow' }), {}, { back: wear.back }, 'back').steps, [['bottom', 'jeans_light']]);
  const w = woman({ top: 'hoodie_yellow', bottom: 'skirt_h_black' });
  const back = swimBackOf(w, 'swim_dot_bunny_tail_black');
  assert.deepEqual(back, { top: 'hoodie_yellow', bottom: 'skirt_h_black', onepiece: 'none' });
  assert.deepEqual(swimRestoreSteps(back), [['top', 'hoodie_yellow'], ['bottom', 'skirt_h_black']]);
  assert.deepEqual(swimRestoreSteps(swimBackOf(woman({ onepiece: 'dress_pink' }), 'swim_dot_bunny_tail_black')), [['onepiece', 'dress_pink']]);
  assert.equal(swimPlan(man({ bottom: 'swim_trunks_duck_yellow' }), {}, {}, 'back').action, 'unknown', '전 옷을 모르면 옷장으로');
  assert.equal(swimPlan(m, {}, { back }, 'back').action, 'none', '수영복이 아니면 되돌릴 것 없음');
});

test('기억: 주민마다 따로 · 저장소가 없거나 깨져도 빈 기억', () => {
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  saveSwimMemo('p1', { preferred: 'swim_trunks_sunset', auto: true }, storage);
  assert.deepEqual(loadSwimMemo('p1', storage), { preferred: 'swim_trunks_sunset', auto: true });
  assert.deepEqual(loadSwimMemo('p2', storage), {});
  store.set('seoulisland.swim.p3', '{broken');
  assert.deepEqual(loadSwimMemo('p3', storage), {});
  assert.deepEqual(loadSwimMemo('p1', null), {});
});

test('수영장 물: 가운데는 POOL_DEPTH 만큼 잠기고 가장자리에서 서서히 · 물 밖은 그대로 · 들어갈 자리는 물 안쪽', () => {
  const { x: cx, z: cz, water: w } = GANGWON_POOL, mx = cx - w.dz;
  assert.equal(poolSink(mx, cz), -POOL_DEPTH);
  assert.equal(poolSink(mx + w.hd + 1, cz), 0);
  const edge = poolSink(mx + w.hd - 0.2, cz);
  assert.ok(edge < 0 && edge > -POOL_DEPTH, '가장자리는 덜 잠김');
  assert.ok(inPoolEdge(mx + w.hd + 0.1, cz) && !inPoolWater(mx + w.hd + 0.1, cz), '테두리 안쪽 절반');
  assert.ok(nearPool(cx, cz) && !nearPool(cx + 30, cz));
  for (const [x, z] of [[mx - w.hd - 0.8, cz], [mx, cz + w.hw + 0.8], [mx + w.hd + 0.8, cz - 2]]) {
    const to = poolEntrySpot(x, z);
    assert.ok(inPoolWater(to.x, to.z) && poolSink(to.x, to.z) === -POOL_DEPTH, `${x}, ${z}`);
  }
});

test('물 둘레 충돌: 수영복 입은 주민(swimmer)만 지나감 · 차는 막힘 · 다른 충돌체는 그대로', () => {
  const pool = { type: 'r', x0: 0, x1: 4, z0: 0, z1: 4, pool: true }, wall = { type: 'c', x: 10, z: 10, r: 1 };
  const cgrid = new Map([[0, [pool]], [2002, [wall]]]);
  assert.equal(clearOfColliders(cgrid, 2, 2, 0.3), false);
  assert.equal(clearOfColliders(cgrid, 2, 2, 0.3, false, false, true), true);
  assert.equal(clearOfColliders(cgrid, 2, 2, 0.3, false, true, true), false, '차');
  assert.equal(clearOfColliders(cgrid, 10, 10, 0.3, false, false, true), false, '벽');
});

test('수영장 · 탈의실 · 온탕 E: 물가는 pool · 카바나 커튼 앞 changing · 온탕은 spa (아직 준비 중)', () => {
  const src = (f) => readFileSync(new URL(`../src/game/${f}`, import.meta.url), 'utf8');
  assert.match(src('gangwonPool.js'), /kind: 'pool'/);
  assert.match(src('gangwonPool.js'), /world\.swimSink = poolSink/, '걷는 높이에 물 깊이를 더함');
  assert.match(src('gangwonBeach.js'), /label: '👙 탈의실에서 갈아입기', kind: 'changing'/);
  assert.match(src('gangwonSpa.js'), /kind: 'spa'/);
  const engine = src('engine.js');
  for (const kind of ['pool', 'spa', 'changing']) assert.match(engine, new RegExp(`nearest\\.kind === '${kind}'`), kind);
});
