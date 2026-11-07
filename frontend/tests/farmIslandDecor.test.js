import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T } from '../src/game/seoulMap.js';
import { FARM_ISLAND, FARM_PIER, FARM_PLAZA, FARM_TOWER_DOOR, FARM_SHOP_DOOR, FARM_SHOW_FIELD, FARM_SHOW_CAMERA, FARMER_SPOT, onFarmIsland, farmGroundKind } from '../src/game/farmIsland.js';
import { readFileSync } from 'node:fs';
import { FARM_DECOR_PROPS, FARM_DECOR_LAMPS, FARM_ARCH, FARM_STALL_X, ARCH_SIGN_TEXTS, farmDecorColliders, stallLantern } from '../src/game/farmIslandDecor.js';
import { FARM_NIGHT_LAMPS } from '../src/game/farmIslandLights.js';
import { FARM_SHOP, FARM_SHOP_YARD } from '../src/game/farmIsland.js';
import { islandPierLayout } from '../src/game/islandPier.js';

const m = new SeoulMap();
const at = (x, z) => m.i(...m.t(x, z));
const PLAYER = 0.3;
const hits = (c, x, z, r = PLAYER) => (c.type === 'c'
  ? Math.hypot(x - c.x, z - c.z) < c.r + r
  : x > c.x0 - r && x < c.x1 + r && z > c.z0 - r && z < c.z1 + r);
const blocked = (x, z) => farmDecorColliders().some((c) => hits(c, x, z));
// 두 점 사이 직선을 0.1칸마다 걸어 봄
const walkable = ([ax, az], [bx, bz]) => {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.1);
  for (let i = 0; i <= n; i++) { const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n; if (blocked(x, z)) return [x, z]; }
  return null;
};

test('농장섬 소품 · 가로등은 모두 섬 땅 위 (바닷가에서 떨어짐)', () => {
  const { x, z, rx, rz } = FARM_ISLAND;
  for (const p of [...FARM_DECOR_PROPS, ...FARM_DECOR_LAMPS]) {
    assert.ok(onFarmIsland(p.x, p.z), `${p.kind ?? 'lamp'} [${p.x}, ${p.z}] 섬 위`);
    assert.ok(Math.hypot((p.x - x) / rx, (p.z - z) / rz) < 0.85, '바닷가에서 떨어짐');
    assert.notEqual(m.tile[at(p.x, p.z)], T.WATER);
  }
});

test('선착장 → 아치 → 광장 → 빌딩 문 · 상점 문 · 농부 보리까지 걸어갈 수 있음', () => {
  const { land } = islandPierLayout(FARM_PIER);
  const plaza = [FARM_ISLAND.x, (FARM_PLAZA.z0 + FARM_PLAZA.z1) / 2];
  for (const [a, b, what] of [
    [land, [FARM_ARCH.x, FARM_ARCH.z], '선착장 → 아치'],
    [[FARM_ARCH.x, FARM_ARCH.z], plaza, '아치 → 광장 가운데'],
    [plaza, [FARM_TOWER_DOOR.x, FARM_TOWER_DOOR.retZ], '광장 → 빌딩 문'],
    [[FARM_ISLAND.x, FARM_SHOP_DOOR.z], [FARM_SHOP_DOOR.retX, FARM_SHOP_DOOR.z], '흙길 → 울타리 틈 → 상점 문'],
    [plaza, [FARMER_SPOT.x, FARMER_SPOT.z + 0.9], '광장 → 농부 앞'],
  ]) assert.equal(walkable(a, b), null, `${what} 길이 막힘`);
  // 길 가운데 3칸 폭(선착장 → 빌딩)은 통째로 비어 있음
  for (let z = land[1]; z <= FARM_TOWER_DOOR.retZ; z += 0.25) for (const dx of [-1, 0, 1]) assert.equal(blocked(FARM_ISLAND.x + dx, z), false, `길 [${FARM_ISLAND.x + dx}, ${z}]`);
});

