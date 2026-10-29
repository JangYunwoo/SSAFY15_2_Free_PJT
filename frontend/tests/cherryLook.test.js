import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, PNG_SIZE } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, wearPatch } = await import('../src/data/customization.js');

const look = (patch) => ({ ...defaultLook(), gender: 'f', hairStyle: 'bob', ...patch });
// 참고 사진 코디 (체리 티 · 데님 미니 · 블랙 캔버스 스니커즈 · 차콜 백팩)
const LOOK = { top: 'tee_cherry_yellow', bottom: 'skirt_denim_mini', shoes: 'shoes_canvas_black', bag: 'backpack_charcoal' };
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };
const boxOf = (av, pred) => { av.root.updateMatrixWorld(true); const b = new THREE.Box3(); for (const m of av.meshes) if (pred(m)) b.expandByObject(m); return b; };

test('새 아이템 4종 · 부위 · 개별 판매 (세트 · 희귀도 없음) · 그림 PNG 는 public/textures 에 1024×1024 RGBA', () => {
  const want = { tee_cherry_yellow: ['top', 1400], skirt_denim_mini: ['bottom', 1600], shoes_canvas_black: ['shoes', 400], backpack_charcoal: ['bag', 520] };
  for (const [id, [slot, price]] of Object.entries(want)) {
    const it = CUSTOM_ITEMS[id];
    assert.deepEqual([it?.slot, it?.price], [slot, price], id);
    assert.ok(it.png && !it.reward && !('rarity' in it) && !('set' in it), id);
    const file = new URL(`../public/textures/${it.png}.png`, import.meta.url);
    assert.ok(existsSync(file), it.png);
    assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6], `${it.png}: 1024×1024 RGBA`);
  }
  assert.deepEqual(Object.keys(LOOK).map((s) => wearPatch(s, LOOK[s])), [{ top: 'tee_cherry_yellow', onepiece: 'none' }, { bottom: 'skirt_denim_mini', onepiece: 'none' }, { shoes: 'shoes_canvas_black' }, { bag: 'backpack_charcoal' }]);
  // 기존 모양 재사용 (그림만 새로): 그레이 로우 스니커즈 · 그레이 체크 스커트 (미니 길이) · 차콜 반팔티
  assert.equal(CUSTOM_ITEMS.shoes_canvas_black.style, CUSTOM_ITEMS.shoes_low_gray.style);
  assert.equal(CUSTOM_ITEMS.skirt_denim_mini.style, CUSTOM_ITEMS.skirt_check_gray.style);
  assert.equal(CUSTOM_ITEMS.tee_cherry_yellow.style, CUSTOM_ITEMS.tee_charcoal.style);
});

test('코디를 입으면 네 부위가 다 보임 · 사람 · 동물 모두', () => {
  for (const type of ['human', 'cat']) {
    const parts = new Set(new Avatar(look({ ...LOOK, type })).meshes.map((m) => m.userData.part));
    for (const p of ['top', 'bottom', 'shoes', 'bag']) assert.ok(parts.has(p), `${type}: ${p}`);
  }
});

test('티 밑단이 데님 미니 허리를 덮음 (체크 스커트는 상의를 속에 넣어 입음)', () => {
  const av = new Avatar(look(LOOK));
  const onBody = (part) => (m) => m.userData.part === part && !['armL', 'armR'].some((j) => { for (let o = m.parent; o; o = o.parent) if (o === av.joints[j]) return true; return false; });
  const tee = boxOf(av, onBody('top')), skirt = boxOf(av, onBody('bottom'));
  assert.ok(tee.min.y < skirt.max.y, '티 밑단이 치마 허리 아래까지');
  assert.ok(skirt.max.y - tee.min.y < 0.06, '치마 허리는 밑단 속으로 조금만 (허리 띠가 살짝 보이게)');
  const gray = new Avatar(look({ ...LOOK, bottom: 'skirt_check_gray' }));
  assert.ok(boxOf(gray, onBody('bottom')).max.y > skirt.max.y + 0.05, '하이웨이스트 체크 스커트는 허리가 더 높음');
});

test('백팩: 본체는 등 뒤 · 어깨끈은 앞으로 · 머리 아래 · 등 소품 백팩과 겹치지 않음', () => {
  const av = new Avatar(look(LOOK));
  const bag = av.meshes.filter((m) => m.userData.part === 'bag');
  const pack = boxOf(av, (m) => bag.includes(m) && m.geometry.type === 'ExtrudeGeometry'), all = boxOf(av, (m) => bag.includes(m));
  assert.ok(pack.max.z < 0, '본체는 등 뒤');
  assert.ok(all.max.z > 0.05, '어깨끈이 가슴 앞까지');
  assert.ok(pack.max.y < av.joints.head.getWorldPosition(new THREE.Vector3()).y, '본체는 머리 아래');
  const both = new Avatar(look({ ...LOOK, backAcc: 'backpack_yellow' }));
  assert.ok(!both.meshes.some((m) => m.userData.part === 'backAcc'), '가방 백팩을 메면 노란 가방 (등 소품) 은 안 그림');
  assert.ok(new Avatar(look({ backAcc: 'backpack_yellow' })).meshes.some((m) => m.userData.part === 'backAcc'), '혼자 메면 그대로');
});

test('블랙 캔버스 스니커즈: 흰 끈 (colors[2]) · 그레이 로우 스니커즈 끈은 그대로', () => {
  const laces = (id) => new Avatar(look({ shoes: id })).meshes.filter((m) => m.userData.part === 'shoes' && m.geometry.type === 'BoxGeometry').map((m) => `#${m.material.color.getHexString()}`);
  assert.ok(laces('shoes_canvas_black').every((c) => c === '#f2f2f2') && laces('shoes_canvas_black').length >= 6);
  assert.ok(laces('shoes_low_gray').every((c) => c !== '#f2f2f2'));
});
