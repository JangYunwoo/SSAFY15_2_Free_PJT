import assert from 'node:assert/strict';
import { SeoulMap, LANDMARKS, T, WK, NX, NZ, HX, HZ, W, nearLandmark } from '../src/game/seoulMap.js';

// 아래 좌표는 넓히기 전(1배) 값을 W() 로 넓혀서 검사한다 (mapConst.js WORLD_SCALE)
// 넓히기 전 x0..x1 칸 구간을 넓힌 칸 중심들로 (끝 칸 포함)
const span = (x0, x1, step = 1) => { const out = []; for (let x = Math.floor(W(x0)); x <= Math.floor(W(x1 + 1)) - 1; x += step) out.push(x); return out; };
import { groundMasks, visibleGround, visibleTerrain, walkableSurface, smallBridgeDeck } from '../src/game/terrainSurface.js';

const map = new SeoulMap();
const { land, stream } = groundMasks(map);
// 시험장 서쪽 물길과 기존 선로 아래 지천을 임의로 흙으로 메우지 않는다.
//  넓힌 칸은 물길 폭이 그대로라 같은 칸이 아니라 '그 줄의 옛 자리 ±1.5 안에 물 칸 2개'로 확인
for (const [x0, z0] of [[45, -83.5], [46, -77.5]]) {
  const x = W(x0), z = W(z0);
  const water = [-1.5, -0.5, 0.5, 1.5].filter((d) => map.tileAt(x + d, z) === T.WATER).length;
  assert.ok(water >= 2, `Original stream was filled near ${x}, ${z}`);
}
// 이 지천 위에는 다리가 생긴다 (넓힌 양화대교 끝이 덮으면 한강 다리 칸이 된다). 흙으로 메워지지만 않으면 된다.
const [streamX, streamZ] = map.t(W(37.5), W(12.5));
const streamIndex = map.i(streamX, streamZ);
assert.ok([T.WATER, T.BRIDGE].includes(map.tileAt(W(37.5), W(12.5))));
if (map.tileAt(W(37.5), W(12.5)) === T.WATER) assert.equal(map.wk[streamIndex], WK.STREAM);
for (const site of LANDMARKS) {
  // 공원과 석촌호수는 부지 안의 물길을 그대로 둔다. 시설 바닥만 검사한다.
  if (!site.ground || site.inRiver || site.island) continue;
  map.each(site.x - site.hw, site.x + site.hw - 0.01, site.z - site.hd, site.z + site.hd - 0.01, (k, x, z) => {
    assert.notEqual(map.tile[k], T.WATER, `${site.id}: water below the landmark at ${x}, ${z}`);
    assert.ok(visibleTerrain(map, land, stream, x, z), `${site.id}: rendered water below the landmark at ${x}, ${z}`);
  });
}

for (const site of LANDMARKS) {
  if (site.inRiver || site.island) continue;
  if (site.ground) assert.notEqual(map.tileAt(site.x, site.z), T.WATER, `${site.id}: center is underwater`);
  if (!site.door) continue;
  const x = site.x + site.door[0], z = site.z + site.door[1];
  assert.ok(walkableSurface(map, land, stream, x, z), `${site.id}: entrance has no walkable ground`);
}

const seen = new Uint8Array(NX * NZ);
let bridgeGroups = 0;
for (let start = 0; start < seen.length; start++) {
  if (seen[start] || map.tile[start] !== T.BRIDGE || map.bkind[start] !== 2) continue;
  bridgeGroups++;
  const component = [start], shore = new Set();
  let minX = NX, maxX = 0, minZ = NZ, maxZ = 0;
  seen[start] = 1;
  for (let head = 0; head < component.length; head++) {
    const k = component[head], tx = k % NX, tz = (k / NX) | 0;
    minX = Math.min(minX, tx); maxX = Math.max(maxX, tx);
    minZ = Math.min(minZ, tz); maxZ = Math.max(maxZ, tz);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = tx + dx, z = tz + dz;
      if (!map.inb(x, z)) continue;
      const next = map.i(x, z), t = map.tile[next];
      if (t === T.BRIDGE && map.bkind[next] === 2 && !seen[next]) { seen[next] = 1; component.push(next); }
      else if (t !== T.WATER && t !== T.BRIDGE) shore.add(next);
    }
  }
  const visited = new Set();
  let banks = 0;
  for (const first of shore) {
    if (visited.has(first)) continue;
    banks++;
    const queue = [first]; visited.add(first);
    for (let head = 0; head < queue.length; head++) {
      const k = queue[head], tx = k % NX, tz = Math.floor(k / NX);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = tx + dx, z = tz + dz;
        if (!map.inb(x, z) || x < minX - 3 || x > maxX + 3 || z < minZ - 3 || z > maxZ + 3) continue;
        const next = map.i(x, z);
        if (visited.has(next) || map.tile[next] === T.WATER || map.tile[next] === T.BRIDGE) continue;
        visited.add(next); queue.push(next);
      }
    }
  }
  assert.ok(banks >= 2, `Bridge at ${start % NX - HX}, ${Math.floor(start / NX) - HZ} connects only one bank`);
}

