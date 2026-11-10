import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T, WK } from '../src/game/seoulMap.js';
import {
  FARM_ISLAND, FARM_PIER, FARM_PLAZA, FARM_TOWER_YARD, FARM_SHOP_YARD, FARM_SHOW_FIELD, FARM_SHOW_CAMERA,
  FARM_RIVER_LINE, FARM_RIVER_HALF, farmRiverDist, farmRiverX, onFarmIsland, onFarmRiver,
} from '../src/game/farmIsland.js';
import { FARM_DECOR_PROPS, FARM_DECOR_LAMPS, farmDecorColliders } from '../src/game/farmIslandDecor.js';
import {
  FARM_WINDMILL, FARM_POND, FARM_SILO, FARM_HAY, FARM_HIVES, FARM_ORCHARD, FARM_CRATES, FARM_SCARECROW,
  FARM_DECOR_FIELD, FARM_COOP_YARD, FARM_PEN, farmCountrysideColliders,
} from '../src/game/farmIslandCountryside.js';
import { FARM_NIGHT_LAMPS, farmLightColliders } from '../src/game/farmIslandLights.js';
import { FARM_BRIDGES, FARM_ARCH_BRIDGE, FARM_WOOD_BRIDGE, FARM_STONE_PATHS, farmBridgeY, bridgeWalkRects, bridgeColliders, stonesAlong, bankDecor } from '../src/game/farmIslandRiver.js';
import { groundMasks, surfacePassable, visibleTerrain } from '../src/game/terrainSurface.js';
import { islandPierLayout } from '../src/game/islandPier.js';

const m = new SeoulMap();
const { x: CX, z: CZ, rx: RX, rz: RZ } = FARM_ISLAND;
const at = (x, z) => m.i(...m.t(x, z));
const rectDist = ({ x0, x1, z0, z1 }, x, z) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
const H = FARM_RIVER_HALF;

test('하천은 섬 서쪽 1/3 을 북쪽 바다에서 남쪽 바다까지 흐르고 칸은 지천 물', () => {
  const [n, s] = [FARM_RIVER_LINE[0], FARM_RIVER_LINE.at(-1)];
  assert.ok(!onFarmIsland(...n) && !onFarmIsland(...s), '양 끝은 바다');
  for (const [x] of FARM_RIVER_LINE) assert.ok(x > CX - RX + 12 && x < CX - 6, `x ${x.toFixed(1)} 는 서쪽 1/3 부근`);
  let water = 0;
  for (const [x, z] of FARM_RIVER_LINE) {
    if (Math.hypot((x - CX) / RX, (z - CZ) / RZ) > 0.95) continue; // 어귀 (해안 칸)
    const k = at(x, z);
    assert.equal(m.tile[k], T.WATER, `[${x.toFixed(1)}, ${z.toFixed(1)}] 물`);
    assert.equal(m.wk[k], WK.STREAM, '지천 물 (배 바다가 아님)');
    water++;
  }
  assert.ok(water > 150);
  assert.ok(farmRiverX(50) > CX - RX && farmRiverX(50) < FARM_PLAZA.x0 - H - 0.5);
});

test('하천은 광장 · 빌딩 마당 · 상점 마당 · 선착장 길 · 튜토리얼 자리에서 떨어짐', () => {
  const path = { x0: CX - 1.5, x1: CX + 1.5, z0: CZ - RZ, z1: FARM_TOWER_YARD.z0 };
  for (const [name, r] of Object.entries({ plaza: FARM_PLAZA, towerYard: FARM_TOWER_YARD, shopYard: FARM_SHOP_YARD, path })) {
    for (const [x, z] of FARM_RIVER_LINE) assert.ok(rectDist(r, x, z) > H + 0.6, `${name} 에 하천이 붙음 [${x.toFixed(1)}, ${z.toFixed(1)}]`);
  }
  assert.ok(Math.min(...FARM_RIVER_LINE.map(([x, z]) => Math.hypot(x - FARM_PIER.x, z - FARM_PIER.shore))) > 8, '선착장 · 수상택시 항로와 떨어짐');
  for (const o of [FARM_SHOW_FIELD, FARM_SHOW_CAMERA]) assert.ok(farmRiverDist(o.x, o.z) > 10, '튜토리얼 농장 장면과 멂');
});

