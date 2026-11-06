import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T } from '../src/game/seoulMap.js';
import { FARM_ISLAND, FARM_PIER, FARM_PLAZA, FARM_TOWER_YARD, FARM_TOWER_DOOR, FARM_SHOP_YARD, FARM_SHOP_DOOR, FARM_SHOW_FIELD, FARM_SHOW_CAMERA, FARMER_SPOT } from '../src/game/farmIsland.js';
import { FARM_DECOR_PROPS, FARM_DECOR_LAMPS, FARM_ARCH, farmDecorColliders, stallLantern } from '../src/game/farmIslandDecor.js';
import {
  FARM_WINDMILL, FARM_POND, FARM_SILO, FARM_HAY, FARM_HIVES, FARM_ORCHARD, FARM_CRATES, FARM_SCARECROW,
  FARM_DECOR_FIELD, FARM_COOP_YARD, FARM_PEN, farmCountrysideColliders,
} from '../src/game/farmIslandCountryside.js';
import { FARM_NIGHT_LAMPS, LAMP_R, FESTOON_POLES, farmLightColliders, festoonPoints } from '../src/game/farmIslandLights.js';
import { islandPierLayout } from '../src/game/islandPier.js';

const m = new SeoulMap();
const { x: CX, z: CZ, rx: RX, rz: RZ } = FARM_ISLAND;
const rectDist = ({ x0, x1, z0, z1 }, x, z) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
const lamps = [...FARM_NIGHT_LAMPS, ...FARM_DECOR_LAMPS.map((l, i) => ({ ...l, id: `decor${i}` }))];

test('가로등은 섬 땅 위 · 바닷가에서 떨어짐 · 이름이 겹치지 않음', () => {
  assert.ok(FARM_NIGHT_LAMPS.length >= 18, `가로등 ${FARM_NIGHT_LAMPS.length} 개`);
  assert.equal(new Set(FARM_NIGHT_LAMPS.map((l) => l.id)).size, FARM_NIGHT_LAMPS.length);
  for (const l of FARM_NIGHT_LAMPS) {
    assert.ok(Math.hypot((l.x - CX) / RX, (l.z - CZ) / RZ) < 0.85, `${l.id} 바닷가에 너무 가까움`);
    assert.notEqual(m.tile[m.i(...m.t(l.x, l.z))], T.WATER, `${l.id} 물 위`);
    assert.ok(['basic', 'garden'].includes(l.kind));
  }
});

test('가로등은 길 · 문 앞 · 농부 · 튜토리얼 밭과 카메라 자리를 비움', () => {
  const path = { x0: CX - 1.5, x1: CX + 1.5, z0: CZ - RZ, z1: FARM_TOWER_YARD.z0 };
  const F = FARM_SHOW_FIELD, C = FARM_SHOW_CAMERA, mid = { x: (F.x + C.x) / 2, z: (F.z + C.z) / 2 };
  for (const l of FARM_NIGHT_LAMPS) {
    assert.ok(rectDist(path, l.x, l.z) > 0.6, `${l.id} 가 선착장 → 빌딩 길 위`);
    for (const [o, r, what] of [[F, 5, '튜토리얼 밭'], [C, 5, '튜토리얼 카메라'], [mid, 4, '밭과 카메라 사이']]) assert.ok(Math.hypot(l.x - o.x, l.z - o.z) >= r, `${l.id} 가 ${what} 자리`);
    for (const [px, pz, what] of [[FARM_TOWER_DOOR.x, FARM_TOWER_DOOR.retZ, '빌딩 문'], [FARM_SHOP_DOOR.retX, FARM_SHOP_DOOR.z, '상점 문'], [FARMER_SPOT.x, FARMER_SPOT.z, '농부']]) {
      assert.ok(Math.hypot(l.x - px, l.z - pz) > 1.2, `${l.id} 가 ${what} 앞`);
    }
    assert.ok(rectDist(FARM_SHOP_YARD, l.x, l.z) > 0.2 || l.z < FARM_SHOP_YARD.z0, `${l.id} 가 상점 마당 안`);
  }
});

test('가로등은 소품 · 나무 · 울타리 · 연못에 겹치지 않음', () => {
  const spots = [
    ...FARM_DECOR_PROPS.map((p) => [p.kind, p.x, p.z, p.r]),
    ['windmill', FARM_WINDMILL.x, FARM_WINDMILL.z, FARM_WINDMILL.r + 0.8], ['pond', FARM_POND.x, FARM_POND.z, FARM_POND.rx + 0.4], ['silo', FARM_SILO.x, FARM_SILO.z, FARM_SILO.r],
    ['scarecrow', FARM_SCARECROW.x, FARM_SCARECROW.z, 0.7],
    ...FARM_HAY.map((h) => ['hay', h.x, h.z, h.r]), ...FARM_HIVES.map((h) => ['hive', h.x, h.z, h.r + 0.6]),
    ...FARM_ORCHARD.map((t) => ['tree', t.x, t.z, 1.3]), ...FARM_CRATES.map((c) => ['crate', c.x, c.z, c.r]),
  ];
  for (const l of lamps) {
    for (const [name, x, z, r] of spots) assert.ok(Math.hypot(l.x - x, l.z - z) >= r + 0.3, `${l.id} · ${name} [${x}, ${z}] 겹침`);
    for (const [name, rc] of Object.entries({ field: FARM_DECOR_FIELD, coopYard: FARM_COOP_YARD, pen: FARM_PEN })) assert.ok(rectDist(rc, l.x, l.z) >= 0.4, `${l.id} 가 ${name} 안 · 울타리에 붙음`);
  }
  for (let i = 0; i < lamps.length; i++) for (let j = i + 1; j < lamps.length; j++) assert.ok(Math.hypot(lamps[i].x - lamps[j].x, lamps[i].z - lamps[j].z) > 2.5, `${lamps[i].id} · ${lamps[j].id} 너무 붙음`);
});

