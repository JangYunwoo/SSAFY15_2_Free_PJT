import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T } from '../src/game/seoulMap.js';
import { FARM_ISLAND, FARM_PIER, FARM_PLAZA, FARM_TOWER_YARD, FARM_TOWER_DOOR, FARM_SHOP_YARD, FARM_SHOP_DOOR, FARM_SHOW_FIELD, FARM_SHOW_CAMERA, FARMER_SPOT } from '../src/game/farmIsland.js';
import { farmDecorColliders, FARM_DECOR_PROPS } from '../src/game/farmIslandDecor.js';
import {
  FARM_WINDMILL, FARM_POND, FARM_SILO, FARM_HAY, FARM_ORCHARD, FARM_HIVES, FARM_DECOR_FIELD, FARM_FIELD_ROWS, FARM_SCARECROW,
  FARM_COOP_YARD, FARM_COOP, FARM_PEN, FARM_CHICKENS, FARM_SHEEP, farmCountrysideColliders, penSides, fieldStage,
  FARM_CRATES, FARM_CHICKS, FARM_LAMBS, FIELD_CROPS, fieldCrop, treeFruitSpots, ORCHARD_TREE_SCALE, ORCHARD_FRUITS,
} from '../src/game/farmIslandCountryside.js';
import { islandPierLayout } from '../src/game/islandPier.js';

const m = new SeoulMap();
const { x: CX, z: CZ, rx: RX, rz: RZ } = FARM_ISLAND;
const ell = (x, z) => Math.hypot((x - CX) / RX, (z - CZ) / RZ);
const rects = { field: FARM_DECOR_FIELD, coopYard: FARM_COOP_YARD, pen: FARM_PEN };
const corners = ({ x0, x1, z0, z1 }) => [[x0, z0], [x1, z0], [x0, z1], [x1, z1]];
// 동그라미로 본 큰 소품 (가운데 · 반지름)
const spots = [
  ['windmill', FARM_WINDMILL.x, FARM_WINDMILL.z, FARM_WINDMILL.r + 0.4],
  ['pond', FARM_POND.x, FARM_POND.z, FARM_POND.rx + 0.4],
  ['silo', FARM_SILO.x, FARM_SILO.z, FARM_SILO.r],
  ['scarecrow', FARM_SCARECROW.x, FARM_SCARECROW.z, 0.7],
  ...FARM_HAY.map((h, i) => [`hay${i}`, h.x, h.z, 0.6]),
  ...FARM_HIVES.map((h, i) => [`hive${i}`, h.x, h.z, 0.5]),
  ...FARM_ORCHARD.map((t, i) => [`tree${i}`, t.x, t.z, 1.1]),
  ...FARM_CRATES.map((c, i) => [`crate${i}`, c.x, c.z, c.r]),
];
const rectDist = ({ x0, x1, z0, z1 }, x, z) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
const hits = (c, x, z, r = 0.3) => (c.type === 'c' ? Math.hypot(x - c.x, z - c.z) < c.r + r : x > c.x0 - r && x < c.x1 + r && z > c.z0 - r && z < c.z1 + r);
const all = [...farmDecorColliders(), ...farmCountrysideColliders()];
const blocked = (x, z) => all.some((c) => hits(c, x, z));
const walkable = ([ax, az], [bx, bz]) => {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.1);
  for (let i = 0; i <= n; i++) { const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n; if (blocked(x, z)) return [x.toFixed(2), z.toFixed(2)]; }
  return null;
};

test('풍차 · 연못 · 과수원 · 밭 · 목장은 모두 섬 안쪽 (바닷가에서 떨어짐) · 땅 위', () => {
  for (const [name, x, z, r] of spots) {
    assert.ok(ell(x, z) + r / Math.min(RX, RZ) < 0.9, `${name} [${x}, ${z}] 바닷가에 너무 가까움`);
    assert.notEqual(m.tile[m.i(...m.t(x, z))], T.WATER);
  }
  for (const [name, r] of Object.entries(rects)) for (const [x, z] of corners(r)) assert.ok(ell(x, z) < 0.85, `${name} 모서리 [${x}, ${z}]`);
  assert.ok(FARM_ORCHARD.length >= 10, `과수원 나무 ${FARM_ORCHARD.length} 그루`);
});

