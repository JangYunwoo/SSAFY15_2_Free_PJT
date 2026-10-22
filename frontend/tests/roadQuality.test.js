import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap } from '../src/game/seoulMap.js';
import { deadEnds, hairpins, shortFourLane, endsAtFootbridge } from '../src/game/roadQuality.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };

// 도로망 품질 기준 (scripts/check-junctions.mjs 유형별 검사와 같은 판정, src/game/roadQuality.js)
const map = new SeoulMap(), roads = ROADS.roads;
const at = (list) => list.slice(0, 5).map((x) => `${x.road.name}#${x.road.id} (${x.p[0].toFixed(1)}, ${x.p[1].toFixed(1)})`);

test('no unintended dead-end road ends (door and station termini excepted)', () => {
  const d = deadEnds(map, roads);
  assert.deepEqual(at(d), [], `${d.length} dead ends`);
});

test('no hairpin vertices that leave lane fragments outside junctions', () => {
  const h = hairpins(roads);
  assert.deepEqual(at(h), [], `${h.length} hairpins`);
});

test('no lane-less 4-lane stubs shorter than 6 tiles', () => {
  const s = shortFourLane(roads);
  assert.deepEqual(at(s), [], `${s.length} short 4-lane pieces`);
});

test('no road ends at a pedestrian footbridge', () => {
  const f = endsAtFootbridge(map, roads);
  assert.deepEqual(at(f), [], `${f.length} road ends at footbridges`);
});
