import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { SeoulMap, PERSON } from '../src/game/seoulMap.js';
import * as railPlan from '../src/game/railPlan.js';
import { clearOfColliders } from '../src/game/collision.js';
import { stopWalkY, stopStepOk } from '../src/game/tramPlan.js';

// 실제 buildRailway의 이동 규칙을 실행하되 캔버스가 필요한 열차·선로 렌더링만 생략한다.
const source = readFileSync(new URL('../src/game/railway.js', import.meta.url), 'utf8');
const build = source.slice(source.indexOf('export function buildRailway('), source.indexOf('// 예전 초록 순환열차 선로'));
const buildRailway = new Function('deps', `const { buildTrackMeshes, buildStop, Railway, stopWalkY, stopStepOk, railWalkCeiling, WALK_HEAD } = deps;
  const VIADUCT_CLIMB = 0.6;
  ${build.replace('export function', 'function')}
  return buildRailway;`)({
  buildTrackMeshes() {}, buildStop() {}, Railway: class { update() {} },
  stopWalkY, stopStepOk, ...railPlan,
});

function worldFor(samples, ground = () => 0, stations = []) {
  const cgrid = new Map();
  for (const c of railPlan.railSupports(samples).colliders) {
    for (let x = Math.floor((c.x - c.r) / 4); x <= Math.floor((c.x + c.r) / 4); x++) {
      for (let z = Math.floor((c.z - c.r) / 4); z <= Math.floor((c.z + c.r) / 4); z++) {
        const key = x * 1000 + z;
        if (!cgrid.has(key)) cgrid.set(key, []);
        cgrid.get(key).push({ type: 'c', ...c });
      }
    }
  }
  const world = {
    map: { transport: { railSamples: samples }, t: () => [0, 0], inb: () => false },
    stations, groundY: ground,
    canWalk: (x, z) => clearOfColliders(cgrid, x, z, 0.3),
    canDrive: (x, z) => clearOfColliders(cgrid, x, z, 0.12, false, true),
  };
  buildRailway(world);
  world.step = (x, z, nx, nz, y = ground(x, z)) => world.canWalk(nx, nz) && world.walkStepOk(x, z, nx, nz, y);
  return world;
}

function track(h, over = true) {
  return Array.from({ length: 25 }, (_, i) => ({ x: 0, z: i * 0.5 - 6, tx: 0, tz: 1, h, over }));
}

// 신고된 자리(옛 광화문광장 서쪽 모서리 앞 오르막 선로)는 광장을 경복궁 앞 큰길 밑으로 올리며 선로가 땅 높이로 내려옴
//  → 시청 서쪽에서 고가로 오르는 낮은 오르막에서 같은 검사 (높은 고가 밑은 걸어서 지나감: 아래 viaduct 검사)
test('reported Gwanghwamun position cannot be entered through the raised track bed', () => {
  const map = new SeoulMap(), S = map.transport.railSamples, world = worldFor(S);
  const at = S.find((s) => s.x < -15 && s.x > -32 && Math.abs(s.z - 3) < 3 && s.h > 0.45 && s.h < 1.0);
  assert.ok(at, 'low ramp west of the 시청 stop');
  let z = at.z - 2.2;
  while (z < at.z && world.step(at.x, z, at.x, z + 0.05)) z += 0.05;
  assert.ok(z < at.z, 'walking from the north stops before the raised track bed');
});

