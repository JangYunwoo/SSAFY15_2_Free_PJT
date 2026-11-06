import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildBankPlaza, BANK_PLAZA, bankHedgeSpots } from '../src/game/bankPlaza.js';
import { buildNoryangjinStreet, NORYANGJIN_STREET } from '../src/game/noryangjinStreet.js';

// 실제 문 자리 (shops.js: 은행 현관 앞 · 수산시장 registerDoor) — 로컬 서버에서 잰 값
const DOORS = { bank: { x: -49, z: 92.52, r: 1.5 }, noryangjin: { x: -32, z: 91.5, r: 1.5 } };
const fakeWorld = () => {
  const colliders = [];
  return { scene: new THREE.Scene(), colliders, interactables: [], glowSpots: [], shopDoors: { ...DOORS }, addCollider: (c) => colliders.push(c) };
};
const blocks = (c, x, z, pad = 0) => (c.type === 'c'
  ? Math.hypot(c.x - x, c.z - z) < c.r + pad
  : x > c.x0 - pad && x < c.x1 + pad && z > c.z0 - pad && z < c.z1 + pad);

test('bank plaza keeps the door and the walkway to the coin statue clear', () => {
  const world = fakeWorld();
  const out = buildBankPlaza(world);
  assert.ok(out, 'built once the bank door is registered');
  assert.equal(world.scene.children.length, 2, 'all plaza props are one merged mesh (+ the hedge)');
  const [ox, oz] = out.origin;
  // 문 둘레 · 가운데 산책길 (문 → 엽전 조형물 앞)
  for (let z = -0.5; z < BANK_PLAZA.statue.z - BANK_PLAZA.statue.r - 0.3; z += 0.25) for (let x = -0.6; x <= 0.6; x += 0.3) {
    assert.ok(!out.colliders.some((c) => blocks(c, ox + x, oz + z, 0.25)), `walkway blocked at ${x},${z}`);
  }
  assert.equal(out.lamps.length, BANK_PLAZA.lamps.length);
  assert.ok(out.lamps.every((l) => l.kind === 'black' && Math.abs(l.x - ox) > BANK_PLAZA.walk), 'lamps stand beside the walkway');
  assert.deepEqual(world.gardenLamps, out.lamps, 'lamps go through world.gardenLamps so they light up at night');
  // 광장에는 섬 나무 · 덤불 · 꽃이 흩뿌려지지 않음
  for (const list of [world.propClear, world.flowerClear, world.viewClear]) assert.ok(list.some((c) => Math.hypot(c.x - ox, c.z - (oz + 3)) < 1.2));
});

test('fish market street keeps the door path clear and stays in front of the market', () => {
  const world = fakeWorld();
  const out = buildNoryangjinStreet(world);
  assert.ok(out);
  assert.equal(world.scene.children.length, 4, 'street props + the hand cart + baked 3D fish & tank water + string light bulbs');
  const [ox, oz] = out.origin, S = NORYANGJIN_STREET;
  for (let z = -0.5; z <= S.pave.z1; z += 0.25) for (let x = -S.path + 0.3; x <= S.path - 0.3; x += 0.3) {
    assert.ok(!out.colliders.some((c) => blocks(c, ox + x, oz + z, 0.2)), `door path blocked at ${x},${z}`);
  }
  for (const c of out.colliders) {
    const [x0, x1, z0, z1] = c.type === 'c' ? [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r] : [c.x0, c.x1, c.z0, c.z1];
    assert.ok(x0 >= ox + S.pave.x0 - 0.2 && x1 <= ox + S.pave.x1 + 0.2 && z0 >= oz + S.pave.z0 && z1 <= oz + S.pave.z1 + 0.2, `prop stays on the street ${JSON.stringify(c)}`);
  }
  assert.ok(out.lamps.every((l) => Math.abs(l.x - ox) > S.path));
});

