import ROADS from '../src/data/roads.json' with { type: 'json' };
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, LANDMARKS, T, RC, EX, NX, NZ, HX, HZ, ACTOR, nearLandmark } from '../src/game/seoulMap.js';
import { LANDMARK_SITES } from '../src/data/landmarkSites.js';
import { isMovingSurface } from '../src/game/mapConst.js';
import { DIRS, gridPath, isRoadSpeedTile, surfaceKind, findDriveRoute, isDrivableTile } from '../src/game/roadPlan.js';
import { STATION_ROAD_R } from '../src/game/roadPaint.js';
import { DECK, CLEARANCE, railSupports } from '../src/game/railPlan.js';
import { bridgePierRows } from '../src/game/bridgePiers.js';
import { groundMasks, surfacePassable } from '../src/game/terrainSurface.js';
import { findWalkingRoute } from '../src/game/navigation.js';
import { Car, DEFAULT_TEMPLATE, DEFAULT_LOOK } from '../src/game/car.js';

const map = new SeoulMap();
const plan = map.transport;
const center = (k) => ({ x: (k % NX) + 0.5 - HX, z: Math.floor(k / NX) + 0.5 - HZ });
const SPAWN = (([x, z]) => ({ x, z }))(nearLandmark('gwanghwamun', 0.5, 1)); // 광화문광장 (World.spawn)

test('same seed builds identical transport plans', () => {
  const again = new SeoulMap().transport;
  assert.equal(again.metrics.determinismHash, plan.metrics.determinismHash);
  assert.deepEqual(again.railTiles, plan.railTiles);
  assert.deepEqual(again.roadClass, plan.roadClass);
  assert.deepEqual(again.railReserve, plan.railReserve);
  assert.deepEqual(again.railCrossings.map((c) => c.tile), plan.railCrossings.map((c) => c.tile));
});

test('search order is fixed: E W S N SE NE SW NW and ties by tile index', () => {
  assert.deepEqual(DIRS, [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]);
  // 열린 땅에서 대각선 목표: 동률 경로가 여러 개여도 언제나 같은 칸 순서
  const start = 100 * NX + 100, goal = 103 * NX + 104;
  const a = gridPath(() => true, () => 1, start, goal), b = gridPath(() => true, () => 1, start, goal);
  assert.deepEqual(a, b);
  assert.equal(a[0], start); assert.equal(a.at(-1), goal);
  // 지천(wet) 칸은 대각선으로 못 건넘 → 다리가 양쪽 둑에 변으로 닿음
  const wet = (k) => k % NX === 101;
  const p = gridPath(() => true, () => 1, 100 * NX + 100, 101 * NX + 102, { wet });
  for (let i = 1; i < p.length; i++) {
    const dx = (p[i] % NX) - (p[i - 1] % NX), dz = Math.floor(p[i] / NX) - Math.floor(p[i - 1] / NX);
    if (dx && dz) assert.ok(!wet(p[i]) && !wet(p[i - 1]), 'diagonal step touches stream water');
  }
});

// 2호선 순환열차: 땅 위 전용 선로 · 도로·길·광장은 고가로 넘음 (예약대·포털 없음) · 지상 이동면과 같은 높이로 만나지 않음
test('the tram never shares ground with roads, paths or plazas: it rises over them', () => {
  assert.equal(plan.railReserve.reduce((a, b) => a + b, 0), 0);
  assert.equal(plan.portalMask.reduce((a, b) => a + b, 0), 0);
  assert.deepEqual(plan.railCrossings, []);
  for (const s of plan.railSamples) {
    const k = map.i(...map.t(s.x, s.z));
    if (isMovingSurface(map, k)) assert.ok(s.h - DECK >= CLEARANCE, `tram at ${s.h.toFixed(2)} over a surface at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
  }
});

test('no tram bridge pier or collider stands on a road', () => {
  const { pillars, colliders } = railSupports(plan.railSamples, bridgePierRows(map));
  for (const p of [...pillars, ...colliders]) {
    const [tx, tz] = map.t(p.x, p.z);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const k = map.i(tx + dx, tz + dz), c = center(k);
      if (!plan.roadClass[k]) continue;
      assert.ok(Math.max(Math.abs(c.x - p.x), Math.abs(c.z - p.z)) > 0.5 + (p.r ?? 0.26), `support blocks the road at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
    }
  }
});

