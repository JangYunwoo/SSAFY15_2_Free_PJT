import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, outfitOf, drawPortrait, HAT_FIT } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, wearPatch } = await import('../src/data/customization.js');
const { GARMENT_PAINTERS } = await import('../src/game/garmentPaint.js');

const look = (patch) => ({ ...defaultLook(), gender: 'f', hairStyle: 'bob', ...patch });
// 참고 사진 1~3번 클래식 스쿨룩 (같은 모양 · 색만 다른 아이템 · 로퍼는 셋이 같이 씀)
const LOOKS = {
  cream: { hat: 'beret_cream', outer: 'cardigan_sage', top: 'blouse_ribbon_brown', bottom: 'skirt_check_beige', socks: 'socks_ankle_white', shoes: 'shoes_brown_loafer' },
  mustard: { hat: 'beret_mustard', outer: 'cardigan_mustard', top: 'blouse_ribbon_stripe', bottom: 'skirt_check_brown', socks: 'socks_ankle_olive', shoes: 'shoes_brown_loafer' },
  burgundy: { hat: 'beret_burgundy', outer: 'cardigan_burgundy', top: 'blouse_ribbon_burgundy', bottom: 'skirt_check_greygreen', socks: 'socks_ankle_charcoal', shoes: 'shoes_brown_loafer' },
};

test('스쿨룩 아이템 15종: 부위마다 같은 모양에 색만 다름 · 브라운 로퍼는 기존 아이템을 같이 씀', () => {
  const style = { hat: 'beret', outer: 'cardigan', top: 'ribbonblouse', bottom: 'checkskirt', socks: 'anklesocks', shoes: 'loafer' };
  for (const [name, outfit] of Object.entries(LOOKS)) for (const [slot, id] of Object.entries(outfit)) {
    const it = CUSTOM_ITEMS[id];
    assert.ok(it, `${name}: ${id}`);
    assert.deepEqual([it.slot, it.style], [slot, style[slot]], id);
    assert.ok(it.price > 0 && !it.reward, id);
  }
  for (const slot of ['hat', 'outer', 'top', 'bottom', 'socks']) assert.equal(new Set(Object.values(LOOKS).map((o) => o[slot])).size, 3, `${slot}: 색별 아이템 셋`);
  assert.equal(new Set(Object.values(LOOKS).map((o) => o.shoes)).size, 1);
  for (const id of Object.values(LOOKS).flatMap((o) => [o.outer, o.top, o.bottom])) assert.ok(GARMENT_PAINTERS[CUSTOM_ITEMS[id].paint], `${id}: 그림`);
});

test('부위가 달라 다 같이 입고 · 다른 색끼리 섞어 입고 · 따로 벗음 (가디건 = 아우터 · 블라우스 = 상의)', () => {
  assert.deepEqual(wearPatch('outer', 'cardigan_sage'), { outer: 'cardigan_sage' });
  assert.deepEqual(wearPatch('top', 'blouse_ribbon_stripe'), { top: 'blouse_ribbon_stripe', onepiece: 'none' });
  const o = outfitOf(look({ ...LOOKS.cream, outer: 'cardigan_burgundy', bottom: 'skirt_check_brown' }));
  assert.deepEqual([o.outer.id, o.top.id, o.bottom.id, o.socks.id, o.shoes.id], ['cardigan_burgundy', 'blouse_ribbon_brown', 'skirt_check_brown', 'socks_ankle_white', 'shoes_brown_loafer']);
});

test('입으면 부위마다 메시 · 스커트는 맨다리 · 하이웨이스트 (상의 밑단을 덮음) · 무릎 위 · 가디건 · 블라우스 · 스커트는 그림', () => {
  for (const outfit of Object.values(LOOKS)) {
    const av = new Avatar(look(outfit));
    const parts = new Set(av.meshes.map((m) => m.userData.part));
    for (const p of ['hat', 'outer', 'top', 'bottom', 'socks', 'shoes']) assert.ok(parts.has(p), p);
    assert.ok(!av.meshes.some((m) => m.userData.part === 'bottom' && [av.joints.legL, av.joints.kneeL].includes(m.parent)), '바지 다리 없음');
    av.root.updateMatrixWorld(true);
    const skirt = new THREE.Box3(), top = new THREE.Box3();
    for (const m of av.meshes) if (m.parent === av.joints.body) (m.userData.part === 'bottom' ? skirt : m.userData.part === 'top' ? top : null)?.expandByObject(m);
    assert.ok(skirt.max.y > top.min.y + 0.1, '스커트 허리가 상의 밑단 위까지');
    assert.ok(skirt.min.y > av.joints.kneeL.getWorldPosition(new THREE.Vector3()).y, '무릎 위 기장');
    for (const p of ['outer', 'top', 'bottom']) assert.ok(av.meshes.some((m) => m.userData.part === p && m.material.map), `${p}: 그림`);
  }
});

test('베레모는 기존 모자 규칙으로 머리카락을 모자 속으로 (앞머리 아랫단은 그대로) · 초상화도 그림', () => {
  assert.ok(HAT_FIT.beret);
  const hair = (hat) => new Avatar(look({ hat })).meshes.find((m) => m.userData.hairPaint).geometry;
  assert.notEqual(hair('beret_cream'), hair('none'));
  drawPortrait(look({ hat: 'beret_mustard' }), { width: 64, height: 64, getContext: () => ctx2d });
});
