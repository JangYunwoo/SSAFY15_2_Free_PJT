import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, outfitOf, drawPortrait, HAT_FIT } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, wearPatch } = await import('../src/data/customization.js');

const look = (patch) => ({ ...defaultLook(), gender: 'f', hairStyle: 'long', ...patch });
// 참고 사진 1~6번 코디 (세트 상품은 없음 · 아이템은 하나씩 따로 사서 자유롭게 섞어 입음)
const LOOKS = {
  princess: ['tiara_gold', 'dress_princess_mauve', 'shoes_white_mary'], country: ['boater_straw_red', 'dress_country_dirndl', 'socks_white', 'shoes_red_mary'],
  blueApron: ['ribbonband_black', 'dress_blue_pinafore', 'bag_clock', 'socks_stripe_knee', 'shoes_black_mary'], redRibbon: ['ribbonband_red', 'dress_red_ribbon', 'socks_white', 'shoes_red_mary'],
  midnightDot: ['hairpin_flower_pearl', 'dress_midnight_dot', 'shoes_white_mary'], brownClassic: ['boater_brown', 'dress_brown_classic', 'shoes_brown_loafer'],
};
const STORY = Object.keys(LOOKS);
const setOf = (id) => ({ items: LOOKS[id] });
const wearSet = (id) => Object.fromEntries(LOOKS[id].map((it) => [CUSTOM_ITEMS[it].slot, it]));

test('동화풍 코디 6벌: 코디마다 머리 장식 · 원피스 · 신발 (+ 양말 · 가방) · 겹치는 아이템은 하나로 같이 씀 · 옷가게에 세트 상품은 없음', async () => {
  const want = {
    princess: ['hat', 'onepiece', 'shoes'], country: ['hat', 'onepiece', 'socks', 'shoes'], blueApron: ['hat', 'onepiece', 'bag', 'socks', 'shoes'],
    redRibbon: ['hat', 'onepiece', 'socks', 'shoes'], midnightDot: ['hat', 'onepiece', 'shoes'], brownClassic: ['hat', 'onepiece', 'shoes'],
  };
  for (const id of STORY) assert.deepEqual(LOOKS[id].map((it) => CUSTOM_ITEMS[it]?.slot), want[id], id);
  for (const it of Object.values(LOOKS).flat()) assert.ok(CUSTOM_ITEMS[it].price > 0 && !CUSTOM_ITEMS[it].reward, it);
  const used = (item) => STORY.filter((id) => LOOKS[id].includes(item));
  assert.deepEqual(used('shoes_white_mary'), ['princess', 'midnightDot']);
  assert.deepEqual(used('socks_white'), ['country', 'redRibbon']);
  assert.deepEqual(used('shoes_red_mary'), ['country', 'redRibbon']);
  const catalog = (await import('../../shared/customization.json', { with: { type: 'json' } })).default;
  assert.equal(catalog.sets, undefined);
});

test('코디 아이템은 따로 입고 벗고 다른 코디와 섞어 입음 · 원피스는 상의 · 하의를 벗김', () => {
  for (const id of STORY) {
    const dress = setOf(id).items.find((it) => CUSTOM_ITEMS[it].slot === 'onepiece');
    assert.deepEqual(wearPatch('onepiece', dress), { onepiece: dress, top: 'tee', bottom: 'pants' });
  }
  const mixed = outfitOf(look({ ...wearSet('brownClassic'), shoes: 'shoes_red_mary', bag: 'bag_clock', socks: 'socks_stripe_knee' }));
  assert.deepEqual([mixed.onepiece.id, mixed.shoes.id, mixed.bag.id, mixed.socks.id, mixed.top], ['dress_brown_classic', 'shoes_red_mary', 'bag_clock', 'socks_stripe_knee', null]);
});

test('코디를 입으면 부위마다 메시 · 원피스는 맨다리 · 치마 밑단은 무릎 위', () => {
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