// 예전 커버리지(거주 땅 95% 가 도로 8칸 안) 대신: 출입구·역 출구가 모두 차도 옆 · 한 덩어리 · 연결로 길이 상한
const TARGET_GAP = 5;      // 출입구·역 출구에서 가장 가까운 차도 칸까지 (칸)
const CONNECTOR_LIMIT = 37; // 가장 긴 연결로 (칸, 지금 가양대교 북쪽 끝 36.6 — 하구 북쪽 강가는 강변북로뿐이라 가장 가까운 동네 길까지)
test('every landmark door and station exit is next to a cement road', () => {
  // 건물·부지 출입구까지 들어가는 짧은 차도는 내지 않음 (걸어서 들어감) · 레이스 출발 깃발 앞 출입구(carDoor · 운전면허시험장)만
  assert.deepEqual(plan.targets.filter((t) => t.type === 'door').map((t) => t.name), LANDMARKS.filter((L) => L.door && LANDMARK_SITES[L.id]?.carDoor).map((L) => L.id));
  assert.equal(plan.targets.filter((t) => t.type === 'station').length, plan.stationAnchors.length);
  for (const t of plan.targets.filter((q) => q.type === 'door')) assert.ok(t.k >= 0 && t.dist <= TARGET_GAP, `${t.type} ${t.name} is ${t.dist} tiles from a road`);
  // 역(2호선 정류장)은 차도 진입로 없이 걸어서 (roadSource.trimStationStubs) · 그래도 도로망 근처 (STATION_ROAD_R · 시청역은 남산 · 광화문 둘레에 차도가 없어 26칸)
  for (const t of plan.targets.filter((q) => q.type === 'station')) assert.ok(t.k >= 0 && t.dist <= STATION_ROAD_R, `station ${t.name} is ${t.dist} tiles from a road`);
});

// 역으로 가는 막다른 진입로가 없음: 역 출구 가까이에서 끝나는 짧은 막다른 토막 · 역 연결로
test('no dead-end access roads lead to a station platform', () => {
  const exits = plan.stationAnchors.map((s) => [s.exitX, s.exitZ]), key = (p) => p.map((v) => Math.round(v * 1000) / 1000).join();
  const uses = new Map(); for (const r of ROADS.roads) for (const p of new Set(r.points.map(key))) uses.set(p, (uses.get(p) || 0) + 1);
  const len = (pts) => pts.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
  const stubs = ROADS.roads.filter((r) => [r.points[0], r.points.at(-1)].some((e) => uses.get(key(e)) === 1 && exits.some((x) => Math.hypot(e[0] - x[0], e[1] - x[1]) <= 4.5)) && len(r.points) <= 12);
  assert.deepEqual(stubs.map((r) => r.name), []);
});

test('the road network is one piece (with the riverside expressway) and connectors stay short', () => {
  assert.equal(plan.metrics.mainlandComponentCount, 1);
  assert.equal(plan.metrics.unreachedTargets, 0);
  assert.ok(plan.metrics.maxConnector <= CONNECTOR_LIMIT, `longest connector ${plan.metrics.maxConnector}`);
  assert.ok(plan.roadEdges.some((e) => e.class === RC.LOCAL)); // 차선 폭은 모두 2차선으로 통일 (한강 다리만 4차선)
});

test('cars reach every door and station from the spawn along roads', () => {
  const start = plan.targets.find((t) => t.type === 'station'); // 출입구 차도가 없어서 첫 역에서
  assert.ok(start, 'a station target');
  for (const t of plan.targets) {
    const route = findDriveRoute(map, plan, start.k, t.k, { roadsOnly: true });
    assert.ok(route, `no drive route to ${t.type} ${t.name} (${t.x.toFixed(1)}, ${t.z.toFixed(1)})`);
  }
});