test('shops.js builds both districts right after registering each door', () => {
  const shops = readFileSync(new URL('../src/game/shops.js', import.meta.url), 'utf8');
  assert.match(shops, /world\.shopDoors\.bank = it;\s+buildBankPlaza\(world\);/);
  assert.match(shops, /registerDoor\(ctx\.world, ctx\.l, 'noryangjin'[\s\S]{0,300}buildNoryangjinStreet\(ctx\.world\);/);
});

test('the bank plaza and the fish market street sit side by side on one line', () => {
  const bank = buildBankPlaza(fakeWorld()), fish = buildNoryangjinStreet(fakeWorld());
  const B = BANK_PLAZA.pave, F = NORYANGJIN_STREET.pave;
  const [bx, bz] = bank.origin, [fx, fz] = fish.origin;
  assert.ok(Math.abs((bz + B.z0) - (fz + F.z0)) < 0.15, 'front edges on one line');
  assert.ok(Math.abs((bz + B.z1) - (fz + F.z1)) < 0.15, 'back edges on one line');
  assert.ok(Math.abs((B.x1 - B.x0) - (F.x1 - F.x0)) < 0.05, 'the bank plaza is as wide as the fish market street');
  // 사이에 은행 덤불 울타리 + 얇은 잔디 띠
  const hedgeEast = bx + B.x1 + BANK_PLAZA.hedge.out + 0.7;
  const gap = (fx + F.x0) - hedgeEast;
  assert.ok(gap > 0.3 && gap < 1.5, `a thin grass strip between the hedge and the fish market (${gap.toFixed(2)})`);
});

test('a hedge wraps the bank plaza except the south entrance, and the cash truck parks inside', () => {
  const world = fakeWorld();
  const out = buildBankPlaza(world);
  const { x0, x1, z0, z1 } = BANK_PLAZA.pave, { out: o, gate } = BANK_PLAZA.hedge, [ox, oz] = out.origin;
  assert.equal(world.scene.children.length, 2, 'plaza props + one merged hedge mesh');
  const spots = bankHedgeSpots();
  const near = (x, z) => spots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 0.6);
  for (let z = z0; z <= z1; z += 0.5) { assert.ok(near(x0 - o, z), `west edge covered at z ${z}`); assert.ok(near(x1 + o, z), `east edge covered at z ${z}`); }
  for (let x = x0; x <= x1; x += 0.5) {
    if (Math.abs(x) < gate - 0.6) assert.ok(!near(x, z1 + o), `entrance open at x ${x}`);
    else if (Math.abs(x) > gate + 0.5) assert.ok(near(x, z1 + o), `south edge covered at x ${x}`);
  }
  // 입구에서 문까지 걸어 들어올 수 있음
  for (let z = z1 + 1.5; z > BANK_PLAZA.statue.z + BANK_PLAZA.statue.r; z -= 0.25) for (const x of [-1.6, 1.6]) {
    assert.ok(!out.colliders.some((c) => blocks(c, ox + x, oz + z, 0.25)), `entrance blocked at ${x},${z}`);
  }
  const T = BANK_PLAZA.truck;
  assert.ok(T.x - 0.8 > x0 && T.x + 0.8 < x1 && T.z - 1.55 > z0 && T.z + 1.8 < z1, 'cash truck parks inside the plaza');
});

test('maple trees grow beside the fish market street', () => {
  const world = { ...fakeWorld(), treeList: [] };
  const out = buildNoryangjinStreet(world);
  const [ox] = out.origin, F = NORYANGJIN_STREET.pave;
  assert.ok(out.maples.length >= 4 && out.maples.every((t) => t.kind === 'autumn'));
  assert.deepEqual(world.treeList, out.maples);
  assert.ok(out.maples.some((t) => t.x < ox + F.x0) && out.maples.some((t) => t.x > ox + F.x1), 'on both sides of the street');
  assert.ok(out.maples.every((t) => t.x < ox + F.x0 || t.x > ox + F.x1), 'never on the street');
});

