import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { SeoulMap, PERSON } from '../src/game/seoulMap.js';
import * as railPlan from '../src/game/railPlan.js';
import { clearOfColliders } from '../src/game/collision.js';
import { stopWalkY, stopStepOk } from '../src/game/tramPlan.js';
import { clickMovementGoal } from '../src/game/clickMovement.js';

const worldSource=readFileSync(new URL('../src/game/world.js',import.meta.url),'utf8');
const underpassBody=worldSource.match(/canWalkUnder\([^)]*\) \{([^}]+)\}/)[1];
const canWalkUnder=new Function('x','z','rad=0.3',underpassBody);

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
  world.canWalkUnder=canWalkUnder;
  world.step = (x, z, nx, nz, y = ground(x, z)) => world.canWalk(nx, nz) && world.walkStepOk(x, z, nx, nz, y);
  return world;
}

function track(h, over = true) {
  return Array.from({ length: 25 }, (_, i) => ({ x: 0, z: i * 0.5 - 6, tx: 0, tz: 1, h, over }));
}

// 낮은 오르막 철도 아래도 높은 고가 아래와 동일하게 통과해야 한다.
test('reported Gwanghwamun position can be crossed beneath the raised track bed', () => {
  const map = new SeoulMap(), S = map.transport.railSamples, world = worldFor(S);
  const at = S.find((s) => s.x < -15 && s.x > -32 && Math.abs(s.z - 3) < 3 && s.h > 0.45 && s.h < 1.0);
  assert.ok(at, 'low ramp west of the 시청 stop');
  let z = at.z - 2.2;
  while (z < at.z && world.step(at.x, z, at.x, z + 0.05)) z += 0.05;
  assert.ok(z >= at.z, 'walking from the north passes beneath the raised track bed');
});

// 고가 기둥을 포함해 여러 평행 경로를 양방향으로 끝까지 통과한다.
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
  assert.ok(tries.every(([, blocked]) => !blocked), `blocked crossing: ${JSON.stringify(tries)}`);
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

test('road overpasses and lower decks can be walked under from either side, and cars pass underneath', () => {
  const world = worldFor(track(railPlan.TRAM_OVER_H));
  for (const sign of [-1, 1]) {
    for (let x = sign * 1.6; Math.abs(x) > 0.05; x -= sign * 0.05) assert.equal(world.step(x, 0, x - sign * 0.05, 0), true, `walk under the deck at ${x.toFixed(2)}`);
    assert.equal(worldFor(track(1.4)).step(sign * 1.5, 0, sign * 1.39, 0), true, 'low deck edges no longer block passage');
    assert.equal(world.step(sign * 1.6, 0, sign * 1.5, 0), true, 'space beside the track remains open');
  }
  assert.ok(railPlan.TRAM_OVER_H - 0.32 - railPlan.WALK_HEAD >= 0.1, 'deck bottom clears the head');
  assert.equal(world.canDrive(0, 0), true, 'existing vehicle clearance is preserved');
  assert.equal(worldFor(track(1.7, false)).canDrive(0, 0), true, 'vehicle clearance off the road stays unchanged too');
});

test('low rail ramps no longer block walking, including samples below the old 0.6 cutoff', () => {
  for (const h of [0.2, 0.42, 0.6, 0.8, 1.2]) {
    assert.equal(worldFor(track(h)).step(1.5, 0, 1.35, 0), true, `ramp height ${h}`);
  }
  assert.equal(worldFor(track(0)).step(1.5, 0, 1.35, 0), true, 'flat ground track remains crossable');
});

test('high viaducts remain walkable, using the feet height on raised ground and while airborne', () => {
  const world = worldFor(track(1.8));
  assert.ok(railPlan.WALK_HEAD >= 1.7 * PERSON, 'clearance includes the full avatar height');
  assert.equal(world.step(1.5, 0, 1.35, 0), true);
  assert.equal(world.step(1.5, 0, 1.35, 0, 0.3), true, 'airborne movement is not blocked by rail headroom');
  assert.equal(worldFor(track(1.8), () => 0.3).step(1.5, 0, 1.35, 0), true, 'raised ground below the railway stays passable');
});

