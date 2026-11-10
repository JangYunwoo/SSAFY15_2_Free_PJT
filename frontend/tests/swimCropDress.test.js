import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, PNG_SIZE } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, wearPatch, SHOP_TABS, SWIM_TAB, tabItems, tabSlot } = await import('../src/data/customization.js');

const DRESSES = { swim_gingham_tail_green: 'fox', swim_dot_bunny_tail_black: 'bunny', swim_sailor_duck_tail_blue: 'duck' };
const look = (patch) => ({ ...defaultLook(), gender: 'f', hairStyle: 'bob', ...patch });
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };
const boxOf = (av, pred) => { av.root.updateMatrixWorld(true); const b = new THREE.Box3(); for (const m of av.meshes) if (pred(m)) b.expandByObject(m); return b; };

test('크롭 수영복 원피스 3벌: 한벌옷 부위 · 수영복 카테고리 · 개별 판매 (세트 · 희귀도 없음) · 그림 PNG 1024×1024 RGBA', () => {
  for (const [id, tail] of Object.entries(DRESSES)) {
    const it = CUSTOM_ITEMS[id];
    assert.deepEqual([it?.slot, it?.category, it?.style, it?.tail, it?.price, it?.gender], ['onepiece', 'swim', 'cropdress', tail, 2400, undefined], id);
    assert.ok(it.png && !it.reward && !('rarity' in it) && !('set' in it), id);
    const file = new URL(`../public/textures/${it.png}.png`, import.meta.url);
    assert.ok(existsSync(file), it.png);
    assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6], it.png);
    const patch = wearPatch('onepiece', id);
    assert.deepEqual([patch.onepiece, patch.top, patch.bottom, patch.shoes, patch.outer], [id, 'tee', 'pants', 'none', 'none'], `${id}: 입으면 상의 · 하의 · 신발 · 아우터를 벗음`);
    assert.ok(!('hat' in patch) && !('faceAcc' in patch), `${id}: 모자 · 얼굴 소품은 그대로`);
  }
  assert.deepEqual(wearPatch('bottom', 'skirt_h_black'), { bottom: 'skirt_h_black', onepiece: 'none' }, '하의를 입으면 원피스를 벗음');
});

test('수영복 칸: 상점 · 피팅룸 칸에 한벌옷 바로 다음 · 수영복만 모이고 한벌옷 칸에서는 빠짐 · 여자가 입고 벗는 부위는 한벌옷', () => {
  const tabs = SHOP_TABS.map(([t]) => t);
  assert.equal(tabs[tabs.indexOf('onepiece') + 1], SWIM_TAB);
  assert.equal(Object.fromEntries(SHOP_TABS)[SWIM_TAB], '수영복');
  assert.ok(Object.keys(DRESSES).every((id) => tabItems(SWIM_TAB).some((it) => it.id === id)));
  assert.ok(!tabItems('onepiece').some((it) => it.category === 'swim') && tabItems('onepiece').some((it) => it.id === 'dress_pink'));
  assert.equal(tabSlot(SWIM_TAB, look({ onepiece: 'swim_gingham_tail_green' })), 'onepiece');
  assert.equal(tabSlot('top'), 'top');
});

test('입으면 맨살 몸통 위 크롭 상의 · 벌룬 미니스커트 · 맨다리 (상의 · 하의 메시 없음) · 사람 · 동물 모두', () => {
  for (const id of Object.keys(DRESSES)) for (const type of ['human', 'cat']) {
    const parts = new Set(new Avatar(look({ type, onepiece: id })).meshes.map((m) => m.userData.part));
    assert.ok(parts.has('onepiece'), `${id} ${type}`);
    assert.ok(!parts.has('top') && !parts.has('bottom'), `${id} ${type}: 상의 · 하의 없음`);
  }
  const av = new Avatar(look({ onepiece: 'swim_gingham_tail_green' }));
  assert.ok(av.meshes.some((m) => m.userData.part === 'body' && m.parent === av.joints.body && m.material.color?.getHexString() === new THREE.Color(av.look.skin).getHexString()), '배는 맨살 몸통');
});

test('꼬리: 스커트 뒤 가운데 (몸 뒤 · 앞에서 가려짐) · 종류마다 모양이 다름', () => {
  const tailMeshes = (id) => { const av = new Avatar(look({ onepiece: id })); av.root.updateMatrixWorld(true); const torso = boxOf(av, (m) => m.userData.part === 'body' && m.parent === av.joints.body); return { av, torso, tail: av.meshes.filter((m) => m.userData.part === 'onepiece' && m.getWorldPosition(new THREE.Vector3()).z < torso.min.z - 0.01 && m.geometry.type !== 'LatheGeometry' && m.geometry.type !== 'BufferGeometry') }; };
  const tails = {};
  for (const id of Object.keys(DRESSES)) {
    const { tail } = tailMeshes(id);
    assert.ok(tail.length >= 3, `${id}: 꼬리 조각`);
    for (const m of tail) assert.ok(Math.abs(m.getWorldPosition(new THREE.Vector3()).x) < 0.25, `${id}: 등 가운데`);
    tails[DRESSES[id]] = tail;
  }
  // 모양: 오리 = 원뿔 깃털 · 토끼 = 털 뭉치가 가장 많은 동그란 방울 · 여우 = 가장 높이 말려 올라감
  assert.ok(tails.duck.some((m) => m.geometry.type === 'ConeGeometry') && !tails.fox.some((m) => m.geometry.type === 'ConeGeometry'));
  assert.ok(tails.bunny.length > tails.fox.length);
  const top = (list) => Math.max(...list.map((m) => m.getWorldPosition(new THREE.Vector3()).y));
  assert.ok(top(tails.fox) > top(tails.bunny) + 0.05, '여우 꼬리는 위로 말림');
});
