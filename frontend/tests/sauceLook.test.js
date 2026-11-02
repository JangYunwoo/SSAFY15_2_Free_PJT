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
// 참고 사진 코디 (선글라스 · 두건 · 흘려도 티 안나는 티 · 바지는 기본)
const LOOK = { faceAcc: 'sunglasses_orange_mirror', hat: 'bandana_charcoal', top: 'tee_heullyeodo_white' };
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };
const boxOf = (av, pred) => { av.root.updateMatrixWorld(true); const b = new THREE.Box3(); for (const m of av.meshes) if (pred(m)) b.expandByObject(m); return b; };
const under = (m, joint) => { for (let o = m.parent; o; o = o.parent) if (o === joint) return true; return false; };

test('새 아이템 3종 · 부위 · 개별 판매 (세트 · 희귀도 없음) · 그림 PNG 는 public/textures 에 1024×1024 RGBA', () => {
  const want = { sunglasses_orange_mirror: ['faceAcc', 320], bandana_charcoal: ['hat', 300], tee_heullyeodo_white: ['top', 1400] };
  for (const [id, [slot, price]] of Object.entries(want)) {
    const it = CUSTOM_ITEMS[id];
    assert.deepEqual([it?.slot, it?.price], [slot, price], id);
    assert.ok(it.png && !it.reward && !('rarity' in it) && !('set' in it), id);
    const file = new URL(`../public/textures/${it.png}.png`, import.meta.url);
    assert.ok(existsSync(file), it.png);
    assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6], `${it.png}: 1024×1024 RGBA`);
  }
  assert.deepEqual(wearPatch('hat', 'bandana_charcoal'), { hat: 'bandana_charcoal' });
  assert.deepEqual(wearPatch('faceAcc', 'sunglasses_orange_mirror'), { faceAcc: 'sunglasses_orange_mirror' });
  // 티는 반팔 티 모양 재사용 (기장 · 소매 길이만)
  assert.equal(CUSTOM_ITEMS.tee_heullyeodo_white.style, CUSTOM_ITEMS.tee_cherry_yellow.style);
});

test('코디를 입으면 세 부위가 다 보임 · 사람 · 동물 모두', () => {
  for (const type of ['human', 'cat']) {
    const parts = new Set(new Avatar(look({ ...LOOK, type })).meshes.map((m) => m.userData.part));
    for (const p of ['faceAcc', 'hat', 'top']) assert.ok(parts.has(p), `${type}: ${p}`);
  }
});

test('긴 오버핏 티: 밑단이 바지 허리를 덮고 · 소매는 기본 반팔보다 길게 (팔꿈치까지)', () => {
  const av = new Avatar(look(LOOK)), cherry = new Avatar(look({ top: 'tee_cherry_yellow' }));
  const arms = (a) => (m) => m.userData.part === 'top' && under(m, a.joints.armL);
  const body = (a, part) => (m) => m.userData.part === part && !under(m, a.joints.armL) && !under(m, a.joints.armR) && !under(m, a.joints.head);
  assert.ok(boxOf(av, body(av, 'top')).min.y < boxOf(cherry, body(cherry, 'top')).min.y - 0.03, '기본 티보다 긴 기장');
  assert.ok(boxOf(av, arms(av)).min.y < boxOf(cherry, arms(cherry)).min.y - 0.02, '소매가 더 내려옴');
});

test('두건: 모자 규칙 (머리카락을 두건 속으로 · 앞머리는 이마 속으로) · 뒤 매듭은 머리 뒤 바깥', () => {
  assert.ok(HAT_FIT.bandana);
  const hair = (hat) => new Avatar(look({ hat })).meshes.find((m) => m.userData.hairPaint).geometry;
  assert.notEqual(hair('bandana_charcoal'), hair('none'));
  // 정면 이마 아래 (아랫선 아래) 는 머리 속으로 · 뒤 아랫선 아래는 그대로 (뒷머리 끝이 보임)
  assert.ok(HAT_FIT.bandana.r(0.5, 0) < 4.5 && HAT_FIT.bandana.r(-0.6, Math.PI) > 7);
  const av = new Avatar(look(LOOK)), hats = av.meshes.filter((m) => m.userData.part === 'hat');
  const knot = boxOf(av, (m) => hats.includes(m) && m.geometry.type === 'SphereGeometry'), hairBox = boxOf(av, (m) => m.userData.hairPaint);
  assert.ok(knot.min.z < hairBox.min.z, '매듭은 뒷머리보다 뒤 (헤어 위)');
});

test('선글라스: 눈 높이에서 얼굴 앞에 떠서 두 눈을 덮음 · 두건 테두리와 겹치지 않음', () => {
  const av = new Avatar(look(LOOK));
  const glasses = boxOf(av, (m) => m.userData.part === 'faceAcc' && m.geometry.type === 'ExtrudeGeometry');
  const face = boxOf(av, (m) => m === av.face);
  assert.ok(glasses.max.z > face.max.z, '얼굴 앞');
  assert.ok(glasses.max.x - glasses.min.x > (face.max.x - face.min.x) * 0.8, '얼굴 폭을 거의 덮는 랩어라운드');
  // 두건 테두리 중 얼굴 앞쪽 (선글라스 깊이보다 앞) 의 가장 낮은 곳
  const rim = av.meshes.find((m) => m.userData.part === 'hat' && m.geometry.type === 'TubeGeometry'), p = rim.geometry.attributes.position, v = new THREE.Vector3();
  let low = Infinity;
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(rim.matrixWorld); if (v.z > glasses.min.z) low = Math.min(low, v.y); }
  assert.ok(glasses.max.y < low, '선글라스 위 테가 두건 앞 테두리 아래');
});
