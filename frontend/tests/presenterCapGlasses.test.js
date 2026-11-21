import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, wearPatch } = await import('../src/data/customization.js');

const look = (patch) => ({ ...defaultLook(), gender: 'm', hairStyle: 'short', ...patch });
const boxOf = (av, part) => { av.root.updateMatrixWorld(true); const b = new THREE.Box3(); for (const m of av.meshes) if (m.userData.part === part) b.expandByObject(m); return b; };

test('발표자 등장 모자 · 안경: 상점에서 파는 모자 · 얼굴 장식 (보상 아님)', () => {
  const cap = CUSTOM_ITEMS.cap_propeller_rainbow, shades = CUSTOM_ITEMS.sunglasses_red_oval;
  assert.deepEqual([cap?.kind, cap?.slot, cap?.style, cap?.price], ['hat', 'hat', 'propcap', 380]);
  assert.deepEqual([shades?.kind, shades?.slot, shades?.style, shades?.price], ['acc', 'faceAcc', 'retroshades', 320]);
  assert.ok(!cap.reward && !shades.reward);
  assert.deepEqual(wearPatch('hat', 'cap_propeller_rainbow'), { hat: 'cap_propeller_rainbow' });
  assert.deepEqual(wearPatch('faceAcc', 'sunglasses_red_oval'), { faceAcc: 'sunglasses_red_oval' });
});

test('프로펠러 볼캡: 볼캡처럼 쓰고(챙) · 노랑 · 빨강 · 파랑 패널 · 초록 챙 · 프로펠러가 크라운 위로 솟음', () => {
  const prop = new Avatar(look({ hat: 'cap_propeller_rainbow' })), plain = new Avatar(look({ hat: 'cap_red' }));
  const visors = prop.meshes.filter((m) => m.userData.part === 'hat' && m.userData.capVisor).length;
  assert.equal(visors, 2, '챙 윗면 · 아랫면');
  assert.ok(boxOf(prop, 'hat').max.y > boxOf(plain, 'hat').max.y + 0.05, '프로펠러가 볼캡 꼭대기보다 위');
  const panels = prop.meshes.filter((m) => m.userData.part === 'hat' && Math.abs((m.geometry.parameters?.phiLength ?? 0) - Math.PI / 3) < 1e-6);
  assert.equal(panels.length, 6, '6쪽 패널');
  assert.equal(new Set(panels.map((m) => m.material)).size, 3, '패널 색 세 가지 (노랑 · 빨강 · 파랑 번갈아)');
});

test('빨간테 레트로 선글라스: 얼굴 앞 빨간 테 · 어두운 알 (사람 · 동물 모두 그려짐)', () => {
  const av = new Avatar(look({ faceAcc: 'sunglasses_red_oval' }));
  const none = new Avatar(look({}));
  assert.ok(av.meshes.length >= none.meshes.length + 9, '알 · 테 · 반짝이 둘씩 + 다리 둘 + 코다리');
  const animal = new Avatar({ ...look({ faceAcc: 'sunglasses_red_oval' }), type: 'cat' });
  assert.ok(animal.meshes.length > 0);
});
