import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  RESIDENCE_TYPES, RESIDENCES, RESIDENCE_LANES, RESIDENCE_UNITS, residenceType, residencePoint, residenceLotBounds, residenceDoor, residenceUnits,
} from '../src/data/residences.js';
import { PROPERTY_LOTS, propertyLotBounds } from '../src/data/propertyLots.js';
import { GU, LANDMARKS, SeoulMap, T, ZN } from '../src/game/seoulMap.js';
import { deadEnds } from '../src/game/roadQuality.js';
import { readFileSync } from 'node:fs';
import { residenceClearRects, clearOfResidences, APRON_BEYOND, RESIDENCE_LAMPS, elevatorFloors } from '../src/data/residences.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };

const map = new SeoulMap();
const songpa = GU.findIndex((gu) => gu.name === '송파구');
const at = (x, z) => map.i(...map.t(x, z));
const RESIDENCE_GAP = 1.8; // 건물 사이 최소 간격 (칸) · 동네처럼 띄엄띄엄

// 앞마당까지 (주택) — 바닥·마당 모두 풀밭이고 차도가 지나가지 않음
function footprint(b) {
  const { w, d, yard } = residenceType(b), points = [];
  for (let z = -d / 2; z <= d / 2 + yard + 0.001; z += 0.4) for (let x = -w / 2; x <= w / 2 + 0.001; x += 0.4) points.push(residencePoint(b, x, z));
  return points;
}
const gapBetween = (a, b) => Math.max(a.x0 - b.x1, b.x0 - a.x1, a.z0 - b.z1, b.z0 - a.z1);