test('입구 흙길: 흰 울타리 · 길가 가로등 · 농장섬 팻말 없음 · 아치는 광장 북쪽 끝', () => {
  const src = readFileSync(new URL('../src/game/farmIslandDecor.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /fenceSegments|FARM_FENCE/, '입구 울타리 없음');
  assert.equal(FARM_DECOR_LAMPS.length, 0, '입구 길가 가로등 없음');
  const road = (l) => l.z < FARM_ARCH.z + 0.5 && Math.abs(l.x - FARM_ISLAND.x) < 4;
  assert.deepEqual(FARM_NIGHT_LAMPS.filter(road).map((l) => l.id), [], '선착장 → 아치 길가 밤 가로등 없음');
  assert.doesNotMatch(readFileSync(new URL('../src/game/farmIslandScene.js', import.meta.url), 'utf8'), /signTexture\('농장섬'/, '선착장 농장섬 팻말 없음');
  assert.ok(FARM_ARCH.z <= FARM_PLAZA.z0 && FARM_ARCH.z > FARM_PIER.shore + 5);
});

// 2026-11-06: 들어올 때(선착장 쪽 −z)는 '어서 오세요' · 섬에서 나갈 때(+z)는 '안녕히 가세요'
test('아치 간판: 선착장 쪽은 어서 오세요 · 섬 안쪽은 안녕히 가세요', () => {
  assert.deepEqual(ARCH_SIGN_TEXTS.map(([text, side]) => [text, side]), [['어서 오세요', -1], ['안녕히 가세요', 1]]);
  const src = readFileSync(new URL('../src/game/farmIslandDecor.js', import.meta.url), 'utf8');
  assert.match(src, /for \(const \[text, side\] of ARCH_SIGN_TEXTS\)/, '간판 두 장 모두 그림');
  assert.match(src, /sign\.rotation\.y = side < 0 \? Math\.PI : 0/, '앞면 간판은 선착장 쪽을 봄');
});

// 2026-11-06: 농장 빌딩은 밤에 창 · 유리문 · 온실 · 출입구 벽등이 켜짐
test('농장 빌딩: 밤 불빛 (nightHooks) · 출입구 벽등 빛 번짐 · 창 디테일', () => {
  const src = readFileSync(new URL('../src/game/farmIslandScene.js', import.meta.url), 'utf8');
  assert.match(src, /\(world\.nightHooks \|\|= \[\]\)\.push\(\(k\) => this\.setNight\(k\)\)/, '밤 정도에 맞춰 불빛을 켬');
  assert.match(src, /this\.litMat\.opacity = k \* 0\.92/);
  assert.match(src, /FARM_TOWER_DOOR_LAMPS\) \(world\.glowSpots \|\|= \[\]\)\.push/, '벽등 자리에 빛 번짐');
  assert.match(src, /function windowAt\(M, L,/, '창마다 창틀 · 덧창 · 꽃 상자 · 불빛');
});

test('과일 가판대 둘은 흙길 서쪽에 나란히 서서 길 건너 상점을 봄 · 랜턴이 입구를 밝힘', () => {
  const stalls = FARM_DECOR_PROPS.filter((p) => p.kind === 'stall');
  assert.equal(stalls.length, 2);
  for (const s of stalls) {
    assert.equal(s.x, FARM_STALL_X);
    assert.ok(s.x + 1 < FARM_ISLAND.x - 1.5, '흙길 서쪽 (길 밖)');
    assert.ok(Math.abs(s.ry - Math.PI / 2) < 1e-9, '앞이 동쪽 (+x · 상점 쪽)');
    assert.ok(s.z > FARM_PIER.shore + 3 && s.z < FARM_ARCH.z - 1.5, '선착장과 아치 사이');
    assert.ok(Math.abs(s.z - FARM_SHOP.z) < 2, '상점과 마주봄');
    const [lx, ly, lz] = stallLantern(s);
    assert.ok(lx > s.x && ly > 1.4 && ly < 2, '랜턴은 앞(길 쪽) 차양 밑');
  }
  const near = Math.min(...stalls.map((s) => { const [lx, , lz] = stallLantern(s); return Math.hypot(lx - FARM_ISLAND.x, lz - FARM_PIER.shore); }));
  assert.ok(near < 6.5, `선착장에서 내리면 랜턴 불빛 안 (${near.toFixed(1)}칸)`);
  const [a, b] = stalls.sort((p, q) => p.z - q.z);
  assert.ok(b.z - a.z > 2.3 && b.z - a.z < 3.2, '나란히 (작은 틈)');
  assert.ok(FARM_SHOP_YARD.x0 > FARM_ISLAND.x + 1.5, '상점은 길 건너 동쪽');
});

test('첫 튜토리얼 밭 · 카메라 자리와 농부 둘레는 비움', () => {
  const F = FARM_SHOW_FIELD, C = FARM_SHOW_CAMERA, mid = { x: (F.x + C.x) / 2, z: (F.z + C.z) / 2 };
  for (const p of FARM_DECOR_PROPS) {
    for (const [o, r, what] of [[F, 5, '밭'], [C, 5, '카메라'], [mid, 4, '밭과 카메라 사이']]) {
      assert.ok(Math.hypot(p.x - o.x, p.z - o.z) >= r + p.r, `${p.kind} [${p.x}, ${p.z}] 가 ${what} 자리에 들어감`);
    }
    assert.ok(Math.hypot(p.x - FARMER_SPOT.x, p.z - FARMER_SPOT.z) > p.r + 0.8, `${p.kind} 가 농부와 겹침`);
    assert.ok(Math.hypot(p.x - FARM_SHOP_DOOR.x, p.z - FARM_SHOP_DOOR.z) > p.r + 1.5, `${p.kind} 가 상점 문 E 자리와 겹침`);
  }
});

test('농장섬은 입구 흙길(선착장 → 아치)만 흙 · 나머지 모래 · 보도블록 · 길은 잔디 · 섬 밖 바닥은 그대로', () => {
  const ov = m.groundOverrides.find((o) => o.kind === farmGroundKind);
  assert.ok(ov, '농장섬 바닥 덮어 칠하기가 등록됨');
  const px = FARM_ISLAND.x, pz = (FARM_PLAZA.z0 + FARM_PLAZA.z1) / 2;
  assert.ok(px >= ov.x0 && px < ov.x1 && pz >= ov.z0 && pz < ov.z1);
  assert.equal(m.tile[at(px, pz)], T.PLAZA, '칸은 광장 그대로 (나무가 안 남)');
  assert.equal(farmGroundKind(px, pz, 'plaza'), 'grass');
  assert.equal(farmGroundKind(px, FARM_ISLAND.z - FARM_ISLAND.rz + 3, 'path'), 'dirt', '선착장 → 아치 흙길 (돌 무늬 없는 흙)');
  assert.equal(farmGroundKind(px, FARM_PLAZA.z1 + 2, 'path'), 'grass', '광장 → 빌딩 길은 잔디 (돌길)');
  assert.equal(farmGroundKind(px, pz, 'sand'), 'grass');
  assert.equal(farmGroundKind(px, pz, 'grass'), 'grass');
  assert.equal(farmGroundKind(FARM_ISLAND.x + FARM_ISLAND.rx + 0.5, FARM_ISLAND.z, 'plaza'), 'plaza', '섬 밖 (덮는 범위 가장자리)');
  for (let a = 0; a < 6.28; a += 0.3) { // 바닷가 칸도 모래 없이 잔디
    const ex = FARM_ISLAND.x + Math.cos(a) * (FARM_ISLAND.rx - 0.8), ez = FARM_ISLAND.z + Math.sin(a) * (FARM_ISLAND.rz - 0.8), t = m.tile[at(ex, ez)];
    assert.notEqual(t, T.SAND, `[${ex.toFixed(1)}, ${ez.toFixed(1)}] 모래`);
  }
});