test('소품 · 나무 · 가로등 · 울타리 마당은 물에 빠지지 않음', () => {
  const spots = [
    ...FARM_DECOR_PROPS.map((p) => [p.kind, p.x, p.z, p.r]), ...FARM_DECOR_LAMPS.map((l) => ['lamp', l.x, l.z, 0.3]), ...FARM_NIGHT_LAMPS.map((l) => [l.id, l.x, l.z, 0.4]),
    ['windmill', FARM_WINDMILL.x, FARM_WINDMILL.z, FARM_WINDMILL.r + 1.1], ['pond', FARM_POND.x, FARM_POND.z, FARM_POND.rx], ['silo', FARM_SILO.x, FARM_SILO.z, FARM_SILO.r],
    ['scarecrow', FARM_SCARECROW.x, FARM_SCARECROW.z, 0.4], ...FARM_HAY.map((h) => ['hay', h.x, h.z, h.r]), ...FARM_HIVES.map((h) => ['hive', h.x, h.z, h.r + 0.5]),
    ...FARM_ORCHARD.map((t) => ['tree', t.x, t.z, 1.3]), ...FARM_CRATES.map((c) => ['crate', c.x, c.z, c.r]),
  ];
  for (const [name, x, z, r] of spots) assert.ok(farmRiverDist(x, z) > H + r, `${name} [${x}, ${z}] 가 하천에 걸림 (${(farmRiverDist(x, z) - H).toFixed(2)})`);
  for (const [name, rc] of Object.entries({ field: FARM_DECOR_FIELD, coopYard: FARM_COOP_YARD, pen: FARM_PEN })) {
    for (const [x, z] of FARM_RIVER_LINE) assert.ok(rectDist(rc, x, z) > H + 1, `${name} 가 하천에 걸림`);
  }
});

test('다리 둘은 양 끝이 땅 · 가운데가 물 위 · 끝은 땅 높이, 가운데는 다리 높이', () => {
  assert.equal(FARM_BRIDGES.length, 2);
  for (const b of FARM_BRIDGES) {
    const rx = farmRiverX(b.z);
    assert.ok(b.x0 < rx - H - 0.8 && b.x1 > rx + H + 0.8, '둑 너머까지 걸침');
    for (const x of [b.x0, b.x1]) { assert.ok(!onFarmRiver(x, b.z) && m.tile[at(x, b.z)] !== T.WATER, '끝은 땅'); assert.ok(farmBridgeY(x, b.z) < 0.02, '끝 높이 = 땅'); }
    for (const dz of [-b.hw + 0.15, 0, b.hw - 0.15]) assert.ok(onFarmRiver(rx, b.z + dz), '가운데 밑은 물');
    assert.ok(Math.abs(farmBridgeY((b.x0 + b.x1) / 2, b.z) - b.h) < 1e-6);
    assert.equal(farmBridgeY((b.x0 + b.x1) / 2, b.z + b.hw + 0.5), null, '다리 옆은 다리 높이 아님');
  }
  assert.ok(FARM_ARCH_BRIDGE.h > FARM_WOOD_BRIDGE.h, '아치 돌다리가 더 높이 휨');
  assert.ok(FARM_ARCH_BRIDGE.x1 <= FARM_PLAZA.x0, '아치 돌다리 동쪽 끝은 광장 서쪽 가장자리');
});

test('돌길은 물에 빠지지 않고 다리 끝 · 문 앞으로 이어짐', () => {
  assert.ok(FARM_STONE_PATHS.length >= 8);
  for (const p of FARM_STONE_PATHS) for (const [x, z] of stonesAlong(p.pts)) {
    assert.ok(onFarmIsland(x, z), `${p.name} 돌 [${x.toFixed(1)}, ${z.toFixed(1)}] 섬 밖`);
    assert.ok(farmRiverDist(x, z) > H + 0.25, `${p.name} 돌 [${x.toFixed(1)}, ${z.toFixed(1)}] 물 위`);
  }
  const ends = FARM_STONE_PATHS.flatMap((p) => [p.pts[0], p.pts.at(-1)]);
  for (const b of FARM_BRIDGES) for (const x of [b.x0, b.x1]) assert.ok(ends.some(([ex, ez]) => Math.hypot(ex - x, ez - b.z) < 1), `다리 끝 [${x}, ${b.z}] 에 돌길이 닿음`);
});

