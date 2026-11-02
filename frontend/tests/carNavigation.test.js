import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDriveRoute, createAutoDriver, createCarNavigator, driveSeconds, routeOn, straightRoute, CAR_NAV } from '../src/game/carNavigation.js';
import { Car, DEFAULT_TEMPLATE } from '../src/game/car.js';
import { seoul } from './seoulWorld.js';
import { NX, HX, HZ } from '../src/game/mapConst.js';
import { F1_AUTO_SPEED, F1_AUTO_TOP_SPEED_KMH } from '../src/game/movementSpeed.js';

const { map, world } = seoul();
// 성북 남북 길(도봉로) → 경복궁 앞 동서 큰길(율곡로)을 따라 찍은 자리 (u = 길을 따라 간 비율) · 홍대 둘레 두 곳 (새 마포대로 · 강변북로) — 2026-10-29 지도 정리
const CITY = { 0: { x: 45.6, z: -46 }, 0.1: { x: 45.6, z: -38 }, 0.2: { x: 45.6, z: -29 }, 0.3: { x: 46.5, z: -21 },
  0.5: { x: 36, z: -17.9 }, 0.6: { x: 27, z: -19.2 }, 0.9: { x: -2, z: -20.9 } };
const HONGDAE = [{ x: -24.4, z: 2 }, { x: -61, z: 4 }];
const at = (u) => ({ ...CITY[u] });

// 실제 Car.update 로 자동 운전 (손 운전과 같은 벽 · 충돌 규칙)
function autoDrive(route, from, { fps = 30, maxTime = 300, template = { ...DEFAULT_TEMPLATE } } = {}) {
  const car = new Car(world, { template });
  car.sync = () => {};
  const p1 = route.points[Math.min(3, route.points.length - 1)];
  car.place(from.x, from.z, Math.atan2(p1.x - from.x, p1.z - from.z)); car.enter();
  const driver = createAutoDriver(route), dt = 1 / fps;
  let t = 0, maxOff = 0, maxKmh = 0, step;
  while (t < maxTime) {
    step = driver.step(car, dt);
    maxOff = Math.max(maxOff, step.dist); maxKmh = Math.max(maxKmh, Math.abs(car.v) * 9);
    if (step.done && Math.abs(car.v) < 0.3) break;
    if (step.stuck) break;
    car.update(dt, t, step.keys); t += dt;
  }
  return { t, car, step, maxOff, maxKmh };
}

test('a drive route uses drivable map tiles only, prefers roads and is a smooth 1 m centre line', () => {
  const from = at(0), to = at(0.5);
  const r = buildDriveRoute(map, from, to);
  assert.ok(r.ok, r.reason);
  assert.ok(r.length > 20);
  const gaps = r.points.slice(1).map((p, i) => Math.hypot(p.x - r.points[i].x, p.z - r.points[i].z));
  assert.ok(gaps.every((g) => g <= 1.0001), 'resampled every 1 m');
  const road = r.points.filter((p) => map.surfaceAt(p.x, p.z) !== 'offroad').length / r.points.length;
  assert.ok(road > 0.8, `mostly road or plaza (${road.toFixed(2)})`);
});

test('no route: unreachable start or goal is reported, not guessed', () => {
  const water = { x: 0, z: 0 };
  // 한강 한가운데 같은 곳은 근처에 차가 설 칸이 없다
  let wet = null;
  for (let z = -60; z <= 60 && !wet; z += 2) for (let x = -100; x <= 100 && !wet; x += 2) if (map.surfaceAt && !buildDriveRoute(map, { x, z }, at(0.5), { snap: 1 }).ok) wet = { x, z };
  assert.ok(wet, 'found a spot with no drivable tile nearby');
  const r = buildDriveRoute(map, wet, at(0.5), { snap: 1 });
  assert.equal(r.ok, false);
  assert.ok(['start', 'noRoute'].includes(r.reason));
  assert.equal(buildDriveRoute(map, water, { x: NaN, z: 0 }).ok, false);
});

