import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, LANDMARKS, T, RC, EX, NX, NZ, HX, HZ, ACTOR, nearLandmark } from '../src/game/seoulMap.js';
import { isMovingSurface } from '../src/game/mapConst.js';
import { DIRS, gridPath, isRoadSpeedTile, findDriveRoute, isDrivableTile, ROAD_LIMITS } from '../src/game/roadPlan.js';
import { PORTAL_H, DECK, CLEARANCE, FLAT_XZ, RESERVE_R, railSupports } from '../src/game/railPlan.js';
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
  // 예약대 = 선로 칸에서 체비쇼프 2칸
  for (const k of plan.railTiles) for (let dz = -RESERVE_R; dz <= RESERVE_R; dz++) for (let dx = -RESERVE_R; dx <= RESERVE_R; dx++) {
    const x = (k % NX) + dx, z = Math.floor(k / NX) + dz;
    if (map.inb(x, z)) assert.equal(plan.railReserve[map.i(x, z)], 1);
  }
});

test('4 to 8 grade-separated crossings, all registered, high and square enough', () => {
  const c = plan.railCrossings;
  assert.ok(c.length >= 4 && c.length <= 8, `${c.length} crossings`);
  for (const x of c) {
    assert.ok(x.angleDeg >= 60, `crossing angle ${x.angleDeg}`);
    assert.ok(x.railHeight >= 1.4, `rail height ${x.railHeight}`);
    assert.ok(plan.roadEdges[x.roadEdgeId], 'crossing has no road edge');
    assert.ok(plan.railSamples[x.railSample].over, 'crossing sample is not marked as an overpass');
  }
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
    assert.ok(Math.hypot(c[i].x - c[j].x, c[i].z - c[j].z) >= ROAD_LIMITS.portalGap, 'portals closer than 14 tiles');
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

test('95% of habitable land is within 8 tiles of a cement road and every coast direction is reached', () => {
  assert.ok(plan.metrics.habitableCoveragePct >= 95, `${plan.metrics.habitableCoveragePct}%`);
  const edges = plan.anchors.filter((a) => a.type === 'edge').map((a) => a.name).sort();
  assert.deepEqual(edges, ['E', 'N', 'S', 'W']);
  for (const a of plan.anchors.filter((x) => x.type === 'edge')) assert.ok(plan.roadClass[a.k], `${a.name} edge anchor has no road`);
});

test('the mainland road network is one piece with few dead ends and is not a single ring', () => {
  assert.equal(plan.metrics.mainlandComponentCount, 1);
  assert.ok(plan.metrics.deadEndRatio <= 0.15, `dead-end ratio ${plan.metrics.deadEndRatio}`);
  assert.ok(plan.metrics.requiredAnchors <= ROAD_LIMITS.maxAnchors);
  assert.ok(plan.metrics.coverageAnchors <= ROAD_LIMITS.maxCoverage);
  assert.ok(plan.metrics.candidateK <= ROAD_LIMITS.kMax);
  // 원형 하나가 아니라 갈래가 많은 망: 교차로(차수 3+) 앵커가 넉넉함
  const deg = new Array(plan.anchors.length).fill(0);
  for (const e of plan.roadEdges) { deg[e.from]++; deg[e.to]++; }
  assert.ok(deg.filter((d) => d >= 3).length >= 40, 'too few junctions');
  assert.ok(plan.roadEdges.length > plan.anchors.length, 'graph has no loops');
  assert.ok(plan.roadEdges.some((e) => e.class === RC.ARTERIAL) && plan.roadEdges.some((e) => e.class === RC.LOCAL));
});

test('cars reach every road anchor from the spawn along cement roads', () => {
  const start = plan.anchors.find((a) => a.name === 'gwanghwamun');
  assert.ok(start, 'gwanghwamun door anchor');
  for (const a of plan.anchors) {
    const route = findDriveRoute(map, plan, start.k, a.k, { roadsOnly: true });
    assert.ok(route, `no drive route to ${a.type} ${a.name} (${a.x}, ${a.z})`);
  }
  // 포털 개구부는 차가 설 수 있고, 예약대 다른 칸은 못 감
  const p = plan.railCrossings[0];
  assert.ok(p.line.filter((k) => plan.railReserve[k]).every((k) => isDrivableTile(map, plan, k)));
  const blocked = [...plan.railTiles].find((k) => !plan.portalMask[k]);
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
  const arterial = plan.roadEdges.find((e) => e.class === RC.ARTERIAL && !e.fixed && e.tiles.length > 20);
  const local = plan.roadEdges.find((e) => e.class === RC.LOCAL && !e.fixed && e.tiles.length > 12);
  samples.push(['straight', arterial.tiles[10], arterial.tiles[11]], ['bottleneck', local.tiles[6], local.tiles[7]]);
  // 모서리: 방향이 바뀌는 도로 칸 (tiles 는 칸 번호 순이라 가운데 두 칸이 서로 붙어 있는 길만 고름)
  const touching = (k, j) => Math.abs((k % NX) - (j % NX)) <= 1 && Math.abs(Math.floor(k / NX) - Math.floor(j / NX)) <= 1;
  const bend = plan.roadEdges.find((e) => !e.fixed && e.tiles.length > 8 && e.class === RC.LOCAL && touching(e.tiles[e.tiles.length >> 1], e.tiles[(e.tiles.length >> 1) + 1]));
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

test('planning time scales with the east-only ocean extension (median of 20 after 3 warm-ups)', () => {
  const runs = [];
  for (let i = 0; i < 23; i++) { const ms = new SeoulMap().transport.metrics.planMs; if (i >= 3) runs.push(ms); }
  runs.sort((a, b) => a - b);
  const median = (runs[9] + runs[10]) / 2;
  const budget = (130 * NX / 396) * (NZ / 330); // 2·4차선 블록 검사 기준 396×330칸에서 130ms, 동쪽 외해·한강 넓히기로 늘어난 칸 수에 비례
  assert.ok(median <= budget, `median plan time ${median.toFixed(1)} ms (budget ${budget.toFixed(1)} ms)`);
});
