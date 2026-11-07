import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { Merger } from '../src/game/city.js';
import { buildNonhyeonYard, NONHYEON_YARD } from '../src/game/nonhyeonYard.js';

// Value: protects=논현 가구점 · 홈데코 앞마당이 문 앞 입구 길을 막지 않고 부지 앞 범위 안에 머물며 길가 장식 · 나무 · 가로등을 비킨다; fails_when=소품 · 덤불 충돌체가 입구 길에 걸리거나 마당 밖으로 나감; why_new=새 앞마당; seam=nonhyeonYard.js/shops.js; no_claim=픽셀 배치
const L = { x: 40, z: 80 };
const fakeCtx = () => {
  const world = { colliders: [] }, g = new THREE.Group();
  return {
    l: L, M: new Merger(), world, g,
    col: (x0, x1, z0, z1) => world.colliders.push({ type: 'r', x0, x1, z0, z1 }),
    colC: (x, z, r) => world.colliders.push({ type: 'c', x, z, r }),
    add: (o) => g.add(o),
  };
};
const blocks = (c, x, z, pad) => (c.type === 'c' ? Math.hypot(c.x - x, c.z - z) < c.r + pad : x > c.x0 - pad && x < c.x1 + pad && z > c.z0 - pad && z < c.z1 + pad);

for (const kind of ['furniture', 'homedecor', 'salon']) {
  test(`${kind} yard keeps the entrance path clear and stays inside its yard`, () => {
    const ctx = fakeCtx(), Y = NONHYEON_YARD[kind];
    const out = buildNonhyeonYard(ctx, kind);
    assert.ok(out.bushes.length >= Y.bushes.length * 3, 'camellia bushes are drawn');
    if (kind === 'furniture') assert.equal(out.shrubs.length, 0, 'no border shrubs in front of the furniture shop');
    else assert.ok(out.shrubs.length > 0, 'border shrubs are drawn');
    // 문 E 자리(z 2.6)부터 마당 앞 끝까지 입구 길 (|x| ≤ 0.4 · 아치 기둥 사이 1.28) 에 충돌체 없음
    for (let z = 2.2; z <= Y.area.z1; z += 0.2) for (const x of [-0.4, 0, 0.4]) {
      assert.ok(!out.colliders.some((c) => blocks(c, x, z, 0.2)), `${kind} entrance blocked at ${x},${z}`);
    }
    // 모든 충돌체는 마당 범위 안 (옆 차도 · 이웃 건물 쪽으로 나가지 않음)
    const { x0, x1, z0, z1 } = Y.area;
    for (const c of out.colliders) {
      const [a, b, p, q] = c.type === 'c' ? [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r] : [c.x0, c.x1, c.z0, c.z1];
      assert.ok(a >= x0 - 0.3 && b <= x1 + 0.3 && p >= z0 - 0.3 && q <= z1 + 0.3, `${kind} prop outside the yard ${JSON.stringify(c)}`);
    }
    // 섬 나무 · 길가 소품 · 꽃 · 가로등이 마당을 비킴
    for (const key of ['propClear', 'flowerClear', 'viewClear', 'lampClear']) {
      assert.ok(ctx.world[key].some((c) => Math.hypot(c.x - L.x, c.z - (L.z + 4.5)) < 1.5), `${kind} ${key} covers the front yard`);
    }
  });
}

