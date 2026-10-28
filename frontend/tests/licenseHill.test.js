import test from 'node:test';
import assert from 'node:assert/strict';
import { SeoulMap, LANDMARKS } from '../src/game/seoulMap.js';
import { T, NX } from '../src/game/mapConst.js';
import { HILL_H, HILL, STAIRS, SIDE_STAIRS, HOUSE, PARK, MARSH, onPlateau, plateauY, plateauEdges } from '../src/game/licenseHill.js';
import { POND } from '../src/game/changpowonGarden.js';
import { onCourse, courseNearest, ROAD_W } from '../src/game/licenseYard.js';

const map = new SeoulMap();
const site = LANDMARKS.find((l) => l.id === 'license');
const grid = (x0, x1, z0, z1, step = 0.25) => { const out = []; for (let x = x0; x <= x1; x += step) for (let z = z0; z <= z1; z += step) out.push([x, z]); return out; };

test('창포원 고지대: 기존 정원(연못 · 아치 다리 자리)과 시험장 뒤 언덕이 한 대지로 이어짐', () => {
  assert.ok(onPlateau(map, POND.x, POND.z - POND.rz - 1.5));
  assert.ok(onPlateau(map, 54, -126.5));                // 언덕 띠와 정원 사이
  for (const [x, z] of grid(HILL.x0 + 0.1, HILL.x1 - 0.1, HILL.z0 + 0.1, HILL.z1 - 0.1, 0.5)) assert.ok(onPlateau(map, x, z), `${x},${z}`);
  assert.equal(plateauY(map, 54, -126), HILL_H);
});

test('언덕 띠는 시험장 부지 뒤쪽 안 · 부지 앞쪽(건물 · 주차장)은 평지', () => {
  assert.ok(HILL.x0 >= site.x - site.hw && HILL.x1 <= site.x + site.hw && HILL.z1 <= site.z + site.hd);
  for (const [x, z] of [[(HOUSE.x0 + HOUSE.x1) / 2, (HOUSE.z0 + HOUSE.z1) / 2], [(PARK.x0 + PARK.x1) / 2, (PARK.z0 + PARK.z1) / 2]]) {
    assert.equal(onPlateau(map, x, z), false);
    assert.equal(plateauY(map, x, z), null);
  }
});

test('계단: 꼭대기는 대지 높이 · 발치는 땅 · 고르게 내려옴 · 둘레 절벽은 계단 폭만큼 비어 있음', () => {
  const cx = (STAIRS.x0 + STAIRS.x1) / 2;
  assert.equal(plateauY(map, cx, STAIRS.z0), HILL_H);
  assert.equal(plateauY(map, cx, STAIRS.z1), 0);
  let prev = Infinity;
  for (let z = STAIRS.z0; z <= STAIRS.z1; z += 0.1) { const y = plateauY(map, cx, z); assert.ok(y <= prev + 1e-9); prev = y; }
  const edges = plateauEdges(map);
  const crossesOpening = edges.some((e) => e.nz === 1 && Math.abs(e.az - STAIRS.z0) < 1e-6 && Math.min(e.ax, e.bx) < STAIRS.x1 - 1e-6 && Math.max(e.ax, e.bx) > STAIRS.x0 + 1e-6);
  assert.equal(crossesOpening, false);
  const southFace = edges.filter((e) => e.nz === 1 && Math.abs(e.az - HILL.z1) < 1e-6).reduce((s, e) => s + Math.abs(e.bx - e.ax), 0);
  assert.ok(Math.abs(southFace - ((HILL.x1 - HILL.x0) - (STAIRS.x1 - STAIRS.x0))) < 1e-6);
});

