import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, HAT_FIT, PNG_SIZE } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, WEAR_SLOTS, BARE, wearPatch } = await import('../src/data/customization.js');

const look = (patch) => ({ ...defaultLook(), gender: 'f', hairStyle: 'bob', ...patch });
// 참고 사진 코디: 곰돌이 귀 후드 · 라벤더 스트라이프 원피스 · 크리스탈 펜던트 · 테디베어 · 화이트 니삭스 (기존) · 베이지 앵클부츠
const OUTFIT = { hat: 'hood_bear_gray', onepiece: 'dress_stripe_lavender', neckAcc: 'necklace_crystal_pendant', handAcc: 'doll_teddy_beige', socks: 'socks_white_knee', shoes: 'shoes_bootie_beige' };
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };
const box = (av, pred) => { av.root.updateMatrixWorld(true); const b = new THREE.Box3(); for (const m of av.meshes) if (pred(m)) b.expandByObject(m); return b; };

test('새 아이템 5종 · 부위 · 가격 · 개별 판매 · 그림 PNG 는 1024×1024 RGBA', () => {
  const want = { hood_bear_gray: ['hat', 900], dress_stripe_lavender: ['onepiece', 2800], necklace_crystal_pendant: ['neckAcc', 800], doll_teddy_beige: ['handAcc', 1000], shoes_bootie_beige: ['shoes', 420] };
  for (const [id, [slot, price]] of Object.entries(want)) {
    const it = CUSTOM_ITEMS[id];
    assert.equal(it?.slot, slot, id);
    assert.equal(it.price, price, id);
    assert.ok(!it.reward && !it.rarity && it.png, id);
    const file = new URL(`../public/textures/${it.png}.png`, import.meta.url);
    assert.ok(existsSync(file), it.png);
    assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6], `${it.png}: 1024×1024 RGBA`);
  }
  // 양말은 기존 화이트 니삭스를 그대로 · 원피스는 동화풍 원피스 구조 (긴소매) · 부츠는 하이탑 모양에서 끈만 뺌
  assert.equal(CUSTOM_ITEMS.socks_white_knee.style, 'kneesocks');
  assert.equal(CUSTOM_ITEMS.dress_stripe_lavender.kind, 'top');
});

test('손 소품 새 부위: 기본은 none · 그 부위만 갈아입음 · 인형은 왼손 (handL) 에 쥠 · 미니게임은 숨김', () => {
  assert.ok(WEAR_SLOTS.some(([s]) => s === 'handAcc'));
  assert.equal(BARE.handAcc, 'none');
  assert.equal(defaultLook().handAcc, 'none');
  assert.deepEqual(wearPatch('handAcc', 'doll_teddy_beige'), { handAcc: 'doll_teddy_beige' });
  const av = new Avatar(look({ handAcc: 'doll_teddy_beige' }));
  const teddy = av.meshes.filter((m) => m.userData.part === 'handAcc');
  assert.ok(teddy.length >= 8, '머리 · 주둥이 · 귀 · 팔다리 · 몸 · 리본');
  for (const m of teddy) assert.equal(m.parent, av.handProp);
  assert.equal(av.handProp.parent, av.joints.handL);
  assert.equal(new Avatar(look({})).handProp, undefined);
  // 인형은 몸 앞 (치마 앞) · 바닥보다 위
  const t = box(av, (m) => m.userData.part === 'handAcc'), body = box(av, (m) => m.userData.part === 'body' && m.parent === av.joints.body);
  assert.ok(t.min.y > 0, '바닥 위');
  assert.ok(t.max.z > body.max.z, '몸 앞으로');
});

test('코디 전체 · 동물 (고양이) 도 모든 부위가 그려짐', () => {
  for (const type of ['human', 'cat']) {
    const parts = new Set(new Avatar({ ...look(OUTFIT), type }).meshes.map((m) => m.userData.part));
    for (const p of Object.keys(OUTFIT)) assert.ok(parts.has(p), `${type}: ${p}`);
  }
});

test('레이어: 원피스는 상의 · 하의 자리 · 치마 밑단 아래로 니삭스 · 니삭스 위로 부츠 목 · 펜던트는 가슴 가운데', () => {
  assert.deepEqual(wearPatch('onepiece', 'dress_stripe_lavender'), { onepiece: 'dress_stripe_lavender', top: BARE.top, bottom: BARE.bottom });
  const av = new Avatar(look(OUTFIT));
  const dress = box(av, (m) => m.userData.part === 'onepiece' && m.parent === av.joints.body), socks = box(av, (m) => m.userData.part === 'socks'), shoes = box(av, (m) => m.userData.part === 'shoes');
  assert.ok(socks.min.y < dress.min.y && socks.max.y > dress.min.y - 0.02, '무릎 위 원피스 · 아래로 니삭스');
  assert.ok(shoes.max.y > socks.min.y, '부츠 목이 니삭스 아래를 덮음');
  const pendant = box(av, (m) => m.userData.part === 'neckAcc' && m.parent !== av.joints.body);
  assert.ok(Math.abs((pendant.min.x + pendant.max.x) / 2) < 0.03, '가슴 가운데');
  assert.ok(pendant.max.z > dress.max.z - 0.15, '옷 겉');
});

test('곰돌이 귀 후드는 모자 규칙으로 머리카락을 후드 속으로', () => {
  assert.ok(HAT_FIT.bearhood);
  const hair = (hat) => new Avatar(look({ hat })).meshes.find((m) => m.userData.hairPaint).geometry;
  assert.notEqual(hair('hood_bear_gray'), hair('none'));
});
