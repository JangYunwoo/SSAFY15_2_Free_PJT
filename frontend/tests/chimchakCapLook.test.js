import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, PNG_SIZE } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, wearPatch } = await import('../src/data/customization.js');

const look = (patch) => ({ ...defaultLook(), gender: 'm', hairStyle: 'short', ...patch });
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };
const boxOf = (av, pred) => { av.root.updateMatrixWorld(true); const b = new THREE.Box3(); for (const m of av.meshes) if (pred(m)) b.expandByObject(m); return b; };
const hatBox = (av) => boxOf(av, (m) => m.userData.part === 'hat');

test('침착 패치 캡: 모자 부위 · 개별 판매 (세트 · 희귀도 없음) · 그린 볼캡 모양 재사용 · 그림 PNG 1024×1024 RGBA', () => {
  const it = CUSTOM_ITEMS.cap_chimchak_patch;
  assert.deepEqual([it?.slot, it?.price, it?.style], ['hat', 320, CUSTOM_ITEMS.cap_green.style]);
  assert.ok(it.png && !it.reward && !('rarity' in it) && !('set' in it));
  const file = new URL(`../public/textures/${it.png}.png`, import.meta.url);
  assert.ok(existsSync(file));
  assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6]);
  assert.deepEqual(wearPatch('hat', 'cap_chimchak_patch'), { hat: 'cap_chimchak_patch' });
});

test('크라운이 그린 볼캡보다 높고 · 챙 아랫면 흰 판이 붙음 · 그린 볼캡은 그대로', () => {
  const tall = new Avatar(look({ hat: 'cap_chimchak_patch' })), green = new Avatar(look({ hat: 'cap_green' }));
  assert.ok(hatBox(tall).max.y > hatBox(green).max.y + 0.03, '더 높은 크라운');
  const visors = (av) => av.meshes.filter((m) => m.userData.part === 'hat' && m.geometry.type === 'CylinderGeometry').length;
  assert.equal(visors(tall), visors(green) + 1, '흰 챙 아랫면 하나 더');
});

test('볼캡 머리 규칙 그대로 (머리카락을 모자 속으로) · 긴 머리 · 양갈래 · 동물도 같은 자리 (뜨지 않음)', () => {
  const hair = (hairStyle, hat) => new Avatar(look({ hairStyle, hat })).meshes.find((m) => m.userData.hairPaint).geometry;
  for (const st of ['short', 'long', 'twintail']) assert.notEqual(hair(st, 'cap_chimchak_patch'), hair(st, 'none'), st);
  const base = hatBox(new Avatar(look({ hat: 'cap_chimchak_patch' }))).min.y;
  for (const st of ['long', 'twintail']) assert.ok(Math.abs(hatBox(new Avatar(look({ hairStyle: st, hat: 'cap_chimchak_patch' }))).min.y - base) < 1e-6, `${st}: 모자 높이 같음`);
  assert.ok(new Avatar({ ...look({ hat: 'cap_chimchak_patch' }), type: 'cat' }).meshes.some((m) => m.userData.part === 'hat'));
});

test('선글라스를 같이 써도 챙이 안경 위', () => {
  const av = new Avatar(look({ hat: 'cap_chimchak_patch', faceAcc: 'sunglasses_brown' }));
  assert.ok(boxOf(av, (m) => m.userData.part === 'faceAcc').max.y < hatBox(av).min.y);
});