// A tile-only walker used to pass this rendered-water shore near Gyeongdong.
assert.ok(!visibleGround(land, stream, W(43.375), 0));
assert.ok(!walkableSurface(map, land, stream, W(43.375), 0));
// The stream junction shown on the minimap must remain visible as one waterway.
for (const x of [42.5, 43.5, 44.5].map(W)) {
  assert.ok(!visibleTerrain(map, land, stream, x, W(0.5)), `Stream junction is filled at ${x}, 0.5`);
}
// The long sand-colored strip beside Wangsimni was drawn over Cheonggyecheon water.
// Keep the rail-routing tile grid unchanged while removing its ground and beach overlay.
for (const x of [36, 37, 38, 39, 40, 41, 42, 42.5, 43, 43.5].map(W)) {
  assert.ok(!visibleTerrain(map, land, stream, x, 0), `Confluence surface gap remains at ${x}, 0`);
  assert.ok(!walkableSurface(map, land, stream, x, 0), `Confluence still allows walking at ${x}, 0`);
}
assert.ok(visibleTerrain(map, land, stream, W(40), W(-0.5) - 1), 'Unrelated north bank was removed');

// The old Heunginjimun deck must not interrupt the Cheonggyecheon water surface.
//  넓힌 칸에서는 물길이 z=-1·0 두 줄에 걸쳐 비스듬히 지나감 → 칸마다 둘 중 하나는 물, 다리는 없음
for (const x of span(10, 32)) {
  const rows = [-0.5, 0.5].map((z) => map.tileAt(x + 0.5, z));
  assert.ok(rows.includes(T.WATER) && !rows.includes(T.BRIDGE), `Cheonggyecheon is blocked at ${x}`);
  assert.ok(!walkableSurface(map, land, stream, x + 0.5, 0.5));
}
for (const x of span(19, 23)) {
  assert.equal(map.tileAt(x + 0.5, 0.5), T.WATER, `Heunginjimun bridge remains at ${x}, 0`);
}
for (const x of span(9, 33)) {
  assert.equal(map.tileAt(x + 0.5, 0.5), T.WATER, `Cheonggyecheon bank strip remains at ${x}, 0`);
  assert.ok(!visibleTerrain(map, land, stream, x + 0.5, 0.5));
  assert.ok(!walkableSurface(map, land, stream, x + 0.5, 0.5));
}

// 광화문 동쪽에서 한쪽 둑으로만 이어지던 부유 다리는 물길로 복구한다.
for (const x of span(3, 8)) {
  assert.notEqual(map.tileAt(x + 0.5, -0.5), T.BRIDGE, `Dangling bridge at ${x}, -1`);
}

// 창포원 앞 중랑천 건널목 (seoulMap.ensureChangpowonCrossing): 넓히기 전 x47~48 · z-89~-88 자리를 넓힌 칸으로
const crossX = span(47, 48), crossZ = span(-89, -88);
for (const z of crossZ) {
  assert.ok(crossX.filter((x) => map.tileAt(x + 0.5, z + 0.5) === T.BRIDGE).length >= 2, `Changpowon crossing misses the stream at z=${z}`);
}
for (const z of [crossZ[0] - 1, crossZ.at(-1) + 1]) {
  assert.ok(crossX.some((x) => map.tileAt(x + 0.5, z + 0.5) === T.WATER), `Changpowon stream breaks beside the crossing at z=${z}`);
}
const canCross = (x, z) => walkableSurface(map, land, stream, x, z)
  && [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]
    .every(([dx, dz]) => walkableSurface(map, land, stream, x + dx, z + dz)
      || smallBridgeDeck(map, x + dx, z + dz)
      || map.t(x + dx, z + dz).every((v, i) => v === map.t(x, z)[i]));
const crossMid = crossZ[crossZ.length >> 1] + 0.5;
for (let x = W(45.5); x <= W(50.5); x += 0.05) {
  assert.ok(canCross(x, crossMid), `Changpowon bridge entry is blocked at ${x.toFixed(2)}, ${crossMid}`);
}
for (const z of span(-93, -90)) for (const x of span(46, 48)) {
  assert.notEqual(map.tileAt(x + 0.5, z + 0.5), T.BRIDGE, `Old T-shaped Changpowon bridge remains at ${x}, ${z}`);
}