// 홈데코: 네모난 보도블록 위에 견본 · 팬지 화분 · 징검다리 · 양옆 푸른 보라 꽃 덤불 한 줄 · 건물 뒤 벚꽃나무 (아치는 없음)
test('home decor sits on a square paving lined by violet flower bushes, with planters and a cherry tree', () => {
  const Y = NONHYEON_YARD.homedecor, P = Y.pave;
  const on = (x, z) => x >= P.x0 && x <= P.x1 && z >= P.z0 && z <= P.z1;
  for (const o of [Y.chips, Y.rolls, Y.tiles]) assert.ok(on(o.x, o.z), `decor on the paving ${JSON.stringify(o)}`);
  // 팬지 화분: 양쪽 둘씩 · 견본(판 · 타일) 바로 앞
  assert.equal(Y.planters.filter(([x]) => x < 0).length, 2);
  assert.equal(Y.planters.filter(([x]) => x > 0).length, 2);
  assert.ok(Y.planters.every(([x, z]) => on(x, z) && z > Y.chips.z && z > Y.tiles.z && Math.abs(x) > Y.gate));
  // 징검다리: 문 앞에서 앞 풀숲 틈을 지나 잔디까지 · 입구 길 안
  assert.ok(Y.stones[0][1] < 3.3 && Y.stones.at(-1)[1] > Y.shrubZ + 0.4 && Y.stones.every(([x]) => Math.abs(x) < Y.gate - 0.4));
  // 양옆 덤불 한 줄 (같은 x) · 보도블록 앞뒤 끝을 덮음 · 보라 꽃
  for (const sx of [-1, 1]) {
    const row = Y.bushes.filter((b) => Math.sign(b.x) === sx);
    assert.equal(row.length, 5, 'five bushes long');
    assert.ok(row.every((b) => b.x === row[0].x), 'one straight row per side');
    assert.ok(Math.abs(row[0].x) > P.x1 && row[0].z < P.z0 + 1 && row.at(-1).z > P.z1 - 1.2);
  }
  assert.equal(Y.petals, 'violet');
  assert.ok(!('arch' in Y), 'the rose arch is gone');
  const ctx = fakeCtx(); ctx.world.treeList = [];
  const out = buildNonhyeonYard(ctx, 'homedecor');
  assert.deepEqual(out.trees.map((t) => [t.kind, t.garden]), [['maple', true]], 'one cherry tree (maple = blossom) planted on purpose');
  assert.ok(out.trees[0].z < L.z - 1.7 && out.trees[0].x < L.x, 'behind the building on the left');
});

test('seongsu camellia keeps its pink petals by default and takes a violet palette', async () => {
  const { CAMELLIA_PINK, CAMELLIA_VIOLET } = await import('../src/game/seongsuYard.js');
  assert.deepEqual([...CAMELLIA_PINK], ['#f9b6cd', '#f48fb3', '#e86f9c']);
  assert.equal(CAMELLIA_VIOLET.length, 3);
});

test('shops.js builds each Nonhyeon yard inside its own shop builder', () => {
  const shops = readFileSync(new URL('../src/game/shops.js', import.meta.url), 'utf8');
  assert.match(shops, /furniture\(ctx\) \{[\s\S]*?buildNonhyeonYard\(ctx, 'furniture'\);[\s\S]*?\n {2}\},/);
  assert.match(shops, /homedecor\(ctx\) \{[\s\S]*?buildNonhyeonYard\(ctx, 'homedecor'\);[\s\S]*?\n {2}\},/);
  assert.match(shops, /salon\(ctx\) \{[\s\S]*?buildNonhyeonYard\(ctx, 'salon'\);[\s\S]*?\n {2}\},/, 'Hongdae salon gets the same yard');
  assert.doesNotMatch(shops, /M\.box\(0\.5, 0\.08, 0\.5, '#c99468', 2\.7/, 'old wooden chair replaced by the table set');
});

// Value: protects=홍대 미용실도 홈데코처럼 네모난 보도블록 · 양옆 보라 꽃 덤불 한 줄(5개) · 앞 풀숲 · 돌 징검다리 · 팬지 화분 넷 · 뒤 벚꽃나무; fails_when=미용실 마당 배치가 빠지거나 꽃 색이 바뀜; why_new=미용실 앞마당; seam=nonhyeonYard.js; no_claim=픽셀 배치
test('Hongdae salon yard: square paving, violet flower rows, stepping stones, pansy planters', () => {
  const Y = NONHYEON_YARD.salon, P = Y.pave;
  assert.equal(Y.petals, 'violet');
  for (const sx of [-1, 1]) {
    const row = Y.bushes.filter((b) => Math.sign(b.x) === sx);
    assert.equal(row.length, 5);
    assert.ok(row.every((b) => b.x === row[0].x && Math.abs(b.x) > P.x1));
  }
  assert.equal(Y.planters.length, 4);
  assert.ok(Y.planters.every(([x, z]) => z <= P.z1 && Math.abs(x) > Y.gate));
  assert.ok(Y.stones.at(-1)[1] > Y.shrubZ + 0.4 && Y.stones.every(([x]) => Math.abs(x) < Y.gate - 0.4), 'stones run out through the gate');
  const ctx = fakeCtx(); ctx.world.treeList = [];
  const out = buildNonhyeonYard(ctx, 'salon');
  assert.equal(out.trees.length, 1, 'cherry tree behind the salon');
});
