import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, outfitOf, drawPortrait, HAT_FIT } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, SETS, setCost, wearPatch } = await import('../src/data/customization.js');

const look = (patch) => ({ ...defaultLook(), gender: 'f', hairStyle: 'long', ...patch });
const STORY = ['set_princess', 'set_country', 'set_blue_apron', 'set_red_ribbon', 'set_midnight_dot', 'set_brown_classic'];
const setOf = (id) => SETS.find((s) => s.id === id);
const wearSet = (id) => Object.fromEntries(setOf(id).items.map((it) => [CUSTOM_ITEMS[it].slot, it]));

test('동화풍 6세트: 세트마다 머리 장식 · 원피스 · 신발 (+ 양말 · 가방) · 세트가는 정가보다 10% 안팎 싸게', () => {
  const want = {
    set_princess: ['hat', 'onepiece', 'shoes'], set_country: ['hat', 'onepiece', 'socks', 'shoes'], set_blue_apron: ['hat', 'onepiece', 'bag', 'socks', 'shoes'],
    set_red_ribbon: ['hat', 'onepiece', 'socks', 'shoes'], set_midnight_dot: ['hat', 'onepiece', 'shoes'], set_brown_classic: ['hat', 'onepiece', 'shoes'],
  };
  for (const id of STORY) {
    const set = setOf(id);
    assert.ok(set, id);
    assert.deepEqual(set.items.map((it) => CUSTOM_ITEMS[it]?.slot), want[id], id);
    const { full, price } = setCost(set);
    assert.equal(price, set.price);
    assert.ok(price < full && price >= full * 0.85, `${id}: ${price} / ${full}`);
  }
});

test('겹치는 아이템은 하나로 여러 세트가 같이 씀 (기존 흰 · 검정 메리제인도 재사용)', () => {
  const used = (item) => STORY.filter((id) => setOf(id).items.includes(item));
  assert.deepEqual(used('shoes_white_mary'), ['set_princess', 'set_midnight_dot']);
  assert.deepEqual(used('shoes_black_mary'), ['set_blue_apron']);
  assert.deepEqual(used('socks_white'), ['set_country', 'set_red_ribbon']);
  assert.deepEqual(used('shoes_red_mary'), ['set_country', 'set_red_ribbon']);
  // 흰 양말을 이미 가지면 레드 리본 세트는 그만큼 싸짐
  assert.ok(setCost(setOf('set_red_ribbon'), { socks_white: 1 }).price < setOf('set_red_ribbon').price);
});

test('세트 아이템은 따로 입고 벗고 다른 세트와 섞어 입음 · 원피스는 상의 · 하의를 벗김', () => {
  for (const id of STORY) {
    const dress = setOf(id).items.find((it) => CUSTOM_ITEMS[it].slot === 'onepiece');
    assert.deepEqual(wearPatch('onepiece', dress), { onepiece: dress, top: 'tee', bottom: 'pants' });
  }
  const mixed = outfitOf(look({ ...wearSet('set_brown_classic'), shoes: 'shoes_red_mary', bag: 'bag_clock', socks: 'socks_stripe_knee' }));
  assert.deepEqual([mixed.onepiece.id, mixed.shoes.id, mixed.bag.id, mixed.socks.id, mixed.top], ['dress_brown_classic', 'shoes_red_mary', 'bag_clock', 'socks_stripe_knee', null]);
});

test('세트를 입으면 부위마다 메시 · 원피스는 맨다리 · 치마 밑단은 무릎 위', () => {
  for (const id of STORY) {
    const av = new Avatar(look(wearSet(id)));
    const parts = new Set(av.meshes.map((m) => m.userData.part));
    for (const it of setOf(id).items) assert.ok(parts.has(CUSTOM_ITEMS[it].slot), `${id}: ${it}`);
    assert.ok(!av.meshes.some((m) => m.userData.part === 'onepiece' && [av.joints.legL, av.joints.kneeL].includes(m.parent)), `${id}: 바지 다리 없음`);
    av.root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    for (const m of av.meshes) if (m.userData.part === 'onepiece' && m.parent === av.joints.body) box.expandByObject(m);
    assert.ok(box.min.y > av.joints.kneeL.getWorldPosition(new THREE.Vector3()).y, `${id}: 무릎 위 기장`);
  }
});

test('보터햇은 머리카락을 모자 속으로 눌러 넣고 · 왕관 · 리본 헤어밴드 · 꽃 헤어핀은 머리카락을 그대로 둠', () => {
  assert.ok(HAT_FIT.boater, '보터햇은 기존 모자 규칙(HAT_FIT)');
  const hair = (hat) => new Avatar(look({ hat })).meshes.find((m) => m.userData.hairPaint).geometry;
  const bare = hair('none');
  assert.notEqual(hair('boater_straw_red'), bare);
  for (const hat of ['tiara_gold', 'ribbonband_black', 'hairpin_flower_pearl']) assert.equal(hair(hat), bare, hat);
  // 2D 초상화도 그림 (오류 없이)
  for (const hat of ['tiara_gold', 'boater_brown', 'ribbonband_red', 'hairpin_flower_pearl']) drawPortrait(look({ hat }), { width: 64, height: 64, getContext: () => ctx2d });
});

test('줄무늬 니삭스는 무릎 위까지 · 시계 크로스백은 가방 부위', () => {
  const av = new Avatar(look({ onepiece: 'dress_blue_pinafore', socks: 'socks_stripe_knee', bag: 'bag_clock' }));
  assert.ok(av.meshes.some((m) => m.userData.part === 'socks' && m.parent === av.joints.legL));
  assert.ok(av.meshes.filter((m) => m.userData.part === 'bag').length > 10);
});

test('동화풍 원피스 6벌은 그림을 입힘: 몸통 · 허리 주름치마 · 치마가 같은 그림 한 장 · 무늬 입체(레이스업 · 띠)는 그림이 대신', async () => {
  const { DRESS_PAINTERS } = await import('../src/game/dressPaint.js');
  for (const id of STORY) {
    const dress = setOf(id).items.find((it) => CUSTOM_ITEMS[it].slot === 'onepiece');
    assert.ok(DRESS_PAINTERS[CUSTOM_ITEMS[dress].paint], dress);
    const av = new Avatar(look({ onepiece: dress }));
    const painted = av.meshes.filter((m) => m.userData.part === 'onepiece' && m.material.map && m.parent === av.joints.body && m.geometry.attributes.uv);
    assert.ok(painted.length >= 3, `${dress}: ${painted.length}`);
    assert.equal(new Set(painted.map((m) => m.material)).size, 1, `${dress}: 그림 한 장`);
  }
});
