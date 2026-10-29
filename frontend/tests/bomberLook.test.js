import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, HAT_FIT, PNG_SIZE } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, WEAR_SLOTS, BARE, wearPatch } = await import('../src/data/customization.js');

const look = (patch) => ({ ...defaultLook(), gender: 'm', hairStyle: 'short', ...patch });
// 참고 사진 두 코디 (동그란 안경은 기존 아이템)
const LOOKS = {
  khaki: { hat: 'beanie_black', faceAcc: 'glasses_round', outer: 'bomber_khaki', top: 'knit_cable_red', bottom: 'shorts_cargo_brown', socks: 'socks_line_color', shoes: 'shoes_hightop_khaki' },
  green: { hat: 'cap_green', faceDeco: 'bandage_both', outer: 'bomber_green', top: 'knit_cable_red', bottom: 'jeans_ripped_charcoal', shoes: 'shoes_low_gray' },
};
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };

test('새 아이템 14종 · 부위 · 개별 판매 · 그림 PNG 는 public/textures 에 1024×1024 RGBA (투명 배경)', () => {
  const want = { bomber_khaki: 'outer', bomber_green: 'outer', knit_cable_red: 'top', shorts_cargo_brown: 'bottom', jeans_ripped_charcoal: 'bottom', beanie_black: 'hat', cap_green: 'hat',
    socks_line_color: 'socks', shoes_hightop_khaki: 'shoes', shoes_low_gray: 'shoes', bandage_nose: 'faceDeco', bandage_cheek: 'faceDeco', bandage_both: 'faceDeco' };
  for (const [id, slot] of Object.entries(want)) {
    const it = CUSTOM_ITEMS[id];
    assert.equal(it?.slot, slot, id);
    assert.ok(it.price > 0 && !it.reward && it.png, id);
    const file = new URL(`../public/textures/${it.png}.png`, import.meta.url);
    assert.ok(existsSync(file), it.png);
    assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6], `${it.png}: 1024×1024 RGBA`);
  }
  // 기존 모양 재사용 (색 · 그림만 새로)
  assert.equal(CUSTOM_ITEMS.shorts_cargo_brown.style, CUSTOM_ITEMS.bermuda_cargo_khaki.style);
  assert.equal(CUSTOM_ITEMS.shoes_hightop_khaki.style, CUSTOM_ITEMS.shoes_hightop_yellow.style);
  assert.equal(CUSTOM_ITEMS.shoes_low_gray.style, CUSTOM_ITEMS.shoes_sneaker_white.style);
  assert.ok(CUSTOM_ITEMS.glasses_round);
});

test('얼굴 꾸밈 새 부위: 얼굴 소품 (안경) 과 따로 · 같이 붙임 · 벗으면 none · 동물도', () => {
  assert.ok(WEAR_SLOTS.some(([s]) => s === 'faceDeco'));
  assert.equal(BARE.faceDeco, 'none');
  assert.deepEqual(wearPatch('faceDeco', 'bandage_nose'), { faceDeco: 'bandage_nose' });
  const av = new Avatar(look({ faceAcc: 'glasses_round', faceDeco: 'bandage_both' }));
  const parts = new Set(av.meshes.map((m) => m.userData.part));
  assert.ok(parts.has('faceAcc') && parts.has('faceDeco'));
  const deco = av.meshes.find((m) => m.userData.part === 'faceDeco');
  assert.equal(deco.parent, av.joints.head, '얼굴 위 (머리 관절)');
  assert.ok(new Avatar({ ...look({ faceDeco: 'bandage_nose' }), type: 'cat' }).meshes.some((m) => m.userData.part === 'faceDeco'), '동물도 얼굴 앞에');
});

test('봄버 (아우터) 를 열고 니트 (상의) 가 앞섶 사이로 · 다른 부위와 같이 입음 · 진 밑단은 운동화 목을 덮음', () => {
  assert.deepEqual(wearPatch('outer', 'bomber_green'), { outer: 'bomber_green' });
  for (const [name, outfit] of Object.entries(LOOKS)) {
    const av = new Avatar(look(outfit));
    const parts = new Set(av.meshes.map((m) => m.userData.part));
    for (const p of Object.keys(outfit)) assert.ok(parts.has(p), `${name}: ${p}`);
  }
  const av = new Avatar(look(LOOKS.green));
  av.root.updateMatrixWorld(true);
  const box = (part, joint) => { const b = new THREE.Box3(); for (const m of av.meshes) if (m.userData.part === part && m.parent === joint) b.expandByObject(m); return b; };
  const jeans = box('bottom', av.joints.kneeL), shoe = box('shoes', av.joints.kneeL);
  assert.ok(jeans.min.y < shoe.max.y, '진 밑단이 운동화 목 아래까지');
});

test('비니 · 볼캡은 모자 규칙으로 머리카락을 모자 속으로', () => {
  assert.ok(HAT_FIT.knitbeanie && HAT_FIT.cap);
  const hair = (hat) => new Avatar(look({ hat })).meshes.find((m) => m.userData.hairPaint).geometry;
  const bare = hair('none');
  for (const hat of ['beanie_black', 'cap_green']) assert.notEqual(hair(hat), bare, hat);
});
