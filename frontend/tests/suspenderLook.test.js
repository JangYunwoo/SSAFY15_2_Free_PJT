import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, HAT_FIT, PNG_SIZE } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, wearPatch } = await import('../src/data/customization.js');

const look = (patch) => ({ ...defaultLook(), gender: 'f', hairStyle: 'bob', ...patch });
// 참고 사진 두 코디 (보터햇 · 동그란 안경 · 블랙 메리제인은 기존 아이템을 같이 씀)
const LOOKS = {
  gray: { hat: 'cap_newsboy_mustard', top: 'shirt_suspender_gray', bottom: 'skirt_check_gray', stocking: 'tights_gray', shoes: 'shoes_moccasin_camel' },
  navy: { hat: 'boater_brown', faceAcc: 'glasses_round', top: 'shirt_suspender_navy', bottom: 'skirt_long_navy', shoes: 'shoes_black_mary' },
};
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };

test('새 아이템 7종 · 부위 · 개별 판매 · 그림 PNG 는 public/textures 에 1024×1024 (투명 배경 RGBA)', () => {
  const want = { shirt_suspender_gray: 'top', shirt_suspender_navy: 'top', skirt_check_gray: 'bottom', skirt_long_navy: 'bottom', cap_newsboy_mustard: 'hat', tights_gray: 'stocking', shoes_moccasin_camel: 'shoes' };
  for (const [id, slot] of Object.entries(want)) {
    const it = CUSTOM_ITEMS[id];
    assert.equal(it?.slot, slot, id);
    assert.ok(it.price > 0 && !it.reward, id);
    if (!it.png) continue;
    const file = new URL(`../public/textures/${it.png}.png`, import.meta.url);
    assert.ok(existsSync(file), it.png);
    assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6], `${it.png}: 1024×1024 RGBA`);
  }
  for (const id of ['boater_brown', 'glasses_round', 'shoes_black_mary']) assert.ok(CUSTOM_ITEMS[id], `${id}: 기존 아이템 재사용`);
  assert.equal(CUSTOM_ITEMS.skirt_check_gray.style, CUSTOM_ITEMS.skirt_check_beige.style, '체크 스커트는 기존 모양');
  assert.equal(CUSTOM_ITEMS.cap_newsboy_mustard.style, 'beret', '뉴스보이 캡은 베레모 모양 + 챙');
  assert.equal(CUSTOM_ITEMS.tights_gray.style, CUSTOM_ITEMS.stocking_red.style, '타이츠는 기존 모양');
});

test('셔츠는 상의 · 다른 부위와 같이 입고 따로 벗음', () => {
  assert.deepEqual(wearPatch('top', 'shirt_suspender_gray'), { top: 'shirt_suspender_gray', onepiece: 'none' });
  assert.deepEqual(wearPatch('stocking', 'tights_gray'), { stocking: 'tights_gray' });
});

test('입으면 부위마다 메시 · 셔츠 밑단이 스커트 허리를 덮음 · 롱스커트는 무릎 아래 발목 위 · 치마는 맨다리', () => {
  for (const [name, outfit] of Object.entries(LOOKS)) {
    const av = new Avatar(look(outfit));
    const parts = new Set(av.meshes.map((m) => m.userData.part));
    for (const p of Object.keys(outfit)) assert.ok(parts.has(p), `${name}: ${p}`);
    av.root.updateMatrixWorld(true);
    const box = (part) => { const b = new THREE.Box3(); for (const m of av.meshes) if (m.userData.part === part && m.parent === av.joints.body) b.expandByObject(m); return b; };
    const shirt = box('top'), skirt = box('bottom'), knee = av.joints.kneeL.getWorldPosition(new THREE.Vector3()).y;
    assert.ok(shirt.min.y < skirt.max.y - 0.05, `${name}: 셔츠 밑단이 스커트 허리 아래까지`);
    assert.ok(!av.meshes.some((m) => m.userData.part === 'bottom' && [av.joints.legL, av.joints.kneeL].includes(m.parent)), `${name}: 바지 다리 없음`);
    if (name === 'navy') assert.ok(skirt.min.y < knee && skirt.min.y > 0.04, '롱스커트 기장');
  }
});

test('뉴스보이 캡은 모자 규칙으로 머리카락을 모자 속으로', () => {
  assert.ok(HAT_FIT.beret);
  const hair = (hat) => new Avatar(look({ hat })).meshes.find((m) => m.userData.hairPaint).geometry;
  assert.notEqual(hair('cap_newsboy_mustard'), hair('none'));
});