// 광화문 시작점에서 각 시설물 입구까지 지형만 기준으로 실제 경로가 이어지는지 확인.
// 오브젝트 충돌은 브라우저 시연에서 별도로 검사한다.
const reachable = new Uint8Array(NX * NZ);
const start = map.i(...map.t(...nearLandmark('gwanghwamun', 1.6, -1.4)));
const queue = [start]; reachable[start] = 1;
for (let head = 0; head < queue.length; head++) {
  const k = queue[head], tx = k % NX, tz = Math.floor(k / NX);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = tx + dx, z = tz + dz;
    if (!map.inb(x, z)) continue;
    const next = map.i(x, z);
    if (reachable[next] || !canCross(x + 0.5 - HX, z + 0.5 - HZ)) continue;
    reachable[next] = 1;
    queue.push(next);
  }
}
for (const site of LANDMARKS) {
  if (!site.door) continue;
  const x = site.x + site.door[0], z = site.z + site.door[1];
  assert.ok(reachable[map.i(...map.t(x, z))], `${site.id}: entrance disconnected from spawn`);
}

let sampled = 0;
for (let z = -HZ + 1; z < HZ - 1; z += 0.5) {
  for (let x = -HX + 1; x < HX - 1; x += 0.5) {
    if (map.tileAt(x, z) !== T.BRIDGE) {
      assert.equal(walkableSurface(map, land, stream, x, z), visibleTerrain(map, land, stream, x, z));
    }
    sampled++;
  }
}

// Shorelines are smooth inside tiles; making every tile a solid square regresses the 3D map.
let partialShoreTiles = 0;
for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
  const x = tx - HX, z = tz - HZ;
  const corners = [[0.125, 0.125], [0.875, 0.125], [0.125, 0.875], [0.875, 0.875]]
    .map(([dx, dz]) => visibleTerrain(map, land, stream, x + dx, z + dz));
  if (corners.some(Boolean) && !corners.every(Boolean)) partialShoreTiles++;
}
assert.ok(partialShoreTiles > 100, 'The entire map has been reduced to square tiles');

// 교통 계획 불변조건: 선로와 지상 이동면 평면 공유 0 · 예약대 안 차도는 포털뿐 · 입체교차 4~8곳 · 커버리지 · 한 덩어리
const plan = map.transport;
assert.equal(plan.metrics.flatOverlapCount, 0, 'rail shares ground with a road, path, plaza, bridge or expressway');
for (let k = 0; k < plan.roadClass.length; k++) {
  if (plan.roadClass[k] && plan.railReserve[k]) assert.ok(plan.portalMask[k], `road inside the rail reserve outside a portal at tile ${k}`);
  if (plan.roadClass[k]) assert.ok(map.tile[k] === T.ROAD || map.tile[k] === T.BRIDGE, `road tile ${k} is not cement`);
}
assert.ok(plan.railCrossings.length >= 4 && plan.railCrossings.length <= 8, `${plan.railCrossings.length} rail crossings`);
for (const c of plan.railCrossings) {
  assert.ok(c.railHeight >= 1.4, `crossing at ${c.x}, ${c.z} is only ${c.railHeight} high`);
  assert.ok(c.angleDeg >= 60, `crossing at ${c.x}, ${c.z} meets at ${c.angleDeg} degrees`);
}
assert.ok(plan.metrics.habitableCoveragePct >= 95, `road coverage ${plan.metrics.habitableCoveragePct}%`);
assert.equal(plan.metrics.mainlandComponentCount, 1, 'cement road network is split');
assert.ok(plan.metrics.deadEndRatio <= 0.15, `dead-end ratio ${plan.metrics.deadEndRatio}`);
console.log(`Transport OK: ${plan.railCrossings.length} grade-separated crossings, ${plan.metrics.flatOverlapCount} flat rail/road overlaps, ${plan.metrics.habitableCoveragePct}% road coverage, ${plan.metrics.roadTileCount} road tiles, ${(plan.metrics.deadEndRatio * 100).toFixed(1)}% dead ends, hash ${plan.metrics.determinismHash}`);

console.log(`Terrain OK: ${LANDMARKS.length} landmarks, ${bridgeGroups} small-bridge groups, ${partialShoreTiles} smoothed shore tiles, ${queue.length} reachable tiles, ${sampled} surface samples`);