test('a real car body fits on straights, corners, bottlenecks and under every overpass', () => {
  const { land, stream } = groundMasks(map);
  const { colliders } = railSupports(plan.railSamples);
  const clear = (x, z, r) => colliders.every((c) => Math.hypot(x - c.x, z - c.z) >= c.r + r);
  const world = { map, canDrive: (x, z, r = 0.12) => surfacePassable(map, land, stream, x, z, r, true) && clear(x, z, r), clearOfColliders: clear };
  const car = { tpl: DEFAULT_TEMPLATE, world, heading: 0 };
  const fits = (k, j) => { const a = center(k), b = center(j), h = Math.atan2(b.x - a.x, b.z - a.z); return Car.prototype.fits.call(car, a.x, a.z, h); };
  const samples = [];
  for (const x of plan.railCrossings) { const mid = x.line.length >> 1; samples.push(['portal', x.line[mid], x.line[mid + 1]]); }
  const arterial = plan.roadEdges.find((e) => e.kind === 'expressway' && e.tiles.length > 20);
  // 좁은 2차선 길: 긴 연결로 (없으면 같은 2차선 일반 길 · 한강대교 남쪽 연결로를 한강대로로 바꾼 뒤 12칸 넘는 연결로가 없어짐)
  const local = plan.roadEdges.find((e) => e.kind === 'connector' && e.tiles.length > 12) || plan.roadEdges.find((e) => e.kind === 'local' && e.tiles.length > 12);
  samples.push(['straight', arterial.tiles[10], arterial.tiles[11]], ['bottleneck', local.tiles[6], local.tiles[7]]);
  // 모서리: 방향이 바뀌는 도로 칸 (가운데 두 칸이 서로 붙어 있는 2차선 길)
  const touching = (k, j) => Math.abs((k % NX) - (j % NX)) <= 1 && Math.abs(Math.floor(k / NX) - Math.floor(j / NX)) <= 1;
  const bend = plan.roadEdges.find((e) => e.kind === 'link' && e.tiles.length > 8 && touching(e.tiles[e.tiles.length >> 1], e.tiles[(e.tiles.length >> 1) + 1]));
  samples.push(['corner', bend.tiles[bend.tiles.length >> 1], bend.tiles[(bend.tiles.length >> 1) + 1]]);
  for (const [kind, k, j] of samples) assert.ok(fits(k, j), `car does not fit (${kind}) at ${center(k).x}, ${center(k).z}`);
});

test('every landmark door and station exit is walkable to the spawn', () => {
  const { land, stream } = groundMasks(map);
  const memo = new Map();
  const canWalk = (x, z) => {
    const key = `${Math.round(x * 20)},${Math.round(z * 20)}`;
    if (!memo.has(key)) memo.set(key, surfacePassable(map, land, stream, x, z, 0.3, false));
    return memo.get(key);
  };
  const targets = [
    ...LANDMARKS.filter((L) => !L.island && L.door).map((L) => ({ name: L.id, x: L.x + L.door[0], z: L.z + L.door[1] })),
    ...plan.stationAnchors.map((s) => ({ name: `${s.name}역`, x: s.exitX, z: s.exitZ })),
  ];
  for (const t of targets) {
    const route = findWalkingRoute(canWalk, SPAWN, t, { step: 1, radius: 1.8 });
    assert.ok(route, `${t.name} is not walkable from the spawn`);
  }
});

test('car speed: cement roads, plazas, bridges and the expressway are paved, footpaths are not', () => {
  let path = -1, road = -1, grass = -1;
  for (let k = 0; k < plan.roadClass.length && (path < 0 || road < 0 || grass < 0); k++) {
    if (path < 0 && map.tile[k] === T.PATH && !plan.roadClass[k]) path = k;
    if (road < 0 && plan.roadClass[k] && map.tile[k] === T.ROAD) road = k;
    if (grass < 0 && map.tile[k] === T.GRASS && !plan.roadClass[k]) grass = k;
  }
  assert.equal(isRoadSpeedTile(map, path), false);
  assert.equal(isRoadSpeedTile(map, grass), false);
  assert.equal(isRoadSpeedTile(map, road), true);
  // 차도는 전부 T.ROAD(또는 다리) — 황토 보행로와 섞이지 않음
  for (let k = 0; k < plan.roadClass.length; k++) if (plan.roadClass[k]) assert.ok(map.tile[k] === T.ROAD || map.tile[k] === T.BRIDGE, 'road tile is not cement');
});

test('car surface: plazas are their own surface, the rest matches the paved/unpaved split', () => {
  let plazas = 0;
  for (let k = 0; k < plan.roadClass.length; k++) {
    const s = surfaceKind(map, k);
    assert.equal(s !== 'offroad', isRoadSpeedTile(map, k));
    if (s === 'plaza') { plazas++; assert.equal(map.tile[k], T.PLAZA); assert.ok(!plan.roadClass[k]); }
    if (plan.roadClass[k]) assert.equal(s, 'road');
  }
  assert.ok(plazas > 0, 'the island has plazas');
});