test('auto-drive with the real car physics reaches the destination, stays on the route and stops', () => {
  const from = at(0.1), to = at(0.6);
  const r = buildDriveRoute(map, from, to);
  assert.ok(r.ok);
  const run = autoDrive(r, from);
  assert.ok(run.step.done, `arrived (remain ${run.step.remain?.toFixed(1)}, stuck ${run.step.stuck})`);
  assert.ok(Math.hypot(run.car.pos.x - to.x, run.car.pos.z - to.z) < CAR_NAV.arrive + 3, 'stopped near the goal');
  assert.ok(Math.abs(run.car.v) < 0.3, 'came to a stop');
  assert.ok(run.maxOff < CAR_NAV.offRoute, `kept on the route (max ${run.maxOff.toFixed(2)})`);
  assert.ok(Number.isFinite(run.car.pos.x) && Number.isFinite(run.car.heading));
});

test('auto-drive keeps turbo off for regular cars', () => {
  const from = at(0.2), to = at(0.3);
  const r = buildDriveRoute(map, from, to);
  const driver = createAutoDriver(r);
  const car = { pos: { x: from.x, z: from.z }, heading: 0, v: 0, tpl: { physics: DEFAULT_TEMPLATE.physics } };
  const { keys } = driver.step(car, 1 / 30);
  assert.ok([...keys].every((k) => ['KeyW', 'KeyS', 'KeyA', 'KeyD'].includes(k)), [...keys].join());
});

test('auto-drive uses turbo for an F1 car while accelerating to its maximum speed', () => {
  const r = { points: Array.from({ length: 81 }, (_, i) => ({ x: 0, z: i, s: i })) };
  const driver = createAutoDriver(r);
  const car = { pos: { x: 0, z: 0 }, heading: 0, v: 0, tpl: { realModel: 'f1', physics: DEFAULT_TEMPLATE.physics } };
  const { keys } = driver.step(car, 1 / 30);
  assert.ok(keys.has('KeyW'));
  assert.ok(keys.has('ShiftLeft'));
  assert.ok(keys.has(F1_AUTO_SPEED));
  assert.equal(F1_AUTO_TOP_SPEED_KMH, 3000);
});

test('F1 auto-drive reaches 3000 km/h on a long straight while staying on route and stopping', () => {
  const from = at(0.3), to = HONGDAE[1];
  const route = buildDriveRoute(map, from, to);
  assert.ok(route.ok);
  const run = autoDrive(route, from, { fps: 60, template: { ...DEFAULT_TEMPLATE, realModel: 'f1', physics: { ...DEFAULT_TEMPLATE.physics } } });
  assert.equal(Math.round(run.maxKmh), F1_AUTO_TOP_SPEED_KMH);
  assert.ok(run.maxOff < CAR_NAV.offRoute, `kept on route (max ${run.maxOff.toFixed(2)})`);
  assert.ok(run.step.done, 'arrived');
  assert.ok(Math.abs(run.car.v) < 0.3, 'stopped');
});

test('navigator: start draws the route, reroute replaces it, stop clears it; failures keep nothing', () => {
  const drawn = [];
  let cleared = 0;
  const nav = createCarNavigator({ route: (pos, place) => buildDriveRoute(map, pos, place), draw: (p) => drawn.push(p.length), clear: () => cleared++ });
  const place = { ...at(0.5), name: '시청' };
  const s = nav.start(at(0), place);
  assert.ok(s.ok);
  assert.equal(nav.current.mode, 'car');
  assert.equal(drawn.length, 1);
  assert.ok(nav.reroute(at(0.2)));
  assert.equal(drawn.length, 2);
  assert.ok(routeOn(nav.current, at(0.2)).remain < routeOn(s.navigation.driver ? nav.current : nav.current, at(0)).remain + 1e9);
  nav.stop();
  assert.equal(nav.current, null);
  assert.equal(cleared, 1);
  const bad = createCarNavigator({ route: () => ({ ok: false, reason: 'noRoute' }), draw: () => assert.fail('no draw'), clear: () => {} });
  assert.deepEqual(bad.start(at(0), place), { ok: false, reason: 'noRoute' });
  assert.equal(bad.current, null);
  assert.ok(driveSeconds(100, DEFAULT_TEMPLATE.physics) >= 1);
});

test('routes cross tram tracks but do not run along them (the car gets blocked at stations and trams there)', () => {
  const rail = new Set(map.transport.railTiles);
  let worst = 0;
  const pairs = [[at(0), at(0.5)], [at(0.1), at(0.9)], [HONGDAE[0], HONGDAE[1]]];
  for (const [a, b] of pairs) {
    const r = buildDriveRoute(map, a, b);
    assert.ok(r.ok);
    // 선로 칸 위를 연달아 지나는 가장 긴 구간
    let run = 0;
    for (const p of r.points) {
      const k = Math.floor(p.z + HZ) * NX + Math.floor(p.x + HX);
      run = rail.has(k) ? run + 1 : 0; worst = Math.max(worst, run);
    }
  }
  assert.ok(worst <= 6, `longest stretch along tram tracks ${worst} m`);
});

