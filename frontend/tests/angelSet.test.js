import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, outfitOf, drawPortrait } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, SETS, setCost, wearPatch, fittingOutfit } = await import('../src/data/customization.js');

const look = (patch) => ({ ...defaultLook(), gender: 'f', hairStyle: 'bob', ...patch });
const ANGEL = ['halo_angel', 'dress_angel_ruffle', 'socks_white_knee', 'shoes_pearl_mary'];

test('엔젤 아이템 4종: 부위 · 가격 · 모양 · 세트는 정가보다 싸게', () => {
  const want = { halo_angel: ['hat', 350, 'halo'], dress_angel_ruffle: ['onepiece', 680, 'angeldress'], socks_white_knee: ['socks', 200, 'kneesocks'], shoes_pearl_mary: ['shoes', 420, 'maryjane'] };
  for (const [id, v] of Object.entries(want)) assert.deepEqual([CUSTOM_ITEMS[id]?.slot, CUSTOM_ITEMS[id]?.price, CUSTOM_ITEMS[id]?.style], v, id);
  const set = SETS.find((s) => s.id === 'set_angel');
  assert.deepEqual(set.items, ANGEL);
  const { full, price } = setCost(set);
  assert.equal(full, 1650);
  assert.equal(price, set.price);
  assert.ok(price < full && price >= full * 0.85, '약간 할인');
});

test('세트가: 이미 가진 건 빼고 세트가를 정가 비율대로 (서버 setCost 와 같은 반올림)', () => {
  const set = SETS.find((s) => s.id === 'set_angel');
  assert.equal(setCost(set, { halo_angel: 1 }).price, Math.round((1480 * 1300) / 1650));
  assert.equal(setCost(set, Object.fromEntries(ANGEL.map((id) => [id, 1]))).price, 0);
});

test('엔젤 원피스는 한벌옷 규칙 그대로 (상의 · 하의를 벗김) · 나머지 셋은 서로 따로 입고 벗음', () => {
  assert.deepEqual(wearPatch('onepiece', 'dress_angel_ruffle'), { onepiece: 'dress_angel_ruffle', top: 'tee', bottom: 'pants' });
  assert.deepEqual(wearPatch('hat', 'halo_angel'), { hat: 'halo_angel' });
  assert.deepEqual(wearPatch('socks', 'socks_white_knee'), { socks: 'socks_white_knee' });
  assert.deepEqual(wearPatch('shoes', 'shoes_pearl_mary'), { shoes: 'shoes_pearl_mary' });
  const fit = fittingOutfit(ANGEL, { top: 'tank_white', bottom: 'slacks_black' });
  assert.deepEqual([fit.onepiece, fit.top, fit.bottom, fit.hat, fit.socks, fit.shoes], ['dress_angel_ruffle', 'tee', 'pants', 'halo_angel', 'socks_white_knee', 'shoes_pearl_mary']);
  const o = outfitOf(look({ onepiece: 'dress_angel_ruffle', socks: 'socks_white_knee', shoes: 'shoes_pearl_mary' }));
  assert.deepEqual([o.onepiece.id, o.top, o.bottom, o.socks.id, o.shoes.id], ['dress_angel_ruffle', null, null, 'socks_white_knee', 'shoes_pearl_mary']);
});

test('엔젤 세트를 입으면 부위마다 메시가 있고 · 원피스는 맨다리(바지 다리 없음) · 무릎 위까지 니삭스', () => {
  const av = new Avatar(look(Object.fromEntries(ANGEL.map((id) => [CUSTOM_ITEMS[id].slot, id]))));
  const parts = new Set(av.meshes.map((m) => m.userData.part));
  for (const p of ['hat', 'onepiece', 'socks', 'shoes']) assert.ok(parts.has(p), p);
  assert.ok(!parts.has('top') && !parts.has('bottom'));
  assert.ok(!av.meshes.some((m) => m.userData.part === 'onepiece' && [av.joints.legL, av.joints.kneeL].includes(m.parent)), '바지 다리 없음');
  // 니삭스 허벅지 조각은 엉덩이 관절에 붙어 무릎 위를 덮음
  const legL = av.joints.legL;
  assert.ok(av.meshes.some((m) => m.userData.part === 'socks' && m.parent === legL));
  // 러플 스커트 아랫단은 무릎보다 위
  av.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const m of av.meshes) if (m.userData.part === 'onepiece' && m.parent === av.joints.body) box.expandByObject(m);
  assert.ok(box.min.y > av.joints.kneeL.getWorldPosition(new THREE.Vector3()).y, '무릎 위 기장');
});

test('헤일로는 머리카락을 누르지 않고 머리 위에 떠서 둥실둥실', () => {
  const bare = new Avatar(look({}));
  const av = new Avatar(look({ hat: 'halo_angel' }));
  const hairGeo = (a) => a.meshes.find((m) => m.userData.hairPaint).geometry;
  assert.equal(hairGeo(av), hairGeo(bare), '모자용으로 눌러 넣은 머리가 아님');
  av.root.updateMatrixWorld(true);
  const top = new THREE.Box3(), halo = new THREE.Box3();
  for (const m of av.meshes) (m.userData.part === 'hat' ? halo : top).expandByObject(m);
  assert.ok(halo.min.y > top.max.y, '헤일로가 머리 꼭대기보다 위에 떠 있음');
  const y0 = av.halo.position.y;
  av.animate(0.016, 0.9, {});
  assert.notEqual(av.halo.position.y, y0);
  // 곱슬머리도 뭉치 위로
  const curly = new Avatar(look({ hat: 'halo_angel', hairStyle: 'curly' }));
  curly.root.updateMatrixWorld(true);
  const ct = new THREE.Box3(), ch = new THREE.Box3();
  for (const m of curly.meshes) (m.userData.part === 'hat' ? ch : ct).expandByObject(m);
  assert.ok(ch.min.y > ct.max.y);
  // 2D 초상화에서도 그림 (오류 없이)
  drawPortrait(look({ hat: 'halo_angel' }), { width: 64, height: 64, getContext: () => ctx2d });
});