test('curved and closing rail segments do not add hidden walls between samples', () => {
  const samples = [
    { x: -4, z: -4, h: 1.4, tx: 1, tz: 0, over: true },
    { x: 4, z: -4, h: 1.4, tx: 0, tz: 1, over: true },
    { x: 4, z: 4, h: 1.4, tx: -1, tz: 0, over: true },
    { x: -4, z: 4, h: 1.4, tx: 0, tz: -1, over: true },
  ];
  const world = worldFor(samples);
  for (const [x, z, nx, nz] of [[0, -5.5, 0, -5.39], [5.5, 0, 5.39, 0], [0, 5.5, 0, 5.39], [-5.5, 0, -5.39, 0]]) {
    assert.equal(world.step(x, z, nx, nz), true);
  }
  assert.equal(world.step(0, 0, 0.1, 0), true, 'empty loop interior remains walkable');
});

test('a resident saved inside the track can leave in either ramp direction', () => {
  const world = worldFor(track(1.4));
  let x = 0;
  while (x < 2) {
    assert.equal(world.step(x, 0, x + 0.05, 0), true, 'can escape an existing overlap');
    x += 0.05;
  }
  const ramp = track(1.4).map((s) => ({ ...s, h: 1.4 + s.z * 0.05 }));
  assert.equal(worldFor(ramp).step(0, 0, 0, -0.6), true, 'can leave down the ramp');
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
  assert.equal(world.step(st.x,1,st.x-.45,1,st.h+.3),false,'승강장 가장자리 보호는 유지한다');
});

test('철도 하부와 기둥은 클릭 길찾기도 통과하며 일반 벽 판정은 유지한다',()=>{
  const world=worldFor(track(1.4,false));
  const {pillars,colliders}=railPlan.railSupports(track(1.4,false));
  assert.ok(pillars.length>0);
  for(const p of pillars)assert.equal(world.canWalkUnder(p.x,p.z),true);
  assert.ok(colliders.every(c=>c.decor));
  assert.ok(clickMovementGoal(world.canWalkUnder.bind(world),{x:-3,z:0},{x:3,z:0},{width:8,height:16}));
  assert.equal(canWalkUnder.call({canWalk:()=>false},0,0),false,'일반 건물·벽을 통과시키지는 않는다');
  assert.equal(canWalkUnder.call({canWalk:()=>true,walkCeiling:()=>-10,groundY:()=>5},0,0),true,'철도 천장 높이로 길찾기를 막지 않는다');
});

// 엔진의 실제 수직 이동 코드를 실행해 수평 이동 없이 제자리 점프하는 경우도 검증한다.
const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const verticalStart = engine.indexOf('    if (!taxi.riding && !car.driving) {');
const vertical = engine.slice(verticalStart, engine.indexOf('    const dressing = ui.get().shop?.kind', verticalStart));
assert.ok(verticalStart >= 0 && vertical.includes('if (airborne)'), 'found the actual vertical movement code');
const updateVertical = new Function('world', 'player', 'vy', 'airborne', 'dt', 'PERSON', `
  const taxi = { riding: false }, car = { driving: false }, sfx = { step() {} };
  ${vertical}
  return { vy, airborne };
`);

test('jumping under a high viaduct is unrestricted and lands back on the ground', () => {
  for (const dt of [1 / 60, 0.1]) {
    const world = worldFor(track(1.8)), player = { position: { x: 0, z: 0, y: 0 } };
    let vy = 8.2 * PERSON, airborne = true, peak = 0;
    for (let i = 0; i < 180 && airborne; i++) {
      ({ vy, airborne } = updateVertical(world, player, vy, airborne, dt, PERSON));
      peak = Math.max(peak, player.position.y);
    }
    let baselineV=8.2*PERSON,baselinePeak=0;
    const baseline={position:{x:0,z:0,y:0}};let baselineAir=true;
    for(let i=0;i<180&&baselineAir;i++){
      const result=updateVertical({groundY:()=>0},baseline,baselineV,baselineAir,dt,PERSON);
      baselineV=result.vy;baselineAir=result.airborne;baselinePeak=Math.max(baselinePeak,baseline.position.y);
    }
    assert.ok(peak>0);
    assert.ok(Math.abs(peak-baselinePeak)<1e-8,'the rail underside no longer clamps the jump');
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