test('꾸민 자리는 길 · 광장 · 상점 · 빌딩 마당과 겹치지 않음', () => {
  const path = { x0: CX - 1.5, x1: CX + 1.5, z0: CZ - RZ, z1: FARM_TOWER_YARD.z0 };
  for (const [area, a] of Object.entries({ plaza: FARM_PLAZA, towerYard: FARM_TOWER_YARD, shopYard: FARM_SHOP_YARD, path })) {
    for (const [name, x, z, r] of spots) assert.ok(rectDist(a, x, z) > r, `${name} 가 ${area} 에 걸림`);
    for (const [name, r] of Object.entries(rects)) {
      const gap = Math.max(a.x0 - r.x1, r.x0 - a.x1, a.z0 - r.z1, r.z0 - a.z1);
      assert.ok(gap > 0.5, `${name} 가 ${area} 에 걸림 (${gap.toFixed(2)})`);
    }
  }
});

test('첫 튜토리얼 밭 · 카메라 자리는 여전히 비어 있음', () => {
  const F = FARM_SHOW_FIELD, C = FARM_SHOW_CAMERA, mid = { x: (F.x + C.x) / 2, z: (F.z + C.z) / 2 };
  for (const [o, r, what] of [[F, 5, '밭'], [C, 5, '카메라'], [mid, 4, '밭과 카메라 사이']]) {
    for (const [name, x, z, pr] of spots) assert.ok(Math.hypot(x - o.x, z - o.z) >= r + pr, `${name} 가 튜토리얼 ${what} 자리에 들어감`);
    for (const [name, rc] of Object.entries(rects)) assert.ok(rectDist(rc, o.x, o.z) >= r, `${name} 가 튜토리얼 ${what} 자리에 들어감`);
  }
});

test('큰 소품끼리 · 1단계 장터 소품과 겹치지 않음', () => {
  const list = [...spots, ...FARM_DECOR_PROPS.map((p, i) => [`${p.kind}${i}`, p.x, p.z, p.r])];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const [a, ax, az, ar] = list[i], [b, bx, bz, br] = list[j];
    assert.ok(Math.hypot(ax - bx, az - bz) >= ar + br, `${a} · ${b} 겹침`);
  }
  for (const [name, x, z, r] of spots) for (const [rn, rc] of Object.entries(rects)) assert.ok(rectDist(rc, x, z) >= r, `${name} 가 ${rn} 에 걸림`);
  const [[a, b]] = [[FARM_COOP_YARD, FARM_PEN]];
  assert.ok(b.z0 - a.z1 >= 2, '닭장 마당과 양 목장 사이 지나갈 틈');
});

test('선착장 → 광장 → 빌딩 문 · 상점 문 · 농부 길은 여전히 트여 있고 목장 문으로 들어갈 수 있음', () => {
  const { land } = islandPierLayout(FARM_PIER);
  const plaza = [CX, (FARM_PLAZA.z0 + FARM_PLAZA.z1) / 2];
  for (const [a, b, what] of [
    [land, plaza, '선착장 → 광장'],
    [plaza, [FARM_TOWER_DOOR.x, FARM_TOWER_DOOR.retZ], '광장 → 빌딩 문'],
    [[FARM_ISLAND.x, FARM_SHOP_DOOR.z], [FARM_SHOP_DOOR.retX, FARM_SHOP_DOOR.z], '흙길 → 상점 문'],
    [plaza, [FARMER_SPOT.x, FARMER_SPOT.z + 0.9], '광장 → 농부 앞'],
  ]) assert.equal(walkable(a, b), null, `${what} 길이 막힘`);
  for (const yard of [FARM_COOP_YARD, FARM_PEN]) { // 서쪽 울타리 가운데 틈으로 드나듦
    const zm = (yard.z0 + yard.z1) / 2;
    assert.equal(walkable([yard.x0 - 1.5, zm], [yard.x0 + 1.2, zm]), null, '목장 문');
    assert.equal(penSides(yard).length, 5, '네 변 중 서쪽은 문 틈으로 둘');
  }
});

