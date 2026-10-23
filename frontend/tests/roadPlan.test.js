import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, LANDMARKS, T, RC, EX, NX, NZ, HX, HZ, ACTOR, nearLandmark } from '../src/game/seoulMap.js';
import { isMovingSurface } from '../src/game/mapConst.js';
import { DIRS, gridPath, isRoadSpeedTile, surfaceKind, findDriveRoute, isDrivableTile } from '../src/game/roadPlan.js';
import { PORTAL_H, DECK, CLEARANCE, FLAT_XZ, RESERVE_R, railSupports, isSite } from '../src/game/railPlan.js';
import { groundMasks, surfacePassable } from '../src/game/terrainSurface.js';
import { findWalkingRoute } from '../src/game/navigation.js';
import { Car, DEFAULT_TEMPLATE, DEFAULT_LOOK } from '../src/game/car.js';

const map = new SeoulMap();
const plan = map.transport;
const center = (k) => ({ x: (k % NX) + 0.5 - HX, z: Math.floor(k / NX) + 0.5 - HZ });
const SPAWN = (([x, z]) => ({ x, z }))(nearLandmark('gwanghwamun', 1.6, -1.4)); // 광화문광장 (World.spawn)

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

// 평면 공유: 상판 아래와 지상 이동면의 수직 간격 < 0.35 이면서 XZ 거리 < 1.9 → 포털 밖에서 0칸 (예전 고정 시드: 선로 370칸 중 237칸)
test('rail never shares ground with roads, paths, plazas, bridges or the expressway', () => {
  const shared = new Set();
  for (const s of plan.railSamples) {
    if (s.h - DECK >= CLEARANCE) continue;
    const [tx, tz] = map.t(s.x, s.z);
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      if (!map.inb(tx + dx, tz + dz)) continue;
      const k = map.i(tx + dx, tz + dz), c = center(k);
      if (isMovingSurface(map, k) && Math.hypot(c.x - s.x, c.z - s.z) < FLAT_XZ) shared.add(k);
    }
  }
  assert.equal(shared.size, 0, `${shared.size} tiles share the ground with the rail`);
  assert.equal(plan.metrics.flatOverlapCount, 0);
  // 선로가 이동면 칸 위를 지나는 곳(한강 수교의 강변도로·자전거길)은 전부 고가
  for (const s of plan.railSamples) {
    const [tx, tz] = map.t(s.x, s.z);
    if (isMovingSurface(map, map.i(tx, tz))) assert.ok(s.h - DECK >= CLEARANCE, `rail at grade over a surface at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
  }
});

test('roads enter the rail reserve only through the registered crossing portals', () => {
  let inReserve = 0;
  for (let k = 0; k < NX * map.tile.length / NX; k++) {
    if (!plan.roadClass[k] || !plan.railReserve[k]) continue;
    inReserve++;
    assert.ok(plan.portalMask[k], `road tile in the rail reserve outside a portal at ${center(k).x}, ${center(k).z}`);
  }
  assert.ok(inReserve > 0);
  // 예약대 = 선로 칸에서 체비쇼프 2칸 (랜드마크·공원 부지 칸은 뺌 — 선로는 부지를 안 지나고 도로도 원래 부지를 안 지나감)
  for (const k of plan.railTiles) for (let dz = -RESERVE_R; dz <= RESERVE_R; dz++) for (let dx = -RESERVE_R; dx <= RESERVE_R; dx++) {
    const x = (k % NX) + dx, z = Math.floor(k / NX) + dz;
    if (map.inb(x, z)) assert.equal(plan.railReserve[map.i(x, z)], isSite(map, map.i(x, z)) ? 0 : 1);
  }
});

// 철도 교차: 실제 도로가 철도를 건너는 곳 (2차선은 건너지 않음 · 4차선만 포털) — 12곳 이하, 45° 이상
test('at most 12 grade-separated crossings, all registered, high and square enough', () => {
  const c = plan.railCrossings;
  assert.ok(c.length >= 1 && c.length <= 12, `${c.length} crossings`);
  for (const x of c) {
    assert.ok(x.angleDeg >= 45, `crossing angle ${x.angleDeg}`);
    assert.ok(x.railHeight >= 1.4, `rail height ${x.railHeight}`);
    assert.ok(plan.roadEdges[x.roadEdgeId], 'crossing has no road');
    assert.ok(plan.railSamples[x.railSample].over, 'crossing sample is not marked as an overpass');
  }
  // 선로 아래를 XZ 로 지나는 차도 칸은 전부 어느 포털의 도로 줄에 속함
  const registered = new Set(c.flatMap((x) => x.line));
  for (const s of plan.railSamples) {
    const [tx, tz] = map.t(s.x, s.z), k = map.i(tx, tz);
    if (plan.roadClass[k]) assert.ok(registered.has(k), `unregistered road crossing at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
  }
  // 상판 아래 · 차 꼭대기 사이 여유 0.35 이상 (차 높이 = 기본 차 모양 × ACTOR)
  const carH = DEFAULT_LOOK.height * ACTOR;
  assert.ok(PORTAL_H >= Math.max(1.4, carH + 0.75));
  assert.ok(PORTAL_H - DECK - carH >= CLEARANCE, `clearance ${(PORTAL_H - DECK - carH).toFixed(2)}`);
});