// propertyLots.test.js 와 같은 규칙: 바닥은 풀밭(랜드마크·공원·숲·선로 예약대 아님), 차도 칸에서 0.1칸 이상, 출입구 칸은 차도
test('every residence sits on open Songpa land with its entrance on a road', () => {
  for (const b of RESIDENCES) {
    assert.ok(RESIDENCE_TYPES[b.type], `${b.code}: unknown type ${b.type}`);
    assert.equal(map.gu[at(b.x, b.z)], songpa, `${b.code}: center is outside Songpa`);
    for (const p of footprint(b)) {
      const k = at(p.x, p.z);
      assert.equal(map.tile[k], T.GRASS, `${b.code}: footprint is not open land at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
      assert.ok(![ZN.LANDMARK, ZN.PARK, ZN.FOREST].includes(map.zone[k]), `${b.code}: overlaps a landmark, park or forest zone`);
      assert.equal(map.railReserve[k], 0, `${b.code}: overlaps railway reserve`);
    }
    const r = residenceLotBounds(b);
    for (let z = Math.floor(r.z0) - 1; z <= Math.ceil(r.z1); z++) for (let x = Math.floor(r.x0) - 1; x <= Math.ceil(r.x1); x++) {
      if (!map.roadClass[at(x + 0.5, z + 0.5)]) continue;
      const gap = Math.hypot(Math.max(x - r.x1, r.x0 - (x + 1), 0), Math.max(z - r.z1, r.z0 - (z + 1), 0));
      assert.ok(gap >= 0.1, `${b.code}: building touches the road at ${x}, ${z}`);
    }
    const door = residenceDoor(b);
    assert.ok(map.roadClass[at(door.x, door.z)] > 0, `${b.code}: entrance is not beside a road`);
  }
});

test('residences keep their distance from each other, property lots and landmarks', () => {
  const all = [...RESIDENCES.map((b) => [b.code, residenceLotBounds(b)]), ...PROPERTY_LOTS.map((l) => [l.parcelCode, propertyLotBounds(l)])];
  for (let i = 0; i < RESIDENCES.length; i++) {
    const [code, a] = all[i];
    for (const L of LANDMARKS) {
      const separated = a.x1 + 0.5 <= L.x - L.hw || a.x0 - 0.5 >= L.x + L.hw || a.z1 + 0.5 <= L.z - L.hd || a.z0 - 0.5 >= L.z + L.hd;
      assert.ok(separated, `${code}: overlaps ${L.id}`);
    }
    for (let j = i + 1; j < all.length; j++) assert.ok(gapBetween(a, all[j][1]) >= RESIDENCE_GAP, `${code}: too close to ${all[j][0]}`);
  }
});

// 세대: 주택 1 · 아파트 5 (1~5층 층당 1) · 오피스텔 10 (1층 로비, 2~6층 층당 2)
test('units per building follow the type (house 1, apartment 5, officetel 10) with unique parcel codes', () => {
  const count = (type) => RESIDENCES.filter((b) => b.type === type).map((b) => residenceUnits(b).length);
  assert.deepEqual(count('house'), []); // 단독주택 3채는 2026-10-26 철거 → 사서 빈 땅에 놓음 (homeSites.js)
  assert.deepEqual(count('apartment'), [5]);
  assert.deepEqual(count('officetel'), [10]);
  const oft = residenceUnits(RESIDENCES.find((b) => b.type === 'officetel'));
  assert.deepEqual([...new Set(oft.map((u) => u.floor))], [2, 3, 4, 5, 6]);
  assert.deepEqual(oft.filter((u) => u.floor === 3).map((u) => u.no), ['301', '302']);
  const codes = RESIDENCE_UNITS.map((u) => u.parcelCode);
  assert.equal(new Set(codes).size, codes.length);
  for (const l of PROPERTY_LOTS) assert.ok(!codes.includes(l.parcelCode), `${l.parcelCode} reused`);
  assert.equal(new Set(RESIDENCES.map((b) => b.code)).size, RESIDENCES.length);
});

// 단지 길은 도로망(roads.json)에 그대로 들어가고, 끝이 막다른 길로 잡히지 않음 (주거 건물 출입구가 종점)
test('the residence lane is part of the road network and ends at a residence entrance', () => {
  for (const lane of RESIDENCE_LANES) {
    const r = ROADS.roads.find((x) => x.name === lane.name);
    assert.ok(r, `${lane.name} missing from roads.json (node scripts/export-roads.mjs)`);
    // 끝점은 데이터 그대로 · 사이 점은 다른 길이 붙은 노드 (단지 길 선 위에 있어야 함)
    assert.deepEqual([r.points[0], r.points.at(-1)], [lane.points[0], lane.points.at(-1)].map((p) => [...p]));
    const [a, c] = [lane.points[0], lane.points.at(-1)];
    for (const p of r.points) assert.ok(Math.abs((c[0] - a[0]) * (p[1] - a[1]) - (c[1] - a[1]) * (p[0] - a[0])) / Math.hypot(c[0] - a[0], c[1] - a[1]) < 1e-6, `${lane.name}: point ${p} off the lane`);
    assert.deepEqual(deadEnds(map, ROADS.roads).filter((d) => d.road.name === lane.name), []);
  }
  // 건물 바닥으로는 어떤 도로도 지나가지 않음 (판정 칸 없음)
  for (const b of RESIDENCES) for (const p of footprint(b)) assert.equal(map.roadClass[at(p.x, p.z)], 0, `${b.code}: road through the building`);
});

// 비워 둘 자리: 건물 바닥 전체 + 출입구 앞마당(출입구 너머 단지 길 건너편까지) · 가로등·나무·꽃·벤치가 이 자리를 피함
test('clear zones cover every footprint and the entrance apron across the lane', () => {
  for (const b of RESIDENCES) {
    for (const p of footprint(b)) assert.ok(!clearOfResidences(p.x, p.z, 0, residenceClearRects(b)), `${b.code}: footprint point outside its clear zone`);
    for (const g of [0, 0.9, 0.9 + APRON_BEYOND - 0.05]) { const p = residenceDoor(b, g); assert.ok(!clearOfResidences(p.x, p.z), `${b.code}: apron ${g}`); }
  }
  // 섬을 지을 때 가로등·나무·꽃, 벤치·덤불을 놓는 곳이 모두 이 자리를 확인함 (World 는 브라우저에서만 만들어져 node 에선 코드로 확인)
  const world = readFileSync(new URL('../src/game/world.js', import.meta.url), 'utf8');
  const lamps = world.slice(world.indexOf('buildLamps(wideAt) {'), world.indexOf('buildGlows() {'));
  const trees = world.slice(world.indexOf('const plant = (x, z, kind, sc) => {'), world.indexOf('const isWay = (t)'));
  const flowers = world.slice(world.indexOf('buildFlowers() {'), world.indexOf('const geo = flowerGeometries()'));
  for (const [name, src] of [['lamps', lamps], ['trees', trees], ['flowers', flowers]]) assert.match(src, /clearOfResidences\(/, `${name} ignore residences`);
  assert.match(readFileSync(new URL('../src/game/props.js', import.meta.url), 'utf8'), /clearOfResidences\(x, z, rad\)/);
});

// 단지 길 가로등: 비워 둘 자리 밖 · 차도 칸 아님 · 단지 길 가장자리에서 0.5칸 이상 · 출입구에서 1.5칸 이상 (입구를 가리지 않게)
test('residence lane lamps stand off the road, outside clear zones and away from entrances', () => {
  assert.ok(RESIDENCE_LAMPS.length >= 2);
  const lane = RESIDENCE_LANES[0], hw = ROADS.roads.find((r) => r.name === lane.name).halfWidth;
  for (const p of RESIDENCE_LAMPS) {
    assert.ok(clearOfResidences(p.x, p.z, 0.14), `lamp ${p.x},${p.z} inside a clear zone`);
    assert.equal(map.roadClass[at(p.x, p.z)], 0, `lamp ${p.x},${p.z} on a road tile`);
    assert.ok(Math.abs(p.z - lane.points[0][1]) - hw >= 0.5, `lamp ${p.x},${p.z} too close to the lane`);
    for (const b of RESIDENCES) { const d = residenceDoor(b); assert.ok(Math.hypot(p.x - d.x, p.z - d.z) >= 1.5, `lamp ${p.x},${p.z} blocks ${b.code}`); }
  }
});

// 엘리베이터 버튼판: 꼭대기부터, 1층은 로비, 층마다 그 층 호수
test('elevator panel lists floors top-down with the lobby and unit numbers', () => {
  const oft = RESIDENCES.find((b) => b.type === 'officetel'), apt = RESIDENCES.find((b) => b.type === 'apartment');
  assert.deepEqual(elevatorFloors(oft).map((f) => f.floor), [6, 5, 4, 3, 2, 1]);
  assert.equal(elevatorFloors(oft).find((f) => f.floor === 3).note, '301·302호');
  assert.equal(elevatorFloors(oft).at(-1).note, '로비');
  assert.equal(elevatorFloors(apt).at(-1).note, '로비 · 101호');
});


// ---------- 서버 연동 (V63 마이그레이션) ----------
const V63 = readFileSync(new URL('../../backend/src/main/resources/db/migration/V63__songpa_residences.sql', import.meta.url), 'utf8');
const seeded = [...V63.matchAll(/\('50000000-[^']+','([A-Z0-9-]+)',[\s\S]*?'(\{[^']*\})','(\[[^']*\])'\)/g)].map((m) => ({ code: m[1], allowance: JSON.parse(m[2]), starter: JSON.parse(m[3]) }));

test('every residence unit has a server parcel in V63 with the same code', () => {
  assert.equal(seeded.length, 18);
  const units = RESIDENCE_UNITS.map((u) => u.parcelCode);
  assert.ok(units.every((c) => seeded.some((s) => s.code === c)));
  // 지도에 없는 V63 세대 = 철거한 단독주택 3채 (마이그레이션 retire_songpa_houses 가 환불 · 판매 중지)
  assert.deepEqual(seeded.map((s) => s.code).filter((c) => !units.includes(c)).sort(), ['SONGPA-H1-101', 'SONGPA-H2-101', 'SONGPA-H3-101']);
});

// 기본 가구: 프런트 배치 규칙(방 안·옷장·출입구·서로 안 겹침)과 필지 기본 가구 개수 안 (서버 검사는 PropertyPostgresTest)
test('starter furniture fits the room rules and the parcel furniture allowance', async () => {
  const { layoutError } = await import('../src/game/placementRules.js');
  for (const s of seeded) {
    assert.equal(layoutError(s.starter), null, s.code);
    const used = {}; for (const it of s.starter) used[it.itemId] = (used[it.itemId] || 0) + 1;
    for (const [id, n] of Object.entries(used)) assert.ok(n <= (s.allowance[id] || 0), `${s.code}: ${id} ${n} > ${s.allowance[id]}`);
  }
});

// 세대 상태 → 문 앞 안내: 내 집 · 남의 집(주인 이름) · 분양 중(가격) · 모름(모델하우스)
test('unit door labels follow the server status', async () => {
  const { residenceStates, unitDoorLabel } = await import('../src/game/residenceBuildings.js');
  const u = RESIDENCE_UNITS.find((x) => x.parcelCode === 'SONGPA-OFT1-301');
  const st = residenceStates(
    [{ parcelId: 'p1', parcelCode: 'SONGPA-OFT1-301', status: 'SOLD', ownerName: '에이', price: 5200, spaceId: 's1' }, { parcelId: 'x', parcelCode: 'JONGNO-101', status: 'AVAILABLE' }],
    []);
  assert.deepEqual([...st.keys()], ['SONGPA-OFT1-301']);
  assert.equal(st.get('SONGPA-OFT1-301').spaceId, 's1', '남의 세대도 매물 목록의 공간 번호로 들어가 구경');
  assert.equal(residenceStates([{ parcelId: 'p1', parcelCode: 'SONGPA-OFT1-301', status: 'MINE' }], [{ parcelId: 'p1', spaceId: 's2' }]).get('SONGPA-OFT1-301').spaceId, 's2');
  assert.equal(unitDoorLabel(u, { status: 'SOLD', ownerName: '에이' }), '301호 · 에이님의 집 구경하기');
  assert.equal(unitDoorLabel(u, { status: 'MINE' }), '301호 · 내 집 들어가기');
  assert.equal(unitDoorLabel(u, { status: 'AVAILABLE', price: 5200 }), '301호 · 분양 중 5,200냥');
  assert.equal(unitDoorLabel(u, null), '301호 · 모델하우스 둘러보기');
});

// 서버가 윗층을 더 풀면 (세대가 다 팔림 → 바로 윗층부터 3개 층) 매물 목록의 가장 높은 층만큼 건물 · 엘리베이터 · 세대가 늘어남
test('released upper floors grow the building, elevator and units from the server listings', async () => {
  const m = await import('../src/data/residences.js');
  const b = m.RESIDENCE_BY_CODE.get('SONGPA-OFT1'), base = m.RESIDENCE_TYPES.officetel.floors;
  assert.equal(m.RESIDENCE_UNIT_BY_CODE.has('SONGPA-OFT1-702'), true, '윗층 세대 코드도 알아봄');
  assert.equal(m.RESIDENCE_UNIT_BY_CODE.has('SONGPA-OFT1-703'), false, '층당 2세대');
  assert.equal(m.RESIDENCE_UNIT_BY_CODE.has('SONGPA-OFT1-102'), false, '오피스텔 1층은 로비');
  assert.deepEqual(m.setResidenceFloors([{ parcelCode: 'SONGPA-OFT1-302' }]), [], '기본보다 낮으면 그대로');
  assert.deepEqual(m.setResidenceFloors([{ parcelCode: 'SONGPA-OFT1-901' }, { parcelCode: 'SONGPA-OFT1-902' }, { parcelCode: 'JONGNO-301' }]), ['SONGPA-OFT1']);
  assert.equal(m.residenceType(b).floors, base + 3);
  assert.equal(m.elevatorFloors(b)[0].note, '901·902호');
  assert.equal(m.residenceUnits(b).length, (base + 3 - 1) * 2);
  assert.deepEqual(m.setResidenceFloors([]), [], '로그아웃해도 줄지 않음');
  assert.equal(m.residenceType(b).floors, base + 3);
});
