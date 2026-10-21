import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T, WK, NX, W } from '../src/game/seoulMap.js';
import { STATIONS } from '../src/game/subwayStations.js';
import { eraseLoops, selfCrossings, RAIL_STEP, RAMP_SAMPLES, PORTAL_H, DECK, CLEARANCE } from '../src/game/railPlan.js';

const map = new SeoulMap();
const plan = map.transport;
const tiles = [...plan.railTiles];
const line = plan.railSamples.map((s) => [s.x, s.z]);

test('the green loop line never crosses itself', () => {
  assert.ok(tiles.length > 100);
  assert.deepEqual(selfCrossings(line), []);
});

// 역 순서(시청 → 왕십리 → 잠실 → 강남 → 신도림 → 홍대입구)를 지키고, 승강장은 선로 바로 옆
test('every station stays on the loop in the real Line 2 order', () => {
  const order = STATIONS.map((st) => plan.stationAnchors.find((a) => a.id === st.id));
  for (const a of order) {
    assert.ok(a, 'station missing from the plan');
    const s = plan.railSamples[a.sample];
    assert.ok(Math.hypot(s.x - a.x, s.z - a.z) < 4, `${a.name} is off the track`);
    assert.ok(Math.abs(Math.hypot(a.platformX - s.x, a.platformZ - s.z) - 2.4) < 1e-6, `${a.name} platform is not beside the track`);
    assert.ok(s.h < 0.2, `${a.name} platform sits under an elevated section`);
  }
  const idx = order.map((a) => a.sample), n = plan.railSamples.length;
  const forward = idx.every((v, i) => i === 0 || (v - idx[i - 1] + n) % n < n / 2);
  const backward = idx.every((v, i) => i === 0 || (idx[i - 1] - v + n) % n < n / 2);
  assert.ok(forward || backward, `stations out of order: ${idx.join(',')}`);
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
  // 강변도로를 건너는 칸은 한강 높이 고가 (차가 밑으로 지나감)
  for (const s of plan.railSamples) {
    const [x, z] = map.t(s.x, s.z);
    if (map.express[map.i(x, z)]) assert.ok(s.h - DECK >= CLEARANCE, 'rail at grade on the expressway');
  }
});

test('overpass ramps rise smoothly over RAMP_SAMPLES and stay level across each portal', () => {
  const n = plan.railSamples.length, H = (i) => plan.railSamples[(i + n) % n].h;
  for (let i = 0; i < n; i++) assert.ok(Math.abs(H(i + 1) - H(i)) <= PORTAL_H / RAMP_SAMPLES * 1.6 + 0.2, `ramp too steep at sample ${i}`);
  for (const c of plan.railCrossings) {
    for (let d = -c.plateau; d <= c.plateau; d++) assert.ok(H(c.railSample + d) >= PORTAL_H - 1e-6);
    assert.ok(H(c.railSample - c.plateau - RAMP_SAMPLES - 1) < PORTAL_H, 'ramp never comes down');
  }
  assert.equal(RAIL_STEP, 0.5);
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
test('the railway in front of Dongnimmun has no hairpin turn or overlapping station spur', () => {
  const samples = new SeoulMap().transport.railSamples;
  const local = samples.map((s, i) => ({ s, next: samples[(i + 1) % samples.length] }))
    .filter(({ s }) => s.x > W(-20) && s.x < W(-4) && s.z > W(-4) && s.z < W(5));
  assert.ok(local.length > 0);
  for (const { s, next } of local) {
    assert.ok(s.tx * next.tx + s.tz * next.tz > 0.5, 'rail direction must change gradually instead of doubling back');
  }
  // 독립문 앞 칸은 선로가 한 번만 지나감 (역까지 들어갔다 되돌아 나오는 갈래 없이)
  const inFront = samples.map((s, i) => (s.x > W(-14) && s.x < W(-5) && s.z > W(-1) && s.z < W(2) ? i : -1)).filter((i) => i >= 0);
  const runs = inFront.filter((i, j) => j === 0 || inFront[j - 1] !== i - 1).length;
  assert.ok(runs <= 1, 'remove the narrow out-and-back spur in front of the monument');
});
