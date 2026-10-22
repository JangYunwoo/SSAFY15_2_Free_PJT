import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap } from '../src/game/seoulMap.js';
import { deadEnds, hairpins, shortFourLane, endsAtFootbridge, junctionClusters, bloatAt, BLOAT_MAX, wavy, linkTurns, MAX_TURNS, bridgeSideJoins } from '../src/game/roadQuality.js';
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

// 교차로·잇는 길 마무리 (8단계): 문제 교차로 · 부풂 · 물결 · 잇는 길 꺾임 0
const atP = (list) => list.slice(0, 5).map((x) => `(${x[0].toFixed(1)}, ${x[1].toFixed(1)})`);

test('no messy junctions: 3+ road ends always meet at one point', () => {
  const messy = junctionClusters(roads).filter((k) => k.misaligned && k.count >= 3);
  assert.deepEqual(atP(messy.map((k) => k.node)), [], `${messy.length} messy junctions`);
});

test('no bloated asphalt where roads overlap side by side', () => {
  const bloated = junctionClusters(roads).filter((k) => bloatAt(roads, k.node) > BLOAT_MAX);
  assert.deepEqual(atP(bloated.map((k) => k.node)), [], `${bloated.length} bloated junctions`);
});

test('no wavy roads', () => {
  const w = wavy(roads);
  assert.deepEqual(at(w), [], `${w.length} wavy roads`);
});

test(`links and connectors never turn over 120° nor change direction more than ${MAX_TURNS} times`, () => {
  const { sharp, zigzag } = linkTurns(roads);
  assert.deepEqual(at(sharp), [], `${sharp.length} sharp links`);
  assert.deepEqual(at(zigzag), [], `${zigzag.length} zigzag links`);
});

// 한강 다리 끝: 옆구리에 붙은 길 없이 끝 노드에서 곧게 (roadSource.joinBridgeEnds)
test('no road joins a Han bridge from the side near its ends', () => {
  const s = bridgeSideJoins(roads);
  assert.deepEqual(s.slice(0, 5).map((x) => `${x.bridge} ← ${x.road.name}#${x.road.id} (${x.p[0].toFixed(1)}, ${x.p[1].toFixed(1)})`), [], `${s.length} side joins`);
});