// 고가 기둥은 막고 기둥 사이는 지나감 (2026-10-30): 같은 횡단을 나란한 몇 줄로 해서 한 줄 이상은 양방향 끝까지
test('the road in front of Multicampus can be crossed beneath the track (between the pillars)', () => {
  const map = new SeoulMap(), world = worldFor(map.transport.railSamples);
  const crosses = (off) => {
    const start = [63.1 + off, 104.6], end = [64.9 + off, 109.1];
    for (const [from, to] of [[start, end], [end, start]]) {
      for (let i = 0; i < 100; i++) {
        const at = (t) => from.map((v, axis) => v + (to[axis] - v) * t / 100);
        const [x, z] = at(i), [nx, nz] = at(i + 1);
        if (!world.step(x, z, nx, nz)) return `${nx.toFixed(2)}, ${nz.toFixed(2)}`;
      }
    }
    return null;
  };
  const tries = [0, -0.6, 0.6, -1.2, 1.2].map((off) => [off, crosses(off)]);
  assert.ok(tries.some(([, blocked]) => !blocked), `every line blocked: ${JSON.stringify(tries)}`);
});

test('홍대 코인노래방 앞 강변 도로는 철도 아래로 양방향 통과할 수 있다', () => {
  const map = new SeoulMap(), world = worldFor(map.transport.railSamples);
  for (const [start, end] of [[-53.2, -49.5], [-49.5, -53.2]]) {
    for (let i = 0; i < 100; i++) {
      const x = start + (end - start) * i / 100, nx = start + (end - start) * (i + 1) / 100;
      assert.equal(world.step(x, 20.7, nx, 20.7), true, `blocked at ${nx}, 20.7`);
    }
  }
});

test('road overpasses (TRAM_OVER_H) can be walked under from either side, a lower deck still blocks the head, cars pass underneath', () => {
  const world = worldFor(track(railPlan.TRAM_OVER_H));
  for (const sign of [-1, 1]) {
    for (let x = sign * 1.6; Math.abs(x) > 0.05; x -= sign * 0.05) assert.equal(world.step(x, 0, x - sign * 0.05, 0), true, `walk under the deck at ${x.toFixed(2)}`);
    assert.equal(worldFor(track(1.4)).step(sign * 1.5, 0, sign * 1.39, 0), false, 'head cannot enter a 1.4 deck edge');
    assert.equal(world.step(sign * 1.6, 0, sign * 1.5, 0), true, 'space beside the track remains open');
  }
  assert.ok(railPlan.TRAM_OVER_H - 0.32 - railPlan.WALK_HEAD >= 0.1, 'deck bottom clears the head');
  assert.equal(world.canDrive(0, 0), true, 'existing vehicle clearance is preserved');
  assert.equal(worldFor(track(1.7, false)).canDrive(0, 0), true, 'vehicle clearance off the road stays unchanged too');
});

test('low ramps also block bodies, including samples below the old 0.6 cutoff', () => {
  for (const h of [0.2, 0.42, 0.6, 0.8, 1.2]) {
    assert.equal(worldFor(track(h)).step(1.5, 0, 1.35, 0), false, `ramp height ${h}`);
  }
  assert.equal(worldFor(track(0)).step(1.5, 0, 1.35, 0), true, 'flat ground track remains crossable');
});

test('high viaducts remain walkable, using the feet height on raised ground and while airborne', () => {
  const world = worldFor(track(1.8));
  assert.ok(railPlan.WALK_HEAD >= 1.7 * PERSON, 'clearance includes the full avatar height');
  assert.equal(world.step(1.5, 0, 1.35, 0), true);
  assert.equal(world.step(1.5, 0, 1.35, 0, 0.3), false, 'jumping cannot enter the deck');
  assert.equal(worldFor(track(1.8), () => 0.3).step(1.5, 0, 1.35, 0), false, 'raised ground reduces headroom');
});

test('curved and closing rail segments have continuous clearance between samples', () => {
  const samples = [
    { x: -4, z: -4, h: 1.4, tx: 1, tz: 0, over: true },
    { x: 4, z: -4, h: 1.4, tx: 0, tz: 1, over: true },
    { x: 4, z: 4, h: 1.4, tx: -1, tz: 0, over: true },
    { x: -4, z: 4, h: 1.4, tx: 0, tz: -1, over: true },
  ];
  const world = worldFor(samples);
  for (const [x, z, nx, nz] of [[0, -5.5, 0, -5.39], [5.5, 0, 5.39, 0], [0, 5.5, 0, 5.39], [-5.5, 0, -5.39, 0]]) {
    assert.equal(world.step(x, z, nx, nz), false);
  }
  assert.equal(world.step(0, 0, 0.1, 0), true, 'empty loop interior remains walkable');
});

