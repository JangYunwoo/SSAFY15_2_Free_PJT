import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, geo, T, WK, ZN, NX } from '../src/game/seoulMap.js';
import { STATIONS } from '../src/game/subwayStations.js';
import { eraseLoops, planRailTiles, railLine, selfCrossings } from '../src/game/railPlan.js';

const map = new SeoulMap();
// 역 자리: 실제 위치에서 가장 가까운 걸을 수 있는 땅 칸 (subway.js 처럼)
const anchors = STATIONS.map((st) => {
  const [cx, cz] = geo(st.lon, st.lat);
  for (let r = 0; r < 12; r += 0.5) for (let a = 0; a < 6.28; a += 0.2) {
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, k = map.i(...map.t(x, z));
    if (map.isLand(k) && map.zone[k] !== ZN.LANDMARK && !map.express[k]) return { ...st, x, z };
  }
  throw new Error(`no spot for ${st.name}`);
});
const tiles = planRailTiles(map, anchors);
const line = railLine(tiles);

test('the green loop line never crosses itself', () => {
  assert.ok(tiles?.length > 100);
  assert.deepEqual(selfCrossings(line), []);
});

// 승강장은 선로에서 가장 가까운 점 옆에 세우므로, 꼬인 갈래를 잘라 낸 역(잠실)도 몇 칸 안이면 됨
test('every station stays near the loop', () => {
  for (const a of anchors) {
    const d = Math.min(...line.map(([x, z]) => Math.hypot(x - a.x, z - a.z)));
    assert.ok(d < 4, `${a.name} is ${d.toFixed(1)} tiles from the track`);
  }
});

test('track tiles are continuous and cross the Han only on rail bridges', () => {
  for (let i = 0; i < tiles.length; i++) {
    const a = tiles[i], b = tiles[(i + 1) % tiles.length];
    assert.ok(Math.abs(a % NX - b % NX) <= 1 && Math.abs(Math.floor(a / NX) - Math.floor(b / NX)) <= 1, `gap at ${i}`);
  }
  let crossings = 0;
  for (let i = 0; i < tiles.length; i++) {
    const han = (k) => map.wk[k] === WK.HAN && map.tile[k] === T.WATER;
    if (han(tiles[i]) && !han(tiles[(i + 1) % tiles.length])) crossings++;
  }
  assert.equal(crossings, 2);
});

test('the line does not run along the car-only riverside road', () => {
  const onRoad = tiles.filter((k) => map.express[k] === 1).length;
  assert.ok(onRoad <= 12, `${onRoad} track tiles on the expressway`);
});

test('eraseLoops removes a short spur but keeps a straight run', () => {
  const k = (x, z) => z * NX + x;
  const straight = [k(1, 1), k(2, 1), k(3, 1), k(4, 1)];
  assert.deepEqual(eraseLoops(straight), straight);
  // 동쪽으로 갔다가 한 칸 아래로 꺾어 되돌아옴 → 되돌아온 고리는 잘림
  const spur = [k(1, 1), k(2, 1), k(3, 1), k(4, 1), k(4, 2), k(3, 2), k(2, 2), k(2, 3)];
  const out = eraseLoops(spur);
  assert.ok(out.length < spur.length);
  assert.deepEqual(out.at(-1), k(2, 3));
});
