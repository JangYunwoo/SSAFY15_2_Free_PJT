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
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };
const boxOf = (av, pred) => { av.root.updateMatrixWorld(true); const b = new THREE.Box3(); for (const m of av.meshes) if (pred(m)) b.expandByObject(m); return b; };
const under = (m, joint) => { for (let o = m.parent; o; o = o.parent) if (o === joint) return true; return false; };

test('노란 우비 (아우터) · 노란 장우산 (손 소품): 개별 판매 (세트 · 희귀도 없음) · 그림 PNG 1024×1024 RGBA', () => {
  const want = { raincoat_yellow: ['outer', 700], umbrella_yellow: ['handAcc', 600] };
  for (const [id, [slot, price]] of Object.entries(want)) {
    const it = CUSTOM_ITEMS[id];
    assert.deepEqual([it?.slot, it?.price], [slot, price], id);
    assert.ok(it.png && !it.reward && !('rarity' in it) && !('set' in it), id);
    const file = new URL(`../public/textures/${it.png}.png`, import.meta.url);
    assert.ok(existsSync(file), it.png);
    assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6], `${it.png}: 1024×1024 RGBA`);
  }
  assert.deepEqual(wearPatch('outer', 'raincoat_yellow'), { outer: 'raincoat_yellow' });
  assert.deepEqual(wearPatch('handAcc', 'umbrella_yellow'), { handAcc: 'umbrella_yellow' });
});

test('우비: 상의 위에 입고 긴 기장이 하의 허리 · 엉덩이를 덮음 (테일러드 재킷보다 길게) · 등에 후드 · 목 소품은 가림', () => {
  const av = new Avatar(look({ outer: 'raincoat_yellow', top: 'tee_cherry_yellow', bottom: 'pants' }));
  const parts = new Set(av.meshes.map((m) => m.userData.part));
  assert.ok(parts.has('outer') && parts.has('top'));
  const onBody = (a, part) => (m) => m.userData.part === part && !['armL', 'armR', 'head'].some((j) => under(m, a.joints[j]));
  const coat = boxOf(av, onBody(av, 'outer')), jacket = new Avatar(look({ outer: 'jacket_tailored_black' }));
  assert.ok(coat.min.y < boxOf(jacket, onBody(jacket, 'outer')).min.y - 0.05, '테일러드보다 훨씬 긴 기장 (무릎 위)');
  assert.ok(coat.min.y > av.joints.kneeL.getWorldPosition(new THREE.Vector3()).y - 0.05, '무릎보다는 위');
  assert.ok(coat.min.z < boxOf(av, onBody(av, 'top')).min.z, '등에 접힌 후드가 상의보다 뒤');
  assert.ok(!new Avatar(look({ outer: 'raincoat_yellow', neckAcc: 'tie_black' })).meshes.some((m) => m.userData.part === 'neckAcc'), '앞을 닫은 우비 속 목 소품');
});

test('장우산: 손에 들고 펼친 천이 머리 · 모자보다 위 · 사람 · 동물 모두', () => {
  for (const type of ['human', 'cat']) {
    const av = new Avatar(look({ type, handAcc: 'umbrella_yellow', hat: 'cap_green', outer: 'raincoat_yellow' }));
    const umb = boxOf(av, (m) => m.userData.part === 'handAcc'), hat = boxOf(av, (m) => m.userData.part === 'hat');
    assert.ok(umb.max.y > hat.max.y + 0.1, `${type}: 천이 모자 위`);
    assert.ok(av.meshes.filter((m) => m.userData.part === 'handAcc').every((m) => under(m, av.joints.handL)), `${type}: 손에 쥠`);
  }
});