// 도로 계획 시간은 러너 부하에 따라 몇 배씩 출렁여서(같은 코드가 CI 에서 100 ~ 490ms) 고정 ms 로 재지 않고,
//  같은 격자(NX×NZ) 크기의 기준 작업을 매번 바로 앞에서 재서 그 비율로 판정한다 (둘 다 같은 부하를 받음)
//  기준 작업: 지도 격자를 4방향으로 채우기 (칸 수에 비례 · 결정적) → 동쪽 외해 · 한강 넓히기처럼 칸 수가 늘면 같이 늘어남
function gridBaselineMs() {
  const N = NX * NZ, seen = new Uint8Array(N), queue = new Int32Array(N);
  const t0 = performance.now();
  let sum = 0;
  for (let rep = 0; rep < 12; rep++) {
    seen.fill(0);
    let head = 0, tail = 0;
    queue[tail++] = (NZ >> 1) * NX + (NX >> 1); seen[queue[0]] = 1;
    while (head < tail) {
      const k = queue[head++], x = k % NX, z = (k / NX) | 0;
      sum += k & 7;
      if (x > 0 && !seen[k - 1] && (k * 7 + rep) % 13) { seen[k - 1] = 1; queue[tail++] = k - 1; }
      if (x < NX - 1 && !seen[k + 1] && (k * 5 + rep) % 11) { seen[k + 1] = 1; queue[tail++] = k + 1; }
      if (z > 0 && !seen[k - NX]) { seen[k - NX] = 1; queue[tail++] = k - NX; }
      if (z < NZ - 1 && !seen[k + NX]) { seen[k + NX] = 1; queue[tail++] = k + NX; }
    }
  }
  assert.ok(sum > 0);
  return performance.now() - t0;
}
// 계획 시간 ÷ 기준 작업 시간의 한도. 2·4차선 블록 검사가 들어간 지금 지도에서 중앙값이 2.9 ~ 3.2 (2026-10-30 로컬 · main 과 같음)
//  → 공용 러너 흔들림을 받으면서 계획이 2배쯤 느려지면 걸리게 6
const PLAN_RATIO_MAX = 6;
// runs: [{ plan, base }] (워밍업 뺀 것) → 비율 중앙값과 통과 여부
const planRatioVerdict = (runs) => {
  const mid = (a) => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
  const ratio = mid(runs.map((r) => r.plan / r.base));
  return { ratio, plan: mid(runs.map((r) => r.plan)), base: mid(runs.map((r) => r.base)), ok: ratio <= PLAN_RATIO_MAX };
};

test('plan time verdict: judged by the ratio to the baseline, so a slow runner passes and a slower plan fails', () => {
  const normal = [{ plan: 38, base: 12.5 }, { plan: 42, base: 13 }, { plan: 36, base: 11.5 }];
  assert.equal(planRatioVerdict(normal).ok, true);
  // 러너가 5배 느려져도 두 시간이 같이 늘어나면 통과 (예전 고정 266ms 는 여기서 실패했다)
  assert.equal(planRatioVerdict(normal.map((r) => ({ plan: r.plan * 5, base: r.base * 5 }))).ok, true);
  // 계획만 3배 느려지면 실패
  const slower = planRatioVerdict(normal.map((r) => ({ plan: r.plan * 3, base: r.base })));
  assert.equal(slower.ok, false);
  assert.ok(slower.ratio > PLAN_RATIO_MAX);
});

test('planning time scales with the east-only ocean extension (plan ÷ grid baseline, median of 9 after 2 warm-ups)', () => {
  const runs = [];
  for (let i = 0; i < 11; i++) {
    const base = gridBaselineMs(), plan = new SeoulMap().transport.metrics.planMs; // 매번 바로 앞에서 재서 같은 부하를 받게
    if (i >= 2) runs.push({ plan, base });
  }
  const v = planRatioVerdict(runs);
  assert.ok(v.ok, `median plan/baseline ratio ${v.ratio.toFixed(2)} (max ${PLAN_RATIO_MAX}) · plan ${v.plan.toFixed(1)} ms · baseline ${v.base.toFixed(1)} ms`);
});

// 도로가 지천을 메워도(한쪽 둑 다리 → 땅) 물길이 끊기지 않음: 물 덩어리 수가 도로 없는 지도와 같음
test('cement roads never cut a stream in two', () => {
  const pieces = (m) => {
    const N = NX * NZ, seen = new Uint8Array(N), wet = (k) => (m.tile[k] === T.WATER || m.tile[k] === T.BRIDGE) && m.wk[k] !== 0;
    let n = 0;
    for (let s = 0; s < N; s++) {
      if (seen[s] || !wet(s)) continue;
      n++; const q = [s]; seen[s] = 1;
      while (q.length) { const k = q.pop(); for (const d of [1, -1, NX, -NX]) { const j = k + d; if (j >= 0 && j < N && !seen[j] && wet(j)) { seen[j] = 1; q.push(j); } } }
    }
    return n;
  };
  assert.equal(pieces(map), pieces(new SeoulMap(2026, { roads: null })));
});