test('a resident saved inside the track can walk out without moving into lower headroom', () => {
  const world = worldFor(track(1.4));
  let x = 0;
  while (x < 2) {
    assert.equal(world.step(x, 0, x + 0.05, 0), true, 'can escape an existing overlap');
    x += 0.05;
  }
  const ramp = track(1.4).map((s) => ({ ...s, h: 1.4 + s.z * 0.05 }));
  assert.equal(worldFor(ramp).step(0, 0, 0, -0.6), false, 'cannot deepen the overlap down the ramp');
  assert.equal(worldFor(ramp).step(0, 0, 0, 0.6), true, 'can leave toward more headroom');
});

test('station stairs and the alighting platform remain reachable beside the track', () => {
  const st = { x: -1.6, z: 0, h: 1.4, side: 1, sample: 12 };
  const world = worldFor(track(1.4), () => 0, [st]);
  let x = -4, y = 0;
  while (x < st.x) {
    const nx = Math.min(st.x, x + 0.05);
    assert.equal(world.step(x, -1.2, nx, -1.2, y), true, `stair at ${nx}`);
    x = nx; y = world.walkY(x, -1.2, y);
  }
  assert.ok(y > st.h, 'arrived on the platform');
  assert.equal(world.step(st.x, -1.2, st.x, -1.1, y), true, 'can move after alighting');
});

// 엔진의 실제 수직 이동 코드를 실행해 수평 이동 없이 제자리 점프하는 경우도 검증한다.
const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const verticalStart = engine.indexOf('    if (!taxi.riding && !car.driving) {');
const vertical = engine.slice(verticalStart, engine.indexOf('    const dressing = ui.get().shop?.kind', verticalStart));
assert.ok(verticalStart >= 0 && vertical.includes('if (airborne)'), 'found the actual vertical movement code');
const updateVertical = new Function('world', 'player', 'vy', 'airborne', 'dt', 'PERSON', `
  const taxi = { riding: false }, car = { driving: false }, sfx = { step() {} };
  const onGrassBlock = () => false;
  let jumpSafe = null;
  ${vertical}
  return { vy, airborne };
`);

test('jumping under a high viaduct stops at the underside and lands back on the ground', () => {
  for (const dt of [1 / 60, 0.1]) {
    const world = worldFor(track(1.8)), player = { position: { x: 0, z: 0, y: 0 } };
    let vy = 8.2 * PERSON, airborne = true, peak = 0;
    for (let i = 0; i < 180 && airborne; i++) {
      ({ vy, airborne } = updateVertical(world, player, vy, airborne, dt, PERSON));
      peak = Math.max(peak, player.position.y);
      assert.ok(player.position.y + railPlan.WALK_HEAD <= 1.8 - 0.32 + 1e-8, 'head stays below the deck');
    }
    assert.ok(peak > 0, 'can start jumping');
    assert.equal(airborne, false);
    assert.equal(player.position.y, 0);
  }
});

test('jumping beside the track and in worlds without railway clearance stays unrestricted', () => {
  for (const world of [worldFor(track(1.8)), { groundY: () => 0 }]) {
    const player = { position: { x: 3, z: 0, y: 0 } };
    let vy = 8.2 * PERSON, airborne = true, peak = 0;
    for (let i = 0; i < 180 && airborne; i++) {
      ({ vy, airborne } = updateVertical(world, player, vy, airborne, 1 / 60, PERSON));
      peak = Math.max(peak, player.position.y);
    }
    assert.ok(peak > 0.8);
    assert.equal(airborne, false);
    assert.equal(player.position.y, 0);
  }
});