test('닭은 닭장 마당 · 양은 목장 안 · 닭장 집과 울타리에 겹치지 않음', () => {
  const inside = (r, a, pad) => a.x > r.x0 + pad && a.x < r.x1 - pad && a.z > r.z0 + pad && a.z < r.z1 - pad;
  for (const c of FARM_CHICKENS) {
    assert.ok(inside(FARM_COOP_YARD, c, 0.4), `닭 [${c.x}, ${c.z}]`);
    assert.ok(rectDist({ x0: FARM_COOP.x - FARM_COOP.w / 2, x1: FARM_COOP.x + FARM_COOP.w / 2, z0: FARM_COOP.z - FARM_COOP.d / 2, z1: FARM_COOP.z + FARM_COOP.d / 2 }, c.x, c.z) > 1.2, '닭장 집 · 경사로 앞');
  }
  for (const s of FARM_SHEEP) assert.ok(inside(FARM_PEN, s, 0.7), `양 [${s.x}, ${s.z}]`);
  for (const s of FARM_LAMBS) assert.ok(inside(FARM_PEN, s, 0.5), `새끼 양 [${s.x}, ${s.z}]`);
  for (const k of FARM_CHICKS) { // 병아리는 암탉 둘레 반지름 r 을 돌아도 마당 안
    const h = FARM_CHICKENS[k.hen];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) assert.ok(inside(FARM_COOP_YARD, { x: h.x + dx * k.r, z: h.z + dz * k.r }, 0.3), '병아리');
  }
  assert.ok(inside(FARM_COOP_YARD, FARM_COOP, FARM_COOP.d / 2), '닭장 집은 마당 안');
});

test('장식 밭은 텃밭 작물 에셋으로 서쪽부터 새싹 → 자라는 중 → 수확 · 북쪽부터 딸기 · 상추 · 토마토 두 줄씩', () => {
  assert.deepEqual(Array.from({ length: FARM_FIELD_ROWS }, (_, i) => fieldStage(i)), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual(Array.from({ length: FARM_FIELD_ROWS }, (_, j) => fieldCrop(j)), ['STRAWBERRY', 'STRAWBERRY', 'LETTUCE', 'LETTUCE', 'TOMATO', 'TOMATO']);
  assert.deepEqual(FIELD_CROPS, ['STRAWBERRY', 'LETTUCE', 'TOMATO'], '농장 빌딩 텃밭 작물 (cropModels.js)');
});

test('과일나무: 섬 나무에 사과 · 귤 · 복숭아가 수관 둘레에 매달림 (땅에 안 박히고 줄기와 안 겹침)', () => {
  assert.deepEqual([...new Set(ORCHARD_FRUITS)].sort(), ['orange', 'peach', 'redApple']);
  for (const t of FARM_ORCHARD) {
    assert.ok(ORCHARD_FRUITS.includes(t.fruit));
    for (const f of treeFruitSpots(t)) {
      const d = Math.hypot(f.x - t.x, f.z - t.z), s = ORCHARD_TREE_SCALE;
      assert.ok(f.y > 1.2 * s && f.y < 3.4 * s, `높이 ${f.y.toFixed(2)} 는 수관 안`);
      assert.ok(d > 0.6 * s && d < 1.7 * s, `줄기에서 ${d.toFixed(2)} (수관 둘레)`);
    }
  }
});