test('정원 동·서 계단: 꼭대기는 대지 끝에 붙고 발치는 땅 · 고르게 내려옴 · 절벽이 계단 폭만큼 비어 있음 · 동쪽 발치는 중랑천 다리 앞', () => {
  const edges = plateauEdges(map);
  for (const S of SIDE_STAIRS) {
    const sg = S.dir === 'e' ? 1 : -1, top = sg > 0 ? S.x0 : S.x1, foot = sg > 0 ? S.x1 : S.x0, cz = (S.z0 + S.z1) / 2;
    assert.ok(onPlateau(map, top - sg * 0.3, S.z0 + 0.05) && onPlateau(map, top - sg * 0.3, S.z1 - 0.05), `${S.dir} 꼭대기는 대지`);
    for (let z = S.z0; z <= S.z1; z += 0.2) assert.equal(onPlateau(map, top + sg * 0.3, z), false, `${S.dir} 계단 자리는 대지 밖`);
    assert.equal(plateauY(map, top, cz), HILL_H);
    assert.equal(plateauY(map, foot, cz), 0);
    let prev = Infinity;
    for (let t = 0; t <= 1.0001; t += 0.05) { const y = plateauY(map, top + (foot - top) * t, cz); assert.ok(y <= prev + 1e-9); prev = y; }
    for (const [x, z] of [[foot + sg * 0.3, cz], [foot + sg * 0.3, S.z0 + 0.1], [foot + sg * 0.3, S.z1 - 0.1]]) assert.notEqual(map.tileAt(x, z), T.WATER, `${S.dir} 발치는 땅`);
    const crossesOpening = edges.some((e) => e.nx === sg && Math.abs(e.ax - top) < 1e-6 && Math.min(e.az, e.bz) < S.z1 - 1e-6 && Math.max(e.az, e.bz) > S.z0 + 1e-6);
    assert.equal(crossesOpening, false, `${S.dir} 계단 자리 절벽`);
  }
  const east = SIDE_STAIRS.find((S) => S.dir === 'e');
  for (let z = east.z0; z <= east.z1; z += 0.2) assert.equal(map.tileAt(east.x1 + 0.6, z), T.BRIDGE, '동쪽 계단 발치 바로 앞이 중랑천 다리');
});

test('대지는 바깥 물가에서 한 칸 안쪽 · 대지 안 물은 창포원 연못뿐', () => {
  let pond = 0;
  for (let k = 0; k < map.plateau.length; k++) {
    if (!map.plateau[k]) continue;
    const tx = k % NX, tz = (k / NX) | 0;
    if (map.tile[k] === T.WATER) { pond++; assert.ok(map.changpo[k], '대지 안 물은 창포원 연못'); continue; }
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const j = map.i(tx + dx, tz + dz);
      assert.ok(!(map.tile[j] === T.WATER && !map.changpo[j]), `바깥 물 옆 대지 칸 ${tx},${tz}`);
    }
  }
  assert.ok(pond > 10);
});

test('연습 코스는 그대로: 대지 · 계단 · 건물 · 주차장이 코스를 침범하지 않음', () => {
  const areas = [
    [STAIRS.x0, STAIRS.x1, STAIRS.z0, STAIRS.z1], [HOUSE.x0, HOUSE.x1, HOUSE.z0, HOUSE.z1 + 0.6],
    [PARK.x0, PARK.x1, PARK.z0, PARK.z1], [HILL.x0, HILL.x1, HILL.z0, HILL.z1],
  ];
  for (const [x0, x1, z0, z1] of areas) for (const [x, z] of grid(x0, x1, z0, z1)) {
    assert.equal(onCourse(x, z), false, `${x},${z}`);
    assert.ok(courseNearest(x, z).d > ROAD_W / 2 + 0.3, `${x},${z}`);
  }
  // 기존 정원 쪽 대지 가장자리도 코스 연석 밖
  for (const e of plateauEdges(map)) for (let t = 0; t <= 1; t += 0.1) {
    const x = e.ax + (e.bx - e.ax) * t, z = e.az + (e.bz - e.az) * t;
    assert.ok(courseNearest(x, z).d > ROAD_W / 2 + 0.3, `edge ${x},${z}`);
  }
});

test('언덕 위 습지 연못 · 데크는 언덕 띠 안', () => {
  assert.ok(MARSH.x - MARSH.rx > HILL.x0 + 0.3 && MARSH.x + MARSH.rx < HILL.x1 - 0.3);
  assert.ok(MARSH.z - MARSH.rz > HILL.z0 + 0.3 && MARSH.z + MARSH.rz < HILL.z1 - 0.3);
});

test('차만 막는 충돌체(계단 발치): 운전은 막고 걷기는 통과', async () => {
  const { clearOfColliders } = await import('../src/game/collision.js');
  const c = { type: 'r', x0: 0, x1: 1, z0: 0, z1: 0.1, vehicle: true }, cgrid = new Map([[0, [c]]]);
  assert.equal(clearOfColliders(cgrid, 0.5, 0.05, 0.12, false, true), false);
  assert.equal(clearOfColliders(cgrid, 0.5, 0.05, 0.3, false, false), true);
});