test('no rail pier or collider stands on a road under the overpass', () => {
  const { pillars, colliders } = railSupports(plan.railSamples);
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
const CONNECTOR_LIMIT = 35; // 가장 긴 연결로 (칸, 지금 DDP 출입구 34.2 — 공원 부지를 돌아감)
test('every landmark door and station exit is next to a cement road', () => {
  const doors = LANDMARKS.filter((L) => !L.island && !L.inRiver && L.door).length;
  assert.equal(plan.targets.filter((t) => t.type === 'door').length, doors);
  assert.equal(plan.targets.filter((t) => t.type === 'station').length, plan.stationAnchors.length);
  for (const t of plan.targets) assert.ok(t.k >= 0 && t.dist <= TARGET_GAP, `${t.type} ${t.name} is ${t.dist} tiles from a road`);
});

test('the road network is one piece (with the riverside expressway) and connectors stay short', () => {
  assert.equal(plan.metrics.mainlandComponentCount, 1);
  assert.equal(plan.metrics.unreachedTargets, 0);
  assert.ok(plan.metrics.maxConnector <= CONNECTOR_LIMIT, `longest connector ${plan.metrics.maxConnector}`);
  assert.ok(plan.roadEdges.some((e) => e.class === RC.ARTERIAL) && plan.roadEdges.some((e) => e.class === RC.LOCAL));
});

test('cars reach every door and station from the spawn along roads', () => {
  const start = plan.targets.find((t) => t.name === 'gwanghwamun');
  assert.ok(start, 'gwanghwamun door');
  for (const t of plan.targets) {
    const route = findDriveRoute(map, plan, start.k, t.k, { roadsOnly: true });
    assert.ok(route, `no drive route to ${t.type} ${t.name} (${t.x.toFixed(1)}, ${t.z.toFixed(1)})`);
  }
  // 포털 개구부는 차가 설 수 있고, 예약대 다른 칸은 못 감
  const p = plan.railCrossings[0];
  assert.ok(p.line.filter((k) => plan.railReserve[k]).every((k) => isDrivableTile(map, plan, k)));
  const blocked = [...plan.railTiles].find((k) => !plan.portalMask[k] && map.express[k] === EX.NONE);
  assert.equal(isDrivableTile(map, plan, blocked), false);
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
  const local = plan.roadEdges.find((e) => e.kind === 'connector' && e.tiles.length > 12);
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
    ...LANDMARKS.filter((L) => !L.island && !L.inRiver && L.door).map((L) => ({ name: L.id, x: L.x + L.door[0], z: L.z + L.door[1] })),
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

test('planning time scales with the east-only ocean extension (median of 20 after 3 warm-ups)', () => {
  const runs = [];
  for (let i = 0; i < 23; i++) { const ms = new SeoulMap().transport.metrics.planMs; if (i >= 3) runs.push(ms); }
  runs.sort((a, b) => a - b);
  const median = (runs[9] + runs[10]) / 2;
  const budget = (130 * NX / 396) * (NZ / 330); // 2·4차선 블록 검사 기준 396×330칸에서 130ms, 동쪽 외해·한강 넓히기로 늘어난 칸 수에 비례
  assert.ok(median <= budget, `median plan time ${median.toFixed(1)} ms (budget ${budget.toFixed(1)} ms)`);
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