// Value: protects=은행 화단은 꿀떡 같던 구 대신 섬 나무 + flowerKit 꽃 · 수산시장 골목 생선은 수산시장 안과 같은 3D 생선(재질별로 구워 그리기 호출이 적음) · 수조 물은 반투명; fails_when=구 토피어리 · 둥근 생선 그림이 돌아오거나 생선이 조각마다 따로 그려짐; why_new=바깥 그래픽 개선; seam=bankPlaza.js/noryangjinStreet.js; no_claim=픽셀 모양
test('bank beds grow a small island tree with flowerKit blooms instead of sphere topiaries', () => {
  const src = readFileSync(new URL('../src/game/bankPlaza.js', import.meta.url), 'utf8');
  assert.match(src, /import \{ bloom, leafTuft, rng \} from '\.\/flowerKit\.js';/);
  assert.doesNotMatch(src, /M\.sphere\(0\.46, HEDGE/, 'no sphere topiary');
  const world = { ...fakeWorld(), treeList: [] };
  const out = buildBankPlaza(world);
  assert.equal(out.trees.length, BANK_PLAZA.beds.length, 'one tree per bed');
  assert.ok(out.trees.every((t) => t.garden && t.kind === 'pine'), 'garden trees (not cleared by the plaza)');
  assert.deepEqual(world.treeList, out.trees);
});

test('fish market street uses the market 3D fish, baked into a few meshes, with see-through tank water', () => {
  const world = fakeWorld();
  const out = buildNoryangjinStreet(world);
  const group = world.scene.children.find((o) => o.name === 'noryangjin-street-fish');
  assert.ok(group, 'fish group added');
  assert.ok(out.fish.length >= 25, `about 30 fish (${out.fish.length})`);
  assert.equal(out.fish.filter((f) => f[1] === 'display').length, 6, 'six live fish in the tank');
  const meshes = group.children.filter((o) => o.isMesh);
  assert.ok(meshes.length < 40, `fish baked per material (${meshes.length} meshes for ${out.fish.length} fish)`);
  const water = meshes.find((m) => m.material.transparent);
  assert.ok(water && water.material.opacity < 0.6, 'tank water is see-through');
  const src = readFileSync(new URL('../src/game/noryangjinStreet.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /drawFish\(/, 'no more round placeholder fish');
  assert.match(src, /drawFishCart\(cart\.M, \{ awning: false, fish: false \}\)/);
});

// Value: protects=노량진 골목 가장자리 나무 장대 사이로 늘어진 전구 줄이 밤에 켜지고 장대가 문 앞 길 · 소품을 막지 않음; fails_when=전구가 빠지거나 장대가 길에 서거나 밤 색 바꾸기가 빠짐; why_new=전구 줄 추가; seam=noryangjinStreet.js; no_claim=불빛 세기
test('fish market street hangs string lights between wooden poles on its edges', async () => {
  const { stringLightBulbs } = await import('../src/game/noryangjinStreet.js');
  const world = fakeWorld();
  const out = buildNoryangjinStreet(world);
  const S = NORYANGJIN_STREET, bulbs = stringLightBulbs();
  assert.equal(S.stringPoles.length, 8);
  assert.ok(bulbs.length >= 40, `bulbs along the strings (${bulbs.length})`);
  assert.ok(bulbs.every(([, y]) => y > 2 && y < S.stringLight.h), 'bulbs hang above head height, below the pole tops');
  const mesh = world.scene.children.find((o) => o.name === 'noryangjin-string-lights');
  assert.equal(mesh?.count, bulbs.length, 'one instanced bulb mesh');
  assert.equal(world.landmarkTicks.length, 1, 'night colour tick');
  assert.ok(world.glowSpots.length > 0, 'some bulbs cast a glow at night');
  for (const [x, z] of S.stringPoles) {
    assert.ok(Math.abs(x) > S.path, 'poles stay off the door path');
    assert.ok(x >= S.pave.x0 && x <= S.pave.x1 && z >= S.pave.z0 && z <= S.pave.z1, 'poles stand on the street edge');
  }
  assert.equal(out.colliders.filter((c) => c.type === 'c').length, 8, 'each pole blocks walking');
});
