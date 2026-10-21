import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { SeoulMap, T, NX, NZ } from '../src/game/seoulMap.js';
import { tileHash, ROAD_KINDS, edgeDistanceAtTiles } from '../src/game/roadData.js';
import { smoothRoads } from '../src/game/roadNetwork.js';

const ROADS = JSON.parse(readFileSync(new URL('../src/data/roads.json', import.meta.url), 'utf8'));
const map = new SeoulMap();

test('roads.json matches the current tile map (re-run node scripts/export-roads.mjs if this fails)', () => {
  assert.equal(ROADS.tileHash, tileHash(map.roadClass), 'roads.json 이 지금 칸 지도(roadClass)와 다름 → node scripts/export-roads.mjs');
  assert.equal(ROADS.roads.length, map.transport.roadEdges.length);
});

test('roads.json entries are well formed', () => {
  for (const r of ROADS.roads) {
    assert.ok(ROAD_KINDS.includes(r.kind), `road ${r.id} kind ${r.kind}`);
    assert.ok([1, 2, 4].includes(r.lanes), `road ${r.id} lanes ${r.lanes}`);
    assert.ok(r.halfWidth > 0 && r.halfWidth <= 3, `road ${r.id} halfWidth ${r.halfWidth}`);
    assert.ok(r.points.length >= 2, `road ${r.id} needs 2+ points`);
    for (const [x, z] of r.points) assert.ok(Number.isFinite(x) && Number.isFinite(z), `road ${r.id} point`);
  }
});

// 그린 차도(곡선화한 중심선 ± 반폭)가 판정 칸(roadClass) 띠에서 0.5칸 넘게 벗어나지 않음
//  판정 칸 가운데는 그린 차도에서 0.5칸 안 (e <= 0.5), 판정 칸이 아닌 땅 칸 가운데는 그린 차도 안쪽으로 0.5칸 넘게 들어가지 않음 (e > -0.5)
//  다리 상판·물 칸은 땅 위 차도 겉면이 그리지 않으므로 뺌
test('drawn roads stay within 0.5 tile of the judgement tiles', () => {
  const e = edgeDistanceAtTiles(smoothRoads(ROADS.roads).map((r) => ({ ...r, points: r.curve })));
  const bad = [];
  for (let k = 0; k < NX * NZ; k++) {
    const t = map.tile[k];
    if (t === T.WATER || t === T.BRIDGE) continue;
    if (map.roadClass[k] && !(e[k] <= 0.5)) bad.push(['road tile outside drawn road', k % NX, (k / NX) | 0, +e[k].toFixed(2)]);
    if (!map.roadClass[k] && e[k] <= -0.5) bad.push(['drawn road covers non-road tile', k % NX, (k / NX) | 0, +e[k].toFixed(2)]);
  }
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} tiles off`);
});
