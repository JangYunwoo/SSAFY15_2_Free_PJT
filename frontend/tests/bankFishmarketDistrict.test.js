import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildBankPlaza, BANK_PLAZA } from '../src/game/bankPlaza.js';
import { buildNoryangjinStreet, NORYANGJIN_STREET } from '../src/game/noryangjinStreet.js';

// 실제 문 자리 (shops.js: 은행 현관 앞 · 수산시장 registerDoor) — 로컬 서버에서 잰 값
const DOORS = { bank: { x: -49, z: 92.52, r: 1.5 }, noryangjin: { x: -35, z: 91.5, r: 1.5 } };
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
  assert.equal(world.scene.children.length, 1, 'all plaza props are one merged mesh');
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
  assert.equal(world.scene.children.length, 2, 'street props + the hand cart');
  const [ox, oz] = out.origin, S = NORYANGJIN_STREET;
  for (let z = -0.5; z <= S.pave.z1; z += 0.25) for (let x = -S.path + 0.3; x <= S.path - 0.3; x += 0.3) {
    assert.ok(!out.colliders.some((c) => blocks(c, ox + x, oz + z, 0.2)), `door path blocked at ${x},${z}`);
  }
  for (const c of out.colliders) {
    assert.ok(c.x0 >= ox + S.pave.x0 - 0.2 && c.x1 <= ox + S.pave.x1 + 0.2 && c.z0 >= oz + S.pave.z0 && c.z1 <= oz + S.pave.z1 + 0.2, `prop stays on the street ${JSON.stringify(c)}`);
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
  const gap = (fx + F.x0) - (bx + B.x1);
  assert.ok(gap > 0.3 && gap < 2, `a thin grass strip between the two (${gap.toFixed(2)})`);
});
