import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { SeoulMap, SKYWAY, T, EX, NX, NZ } from '../src/game/seoulMap.js';
import { ROAD_KINDS, edgeDistanceAtTiles } from '../src/game/roadData.js';
import { smoothRoads } from '../src/game/roadNetwork.js';
import { buildFromSource, roadsSourceHash } from '../src/game/roadSource.js';

const read = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const ROADS = read('../src/data/roads.json');
const SRC = read('../../shared/seoul-roads.src.json'), MINOR = read('../../shared/seoul-roads-minor.src.json');
const base = new SeoulMap(2026, { roads: null }); // roads.json 을 만드는 지도 (도로 없이 선로·정류장까지 · 정류장은 roads.json trunk 기준)
const map = new SeoulMap();                          // roads.json 으로 판정 칸을 칠한 지도

test('roads.json was built from the current road source (re-run node scripts/export-roads.mjs if this fails)', () => {
  assert.equal(ROADS.sourceHash, roadsSourceHash(SRC, MINOR), '원본(shared/seoul-roads*.src.json)이 바뀜 → node scripts/export-roads.mjs');
});

// 큰 도로(trunk): 2호선 순환열차 경로·정류장이 비켜 갈 도로 — 도로·선로 없는 지도에서 원본을 자른 노선 + 한강 다리
test('roads.json trunk matches a fresh build (re-run node scripts/export-roads.mjs if this fails)', () => {
  const { roads } = buildFromSource(new SeoulMap(2026, { roads: null, tramRoads: null }), SRC, { trunkOnly: true });
  assert.equal(JSON.stringify(roads), JSON.stringify(ROADS.trunk), '지도가 바뀌어 큰 도로가 달라짐 → node scripts/export-roads.mjs');
});

test('roads.json matches a fresh build on the current map (re-run node scripts/export-roads.mjs if this fails)', () => {
  const { roads } = buildFromSource(base, SRC, { skyway: SKYWAY, minor: MINOR.lines });
  assert.equal(JSON.stringify(roads), JSON.stringify(ROADS.roads), '지도가 바뀌어 도로망이 달라짐 → node scripts/export-roads.mjs');
});

test('roads.json entries are well formed', () => {
  for (const r of ROADS.roads) {
    assert.ok(ROAD_KINDS.includes(r.kind), `road ${r.id} kind ${r.kind}`);
    assert.ok([2, 4].includes(r.lanes), `road ${r.id} lanes ${r.lanes}`);
    assert.ok(r.halfWidth > 0 && r.halfWidth <= 3, `road ${r.id} halfWidth ${r.halfWidth}`);
    assert.ok(r.points.length >= 2, `road ${r.id} needs 2+ points`);
    for (const [x, z] of r.points) assert.ok(Number.isFinite(x) && Number.isFinite(z), `road ${r.id} point`);
  }
});

// 그린 차도(곡선화한 중심선 ± 반폭)가 판정 칸(roadClass) 띠에서 0.5칸 넘게 벗어나지 않음
//  판정 칸 가운데는 그린 차도에서 0.5칸 안 (e <= 0.5), 판정 칸이 아닌 땅 칸 가운데는 그린 차도 안쪽으로 0.5칸 넘게 들어가지 않음 (e > -0.5)
//  다리 상판·물·강변도로·한강공원 고가 밑 칸은 땅 위 차도 겉면이 그리지 않으므로 뺌
test('drawn roads stay within 0.5 tile of the judgement tiles', () => {
  const e = edgeDistanceAtTiles(smoothRoads(ROADS.roads).map((r) => ({ ...r, points: r.curve })));
  const bad = [];
  for (let k = 0; k < NX * NZ; k++) {
    const t = map.tile[k];
    if (t === T.WATER || t === T.BRIDGE || map.express[k] !== EX.NONE || map.viaduct[k]) continue; // 고가 밑 (상판이 그림)
    if (map.roadClass[k] && !(e[k] <= 0.5)) bad.push(['road tile outside drawn road', k % NX, (k / NX) | 0, +e[k].toFixed(2)]);
    if (!map.roadClass[k] && e[k] <= -0.5) bad.push(['drawn road covers non-road tile', k % NX, (k / NX) | 0, +e[k].toFixed(2)]);
  }
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} tiles off`);
});