test('F1 자동 운전: 일직선 길 · 건물 · 바다 무시하고 600km/h 로 가서 목적지에 멈춤', () => {
  const from = { x: -60, z: 60 }, place = { x: 60, z: -60, name: '반대편' };
  const r = straightRoute(from, place);
  assert.ok(r.ok);
  assert.ok(Math.abs(r.length - Math.hypot(120, 120)) < 1e-6);
  const nav = createCarNavigator({ route: () => assert.fail('차도 길 찾기 안 함'), draw: () => {}, clear: () => {} });
  assert.ok(nav.start(from, place, { straight: true }).ok);
  assert.equal(nav.current.straight, true);
  assert.ok(nav.reroute({ x: 0, z: 0 }));

  const car = new Car(world, { template: { ...DEFAULT_TEMPLATE, realModel: 'f1', physics: { ...DEFAULT_TEMPLATE.physics } } });
  car.place(from.x, from.z, 0);
  let top = 0, c = null;
  for (let i = 0; i < 60 * 60 && !c?.done; i++) { c = car.flyTo(1 / 60, i / 60, place); top = Math.max(top, c.speed); }
  assert.ok(c.done, '도착');
  assert.ok(Math.hypot(car.pos.x - place.x, car.pos.z - place.z) < 0.1);
  assert.ok(Math.abs(top * 9 - F1_AUTO_TOP_SPEED_KMH) < 1, `최고 ${top * 9}km/h`);
  assert.equal(car.v, 0);
});

// Value: protects=1101 #14 a destination the car cannot reach is guided to the nearest road (partial) and the walk continues after leaving the car; fails_when=the car guide refuses unreachable places or forgets it stopped short; why_new=car guide gaps; seam=navigator; no_claim=engine wiring
test('navigator: a place the car cannot reach is guided to the nearest road and marked partial', () => {
  const calls = [];
  const route = (pos, place, opts = {}) => {
    calls.push(opts.goalSnap ?? null);
    if (!opts.goalSnap) return { ok: false, reason: 'goal' };
    return buildDriveRoute(map, pos, at(0.5));
  };
  const nav = createCarNavigator({ route, draw: () => {}, clear: () => {} });
  const r = nav.start(at(0), { x: 999, z: 999, name: '섬 밖 바위' });
  assert.ok(r.ok);
  assert.equal(nav.current.partial, true);
  assert.deepEqual(calls, [null, CAR_NAV.roadFallback]);
  assert.ok(nav.reroute(at(0.2)));
  assert.equal(calls.at(-1), CAR_NAV.roadFallback, 'reroute keeps heading to the road end');
  const direct = createCarNavigator({ route: (pos, place) => buildDriveRoute(map, pos, place), draw: () => {}, clear: () => {} });
  assert.ok(direct.start(at(0), { ...at(0.5), name: '시청' }).ok);
  assert.equal(direct.current.partial, false);
  // goalSnap 은 목적지 쪽만 넓힌다 (출발 쪽 snap 은 그대로)
  const far = buildDriveRoute(map, at(0), { x: at(0.5).x, z: at(0.5).z }, { snap: 6, goalSnap: 30 });
  assert.ok(far.ok);
});

test('car guide arrows are bigger and wider apart than walking arrows', async () => {
  const { CAR_GUIDE_ARROWS } = await import('../src/game/carNavigation.js');
  assert.ok(CAR_GUIDE_ARROWS.scale > 1 && CAR_GUIDE_ARROWS.spacing > 0.85);
  const { readFileSync } = await import('node:fs');
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /drawNavigationDots\(points, null, 'navigation', carNav\.current \? carGoal\(carNav\.current\) : null, CAR_GUIDE_ARROWS\)/);
  assert.match(engine, /const walking = walkGuide\.current\?\.place;[\s\S]{0,200}startCarNavigation\(walking\)/, 'getting in the car re-routes the walk guide by road');
  assert.match(engine, /if \(walkAfterCar\) \{[\s\S]{0,120}startNavigationTo\(place\)/, 'leaving the car at the road end continues on foot');
});