test('강 건너편(과수원 · 풍차)은 다리로만 갈 수 있음', () => {
  const { land, stream } = groundMasks(m);
  const cols = [...farmDecorColliders(), ...farmCountrysideColliders(), ...farmLightColliders(), ...bridgeColliders()];
  const blocked = (x, z) => cols.some((c) => (c.type === 'c' ? Math.hypot(x - c.x, z - c.z) < c.r + 0.3 : x > c.x0 - 0.3 && x < c.x1 + 0.3 && z > c.z0 - 0.3 && z < c.z1 + 0.3));
  const reach = (walkRects) => { // 0.5칸 격자 넓이 우선 탐색: 광장에서 출발
    const S = 0.5, x0 = CX - RX, z0 = CZ - RZ, nx = Math.ceil((2 * RX) / S), nz = Math.ceil((2 * RZ) / S);
    const ok = (i, j) => { const x = x0 + i * S, z = z0 + j * S; return onFarmIsland(x, z) && surfacePassable(m, land, stream, x, z, 0.3, false, walkRects) && !blocked(x, z); };
    const seen = new Uint8Array(nx * nz), q = [];
    const si = Math.round((CX - x0) / S), sj = Math.round(((FARM_PLAZA.z0 + FARM_PLAZA.z1) / 2 - z0) / S);
    seen[sj * nx + si] = 1; q.push([si, sj]);
    while (q.length) {
      const [i, j] = q.pop();
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= nx || b >= nz || seen[b * nx + a] || !ok(a, b)) continue;
        seen[b * nx + a] = 1; q.push([a, b]);
      }
    }
    return (x, z) => seen[Math.round((z - z0) / S) * nx + Math.round((x - x0) / S)] === 1;
  };
  const withBridges = reach(bridgeWalkRects()), without = reach([]);
  const west = [[FARM_HIVES[0].x + 1, FARM_HIVES[0].z + 1], [FARM_WINDMILL.x, FARM_WINDMILL.z - FARM_WINDMILL.r - 0.8], [FARM_ORCHARD[0].x + 1.2, FARM_ORCHARD[0].z + 2]];
  for (const [x, z] of west) {
    assert.equal(withBridges(x, z), true, `[${x}, ${z}] 다리로 감`);
    assert.equal(without(x, z), false, `[${x}, ${z}] 다리 없이는 못 감 (하천이 섬을 가름)`);
  }
  const { land: [lx, lz] } = islandPierLayout(FARM_PIER);
  assert.equal(withBridges(lx, lz + 1), true, '선착장에서 광장까지는 그대로');
});

test('물 위로 떠 보이는 것 없음: 둑 꾸밈 · 돌길 · 소품 · 가로등은 그려진 땅 위 · 연잎만 수면', () => {
  const { land, stream } = groundMasks(m);
  const ground = (x, z, r) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, -r * 0.7]].every(([dx, dz]) => visibleTerrain(m, land, stream, x + dx, z + dz));
  const deco = bankDecor();
  const bank = deco.filter((d) => d.kind !== 'lily');
  assert.ok(bank.length >= 10 && bank.length <= 40, `둑 꾸밈 ${bank.length} 무리 (너무 빽빽하지 않게)`);
  const gaps = bank.map((d) => Math.min(...bank.filter((e) => e !== d).map((e) => Math.hypot(e.x - d.x, e.z - d.z))));
  assert.ok(new Set(gaps.map((g) => g.toFixed(1))).size > bank.length / 3, '간격이 들쭉날쭉 (일정한 줄이 아님)');
  for (const d of deco) {
    if (d.kind === 'lily') assert.equal(visibleTerrain(m, land, stream, d.x, d.z), false, `연잎 [${d.x.toFixed(1)}, ${d.z.toFixed(1)}] 물 위`);
    else assert.ok(ground(d.x, d.z, 0.45), `${d.kind} [${d.x.toFixed(1)}, ${d.z.toFixed(1)}] 가 물 위에 뜸`);
  }
  for (const p of FARM_STONE_PATHS) for (const [x, z] of stonesAlong(p.pts)) assert.ok(ground(x, z, 0.28), `${p.name} 돌 [${x.toFixed(1)}, ${z.toFixed(1)}] 물 위`);
  const spots = [
    ...FARM_DECOR_PROPS.map((p) => [p.kind, p.x, p.z, p.r]), ...FARM_DECOR_LAMPS.map((l) => ['lamp', l.x, l.z, 0.3]), ...FARM_NIGHT_LAMPS.map((l) => [l.id, l.x, l.z, 0.3]),
    ['windmill', FARM_WINDMILL.x, FARM_WINDMILL.z, FARM_WINDMILL.r + 1.1], ['silo', FARM_SILO.x, FARM_SILO.z, FARM_SILO.r], ...FARM_HAY.map((h) => ['hay', h.x, h.z, h.r]),
    ...FARM_HIVES.map((h) => ['hive', h.x, h.z, h.r + 0.5]), ...FARM_ORCHARD.map((t) => ['tree', t.x, t.z, 1.3]), ...FARM_CRATES.map((c) => ['crate', c.x, c.z, c.r]),
    ...FARM_BRIDGES.flatMap((b) => [b.x0 + 0.15, b.x1 - 0.15].flatMap((x) => [-1, 1].map((s) => ['다리 끝 기둥', x, b.z + s * (b.hw - 0.06), 0.15]))),
  ];
  for (const [name, x, z, r] of spots) assert.ok(ground(x, z, r), `${name} [${x}, ${z}] 가 물 위에 뜸`);
});