test('선착장 → 광장 → 빌딩 문 길은 어디서든 불빛(가로등 · 꼬마전구) 6칸 안 · 가로등이 길을 막지 않음', () => {
  const { land } = islandPierLayout(FARM_PIER);
  const lanterns = [...FARM_DECOR_PROPS.filter((p) => p.kind === 'stall').map((p) => { const [x, , z] = stallLantern(p); return { x, z }; }), ...[-1, 1].map((s) => ({ x: FARM_ARCH.x + s * (FARM_ARCH.half - 0.42), z: FARM_ARCH.z }))]; // 가판대 · 아치 랜턴
  const lights = [...lamps, ...lanterns, ...festoonPoints().map(([x, , z]) => ({ x, z }))];
  for (let z = land[1]; z <= FARM_TOWER_DOOR.retZ; z += 0.5) {
    const d = Math.min(...lights.map((l) => Math.hypot(l.x - CX, l.z - z)));
    assert.ok(d <= 6, `[${CX}, ${z}] 가장 가까운 가로등 ${d.toFixed(1)} 칸`);
  }
  for (let x = FARM_PLAZA.x0 + 0.5; x < FARM_PLAZA.x1; x += 1) for (let z = FARM_PLAZA.z0 + 0.5; z < FARM_PLAZA.z1; z += 1) {
    assert.ok(Math.min(...lights.map((l) => Math.hypot(l.x - x, l.z - z))) <= 6.5, `광장 [${x}, ${z}] 어두움`);
  }
  const all = [...farmDecorColliders(), ...farmCountrysideColliders(), ...farmLightColliders()];
  const hit = (x, z) => all.some((c) => (c.type === 'c' ? Math.hypot(x - c.x, z - c.z) < c.r + 0.3 : x > c.x0 - 0.3 && x < c.x1 + 0.3 && z > c.z0 - 0.3 && z < c.z1 + 0.3));
  const walk = ([ax, az], [bx, bz]) => { const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.1); for (let i = 0; i <= n; i++) if (hit(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) return false; return true; };
  const plaza = [CX, (FARM_PLAZA.z0 + FARM_PLAZA.z1) / 2];
  assert.ok(walk(land, plaza), '선착장 → 광장');
  assert.ok(walk(plaza, [FARM_TOWER_DOOR.x, FARM_TOWER_DOOR.retZ]), '광장 → 빌딩 문');
  assert.ok(walk([CX, FARM_SHOP_DOOR.z], [FARM_SHOP_DOOR.retX, FARM_SHOP_DOOR.z]), '흙길 → 상점 문');
  assert.ok(farmLightColliders().every((c) => c.r === LAMP_R || FESTOON_POLES.some(([x, z]) => x === c.x && z === c.z)), '가로등 · 꼬마전구 기둥 충돌만');
});

test('광장 꼬마전구 줄은 광장 나무 기둥 둘 꼭대기를 잇고 사람 머리 위로 지나감', () => {
  const pts = festoonPoints();
  const [a, b] = [pts[0], pts.at(-1)];
  FESTOON_POLES.forEach(([x, z], i) => { const p = i ? b : a; assert.ok(Math.hypot(p[0] - x, p[2] - z) < 1e-9, '줄 끝 = 기둥 꼭대기'); });
  for (const [x, z] of FESTOON_POLES) {
    assert.ok(Math.hypot(x - FARMER_SPOT.x, z - FARMER_SPOT.z) > 1, '농부와 안 겹침');
    for (const p of FARM_DECOR_PROPS) assert.ok(Math.hypot(x - p.x, z - p.z) > p.r + 0.3, `${p.kind} 와 안 겹침`);
  }
  assert.ok(a[0] < CX - 1.5 && b[0] > CX + 1.5, '길을 가로지름');
  assert.ok(Math.min(...pts.map((p) => p[1])) >= 1.55, `가장 낮은 곳 ${Math.min(...pts.map((p) => p[1])).toFixed(2)}`);
  for (const [x, , z] of pts) assert.ok(x >= FARM_PLAZA.x0 && x <= FARM_PLAZA.x1 && z >= FARM_PLAZA.z0 && z <= FARM_PLAZA.z1, '광장 위');
});
