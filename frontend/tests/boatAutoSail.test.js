import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { AUTO_LOOKAHEAD, AUTO_STUCK_SECONDS, boatAutoTarget, createBoatAutoPilot, roomyBoatRoute, roomyWater } from '../src/game/boatAutoSail.js';
import { buildBoatRoute } from '../src/game/boatRoute.js';
import { routeProgress } from '../src/game/navigation.js';
import { HX, HZ, NZ, SeoulMap, T, WK } from '../src/game/seoulMap.js';
import { boatWater } from '../src/game/gangwonNav.js';
import { bridgePierRows, pierColumns } from '../src/game/bridgePiers.js';
import { railSupports } from '../src/game/railPlan.js';
import { createServer } from 'vite';

const open = () => true;

test('the target looks ahead along the route and stops at its end', () => {
  const path = [{ x: 0, z: 0 }, { x: 20, z: 0 }];
  const t = boatAutoTarget(open, path, { x: 2, z: 1 });
  assert.ok(Math.abs(t.x - (2 + AUTO_LOOKAHEAD)) < 1e-6 && Math.abs(t.z) < 1e-6, 'lookahead from the closest point on the route');
  assert.deepEqual(boatAutoTarget(open, path, { x: 18, z: 0 }), { x: 20, z: 0 }, 'near the pier: the pier itself');
  assert.equal(boatAutoTarget(open, null, { x: 0, z: 0 }), null);
  assert.deepEqual(boatAutoTarget(open, [{ x: 3, z: 4 }], { x: 0, z: 0 }), { x: 3, z: 4 });
});

test('the target follows a bend and never cuts across land', () => {
  // ㄱ자 물길: x 축으로 10 간 뒤 z 로 10 · 안쪽 모서리(x<9, z>1)는 땅
  const canSail = (x, z) => !(x < 9 && z > 1);
  const path = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }];
  const t = boatAutoTarget(canSail, path, { x: 6, z: 0 });
  assert.ok(t.x <= 10 + 1e-6 && t.z <= 1e-6 + 4, 'goes round the corner only as far as open water lets it see');
  const after = boatAutoTarget(canSail, path, { x: 10, z: 2 });
  assert.ok(Math.abs(after.x - 10) < 1e-6 && after.z > 2, 'after the bend it heads up the second leg');
  // 바로 앞이 막혀 있으면 다음 꺾는 곳을 준다 (배가 물 가장자리에 걸친 경우)
  assert.deepEqual(boatAutoTarget(() => false, path, { x: 6, z: 0 }), { x: 10, z: 0 });
});

test('the pilot reports stuck only when the remaining distance stops shrinking', () => {
  const pilot = createBoatAutoPilot();
  let remaining = 100;
  for (let i = 0; i < 100; i++) { remaining -= 0.5; assert.equal(pilot.tick(remaining, 0.1).stuck, false); }
  let stuck = false;
  for (let t = 0; t < AUTO_STUCK_SECONDS + 0.5 && !stuck; t += 0.1) stuck = pilot.tick(remaining + Math.sin(t) * 0.3, 0.1).stuck;
  assert.equal(stuck, true, 'bobbing in place counts as stuck');
  pilot.reset();
  assert.equal(pilot.tick(remaining, 0.1).stuck, false, 'reset starts over');
  assert.equal(pilot.tick(Number.NaN, 10).stuck, false);
});

// 실제 지도 · 다리 교각 · 수상택시 조종으로 한강 서쪽에서 동쪽까지 자동 운항
const map = new SeoulMap();
const rows = bridgePierRows(map);
const rail = railSupports(map.transport.railSamples, rows).pillars;
const bridgePiers = [...rows.flatMap(pierColumns), ...rail.map((p) => ({ x: p.x, z: p.z, r: p.r ?? 0.3 }))];
const boatNav = (x, z) => boatWater(map, x, z);
const world = (tx, tz) => ({ x: tx + 0.5 - HX, z: tz + 0.5 - HZ });
function hanWaterAt(x) {
  const tx = Math.floor(x + HX), rows = [];
  for (let tz = 0; tz < NZ; tz++) { const k = map.i(tx, tz); if (map.tile[k] === T.WATER && map.wk[k] === WK.HAN) rows.push(tz); }
  return rows.length ? world(tx, rows[Math.floor(rows.length / 2)]) : null;
}
let WaterTaxi = null;
async function loadTaxi() {
  if (WaterTaxi) return;
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try { ({ WaterTaxi } = await vite.ssrLoadModule('/src/game/watertaxi.js')); } finally { await vite.close(); }
}
function taxiAt(p) {
  const taxi = Object.create(WaterTaxi.prototype);
  Object.assign(taxi, { world: { boatNav, bridgePiers, underLowBridge: () => false, groundY: () => 0 }, boat: new THREE.Group(), wake: Array.from({ length: 4 }, () => ({ t: 0, m: new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()) })),
    riding: true, v: 0, heading: 0, sink: 0, wakeI: 0, wakeT: 0, goal: null, pos: new THREE.Vector3(p.x, 0, p.z) });
  return taxi;
}

function autoSail(from, to) {
  const path = roomyBoatRoute(buildBoatRoute, boatNav, from, to);
  assert.ok(path, 'there is a water route');
  const roomy = roomyWater(boatNav);
  const taxi = taxiAt(from), pilot = createBoatAutoPilot(), dt = 1 / 30;
  for (let t = 0; t < 300; t += dt) {
    const remaining = routeProgress(path, taxi.pos).remaining;
    assert.equal(pilot.tick(remaining, dt).stuck, false, `stuck at ${taxi.pos.x.toFixed(1)},${taxi.pos.z.toFixed(1)}`);
    taxi.goal = boatAutoTarget(roomy, path, taxi.pos);
    taxi.update(dt, t, new Set(), 0);
    if (Math.hypot(taxi.pos.x - to.x, taxi.pos.z - to.z) < 4) return true;
  }
  assert.fail(`did not reach the pier (left at ${taxi.pos.x.toFixed(1)},${taxi.pos.z.toFixed(1)})`);
}

test('a water taxi sails itself along the Han under the bridges, both ways', async () => {
  await loadTaxi();
  const west = hanWaterAt(-60), east = hanWaterAt(60);
  assert.ok(autoSail(west, east));
  assert.ok(autoSail(east, west));
});

test('a water taxi sails itself from the Han out to the eastern sea', async () => {
  await loadTaxi();
  const roomy = roomyWater(boatNav);
  let sea = null;
  for (let tx = Math.floor(HX + 120); tx < Math.floor(HX + 200) && !sea; tx += 4) for (let tz = 0; tz < NZ && !sea; tz += 4) {
    const p = world(tx, tz);
    if (map.wk[map.i(tx, tz)] === WK.OUT && roomy(p.x, p.z) && buildBoatRoute(boatNav, hanWaterAt(60), p)) sea = p;
  }
  assert.ok(sea, 'there is open sea east of the Han');
  assert.ok(autoSail(hanWaterAt(60), sea));
});

test('a pressed movement key wins over the automatic goal', async () => {
  await loadTaxi();
  const p = hanWaterAt(0);
  const taxi = taxiAt(p);
  taxi.goal = { x: p.x + 20, z: p.z };
  taxi.update(1 / 30, 0, new Set(['KeyW']), 0);
  assert.equal(taxi.goal, null, 'manual input drops the goal (engine then turns automatic off)');
});
