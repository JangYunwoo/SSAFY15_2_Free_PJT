import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, HAT_FIT, PNG_SIZE } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, wearPatch } = await import('../src/data/customization.js');

const look = (patch) => ({ ...defaultLook(), gender: 'm', hairStyle: 'short', ...patch });
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };
const boxOf = (av, pred) => { av.root.updateMatrixWorld(true); const b = new THREE.Box3(); for (const m of av.meshes) if (pred(m)) b.expandByObject(m); return b; };

test('파랑 물고기 모자: 모자 부위 · 개별 판매 (세트 · 희귀도 없음) · 그림 PNG 1024×1024 RGBA · 머리카락은 큰 탈 껍질 속으로', () => {
  const it = CUSTOM_ITEMS.hood_fish_blue;
  assert.deepEqual([it?.slot, it?.price], ['hat', 900]);
  assert.ok(it.png && !it.reward && !('rarity' in it) && !('set' in it));
  const file = new URL(`../public/textures/${it.png}.png`, import.meta.url);
  assert.ok(existsSync(file));
  assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6]);
  assert.deepEqual(wearPatch('hat', 'hood_fish_blue'), { hat: 'hood_fish_blue' });
  assert.ok(HAT_FIT.fishhood);
  const hair = (hat) => new Avatar(look({ hairStyle: 'bob', hat })).meshes.find((m) => m.userData.hairPaint).geometry;
  assert.notEqual(hair('hood_fish_blue'), hair('none'));
});

test('머리보다 큰 탈 · 지느러미 (등 · 양옆) · 정면을 보는 큰 물고기 눈 · 입술 테 · 윗입술 띠 · 사람 · 동물 모두', () => {
  for (const type of ['human', 'cat']) {
    const av = new Avatar(look({ type, hat: 'hood_fish_blue' })), hat = av.meshes.filter((m) => m.userData.part === 'hat');
    assert.ok(hat.filter((m) => m.geometry.type === 'ExtrudeGeometry').length >= 3, `${type}: 지느러미 3개`);
    assert.ok(hat.filter((m) => m.geometry.type === 'SphereGeometry').length >= 8, `${type}: 눈 2개 (흰자 · 테 · 눈동자 · 반사광)`);
    assert.ok(hat.filter((m) => m.geometry.type === 'TubeGeometry').length >= 2, `${type}: 입술 테 · 윗입술 띠`);
  }
  const av = new Avatar(look({ hat: 'hood_fish_blue' })), hat = boxOf(av, (m) => m.userData.part === 'hat'), face = boxOf(av, (m) => m === av.face);
  assert.ok(hat.min.x < face.min.x && hat.max.x > face.max.x && hat.max.y > face.max.y, '얼굴보다 넓고 높게 감쌈');
  assert.ok(hat.min.y < face.min.y, '턱 아래까지 감쌈');
  const eyes = boxOf(av, (m) => m.userData.part === 'hat' && m.geometry.type === 'SphereGeometry');
  assert.ok(eyes.min.y > face.max.y - 0.15 && eyes.max.z > face.max.z, '물고기 눈은 얼굴 구멍 위 · 앞면');
});

test('양갈래는 물고기 모자 속으로 · 곰돌이 후드 · 모자 없을 때는 그대로', () => {
  // 모자가 아닌 머리 쪽 메시 수 (머리카락 · 양갈래 다발 · 얼굴): 양갈래 다발을 그리지 않으면 줄어듦
  const strands = (hat) => { const av = new Avatar(look({ hairStyle: 'twintail', hat })); return av.meshes.filter((m) => m.userData.part !== 'hat' && (() => { for (let o = m.parent; o; o = o.parent) if (o === av.joints.head) return true; return false; })()).length; };
  const bare = strands('none');
  assert.ok(bare > 0);
  assert.equal(strands('hood_bear_gray'), bare);
  assert.ok(strands('hood_fish_blue') < bare);
});

test('안경을 쓰면 안경테는 얼굴 구멍 안 (모자 둘레 안 · 얼굴 앞)', () => {
  const av = new Avatar(look({ hat: 'hood_fish_blue', faceAcc: 'glasses_round' }));
  const glasses = boxOf(av, (m) => m.userData.part === 'faceAcc'), hat = boxOf(av, (m) => m.userData.part === 'hat');
  assert.ok(glasses.min.x > hat.min.x && glasses.max.x < hat.max.x && glasses.max.y < hat.max.y, '모자 둘레 안');
  assert.ok(glasses.max.z > boxOf(av, (m) => m === av.face).max.z, '얼굴 앞');
});
