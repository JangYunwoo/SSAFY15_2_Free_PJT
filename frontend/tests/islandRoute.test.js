// @covers frontend/src/game/engine.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { islandAt, gatewayPier, arrivalPier, planIslandRoute, islandRouteNote, shouldPlanIslandRoute, seaDeparturePier } from '../src/game/islandRoute.js';
import { boatLegFor, seaSpotPier, boatGoalName, boatGuideHud, boardMessage, SEA_SPOT_NAME } from '../src/game/boatGuide.js';

// 본토는 x < 100 · 농장섬은 (200, 0) 반경 10 · 강원 아일랜드는 (200, -100) 반경 10 · 노들섬은 (20, 50) 반경 3
const circle = (cx, cz, r) => (x, z) => Math.hypot(x - cx, z - cz) <= r;
const islands = [
  { id: 'farm', contains: circle(200, 0, 10) },
  { id: 'gangwon', contains: circle(200, -100, 10) },
  { id: 'nodeul', contains: circle(20, 50, 3) },
];
const piers = [
  { id: 'gangseo', name: '강서', x: -50, z: 40 },
  { id: 'ichon', name: '이촌', x: 20, z: 40 },
  { id: 'ttukseom', name: '뚝섬', x: 60, z: 40 },
  { id: 'gangdong', name: '강동', x: 95, z: 10 },
  { id: 'gangwon', name: '강원 아일랜드', x: 200, z: -88 },
  { id: 'farm', name: '농장섬', x: 200, z: -11.5 }, // 데크 끝: 섬 타원 살짝 바깥
  { id: 'nodeul', name: '노들섬', x: 20, z: 46 },
];
const P = (id) => piers.find((p) => p.id === id);

test('islandAt: 섬 타원 안 · 섬 선착장 데크 위는 그 섬, 나머지는 본토', () => {
  assert.equal(islandAt({ x: 200, z: 3 }, islands, piers), 'farm');
  assert.equal(islandAt({ x: 200, z: -11.5 }, islands, piers), 'farm', '농장섬 선착장 데크');
  assert.equal(islandAt({ x: 201, z: -95 }, islands, piers), 'gangwon');
  assert.equal(islandAt({ x: 20, z: 50 }, islands, piers), 'nodeul');
  assert.equal(islandAt({ x: 0, z: 0 }, islands, piers), null);
  assert.equal(islandAt({ x: 95, z: 10 }, islands, piers), null, '강동 선착장은 본토');
  assert.equal(islandAt(null, islands, piers), null);
  assert.equal(islandAt({ x: NaN, z: 0 }, islands, piers), null);
});

test('gatewayPier: 농장섬 · 강원 아일랜드는 강동 선착장, 노들섬은 가장 가까운 본토 선착장', () => {
  assert.equal(gatewayPier(piers, islands, 'farm').id, 'gangdong');
  assert.equal(gatewayPier(piers, islands, 'gangwon').id, 'gangdong');
  assert.equal(gatewayPier(piers, islands, 'nodeul').id, 'ichon');
  // 강동 선착장이 없으면 섬 선착장에서 가장 가까운 본토 선착장
  assert.equal(gatewayPier(piers.filter((p) => p.id !== 'gangdong'), islands, 'farm').id, 'ttukseom');
});

test('arrivalPier: 본토 목적지는 섬 선착장이 아닌 가장 가까운 본토 선착장', () => {
  assert.equal(arrivalPier(piers, islands, { x: 22, z: 52 }).id, 'nodeul');
  assert.equal(arrivalPier(piers, islands, { x: 19, z: 60 }).id, 'ichon', '노들섬 바로 옆 본토 목적지도 본토 선착장');
  assert.equal(arrivalPier(piers, islands, { x: 205, z: 4 }).id, 'farm');
});

test('본토에서 농장섬 목적지: 강동 선착장 → 농장섬 선착장 (가장 가까운 선착장 · 지도 열기 아님)', () => {
  const door = { x: 200, z: 2 };
  for (const from of [{ x: -40, z: 30 }, { x: 15, z: 35 }, { x: 90, z: 0 }]) {
    const plan = planIslandRoute({ from, to: door, piers, islands });
    assert.equal(plan.depart.id, 'gangdong', `출발 ${from.x},${from.z}`);
    assert.equal(plan.arrive.id, 'farm');
    assert.equal(plan.from, null); assert.equal(plan.to, 'farm');
  }
  assert.equal(islandRouteNote(planIslandRoute({ from: { x: 0, z: 0 }, to: door, piers, islands })),
    '먼저 강동 선착장까지 안내해요 · 수상택시를 타면 농장섬 선착장까지 이어서 안내해요');
});

test('섬에서 본토 목적지: 그 섬 선착장 → 목적지에 가까운 본토 선착장', () => {
  const rose = { x: 70, z: 20 }; // 본토 (뚝섬 · 강동 사이)
  const fromFarm = planIslandRoute({ from: { x: 203, z: 5 }, to: rose, piers, islands });
  assert.equal(fromFarm.depart.id, 'farm'); assert.equal(fromFarm.arrive.id, 'ttukseom');
  const fromGangwon = planIslandRoute({ from: { x: 200, z: -100 }, to: { x: -45, z: 35 }, piers, islands });
  assert.equal(fromGangwon.depart.id, 'gangwon'); assert.equal(fromGangwon.arrive.id, 'gangseo');
  const fromNodeul = planIslandRoute({ from: { x: 20, z: 51 }, to: { x: 94, z: 12 }, piers, islands });
  assert.equal(fromNodeul.depart.id, 'nodeul'); assert.equal(fromNodeul.arrive.id, 'gangdong');
});

test('섬에서 다른 섬: 지금 섬 선착장 → 목적지 섬 선착장', () => {
  const plan = planIslandRoute({ from: { x: 200, z: -100 }, to: { x: 200, z: 0 }, piers, islands });
  assert.equal(plan.depart.id, 'gangwon'); assert.equal(plan.arrive.id, 'farm');
});

test('같은 땅이면 계획 없음 (그냥 걷기 · 차 안내)', () => {
  assert.equal(planIslandRoute({ from: { x: 0, z: 0 }, to: { x: 50, z: 30 }, piers, islands }), null);
  assert.equal(planIslandRoute({ from: { x: 198, z: 5 }, to: { x: 200, z: -11.5 }, piers, islands }), null, '농장섬 안 → 농장섬 선착장');
  assert.equal(planIslandRoute({ from: { x: 0, z: 0 }, to: { x: 95, z: 10 }, piers, islands }), null, '본토 → 강동 선착장');
  // 선착장이 없으면 (아직 안 지어짐) 계획 없음
  assert.equal(planIslandRoute({ from: { x: 0, z: 0 }, to: { x: 200, z: 0 }, piers: [], islands }), null);
});

test('계획의 도착 선착장을 배 안내 hint 로 넘기면 배 위 → 섬 목적지로 이어진다', () => {
  const door = { x: 200, z: 2, name: '🌱 농장 빌딩' };
  const plan = planIslandRoute({ from: { x: 0, z: 0 }, to: door, piers, islands });
  const leg = boatLegFor({ piers, from: plan.depart, hint: plan.arrive.id, final: door });
  assert.equal(leg.pier.id, 'farm'); assert.deepEqual(leg.final, door);
});

// engine.js: 농사 길 안내가 지도를 여는 대신 섬 경유 안내(startNavigationTo)를 쓰는지
test('농사 길 안내는 지도를 열거나 가장 가까운 선착장으로 돌리지 않는다', () => {
  const src = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('function guideFarmStep('), src.indexOf('const farmStepTarget'));
  assert.ok(body.includes('startNavigationTo('), '농장섬 목적지로 바로 안내');
  assert.ok(!body.includes('toggleMap') && !body.includes("guideMainStoryJob('farming')"), '지도 열기 · 가장 가까운 선착장 안내 없음');
  assert.ok(!/it\.pier !== 'farm'/.test(src), "'farming' 목적지가 '농장섬이 아닌 가장 가까운 선착장' 이 아님");
  const nav = src.slice(src.indexOf('function startNavigationTo('), src.indexOf('function startDirectNavigation('));
  assert.ok(nav.includes('planIslandRoute('), '모든 길 안내가 섬 ↔ 본토 경유 계획을 거침');
});

test('F1 자동 운전만 선착장 안내를 건너뛰고 바다 위로 일직선', () => {
  assert.equal(shouldPlanIslandRoute({ driving: true, f1: true, automatic: true }), false);
  assert.equal(shouldPlanIslandRoute({ driving: true, f1: true, automatic: false }), true); // 길 안내만이면 선착장
  assert.equal(shouldPlanIslandRoute({ driving: true, f1: false, automatic: true }), true); // 다른 차
  assert.equal(shouldPlanIslandRoute({ driving: false, f1: false, automatic: true }), true); // 걷기
  assert.equal(shouldPlanIslandRoute(), true);
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /f1Straight \? null : planIslandRoute\(/);
});

test('islandRouteNote: 자동 이동이면 선착장에서 수상택시를 타고 자동으로 간다고 알린다', () => {
  const plan = planIslandRoute({ from: { x: 200, z: 0 }, to: { x: 200, z: -95 }, piers, islands });
  assert.equal(plan.depart.id, 'farm'); assert.equal(plan.arrive.id, 'gangwon');
  assert.match(islandRouteNote(plan, true), /농장섬 선착장까지 가서 수상택시를 타고 강원 아일랜드 선착장까지 자동으로/);
  assert.match(islandRouteNote(plan), /수상택시를 타면/, '길 안내만이면 예전 문구');
});

test('seaDeparturePier: 섬에서는 그 섬 선착장, 본토에서는 바다 목적지에서 가장 가까운 본토 선착장', () => {
  const sea = { x: 150, z: -50 };
  assert.equal(seaDeparturePier({ from: { x: 200, z: 2 }, to: sea, piers, islands }).id, 'farm');
  assert.equal(seaDeparturePier({ from: { x: 201, z: -95 }, to: sea, piers, islands }).id, 'gangwon');
  assert.equal(seaDeparturePier({ from: { x: -40, z: 30 }, to: sea, piers, islands }).id, 'gangdong', '본토는 섬 선착장을 고르지 않음');
  assert.equal(seaDeparturePier({ from: { x: 0, z: 0 }, to: { x: 20, z: 47 }, piers, islands }).id, 'ichon', '노들섬 선착장이 더 가까워도 본토 선착장');
  assert.equal(seaDeparturePier({ from: { x: 0, z: 0 }, to: sea, piers: [], islands }), null);
});

test('seaSpotPier: 바다 한가운데 도착점은 그 자리에 배를 대고 선착장 이름을 붙이지 않는다', () => {
  const spot = seaSpotPier({ x: 150, z: -50 });
  assert.deepEqual(spot.boatAt, [150, -50]);
  assert.equal(spot.sea, true); assert.equal(spot.name, SEA_SPOT_NAME);
  assert.equal(boatGoalName(spot), SEA_SPOT_NAME);
  assert.equal(boatGoalName(P('farm')), '농장섬 선착장');
  const hud = boatGuideHud({ x: 150, z: -48 }, spot, 0, 6);
  assert.equal(hud.name, SEA_SPOT_NAME); assert.equal(hud.arrived, true);
  assert.equal(boatGuideHud({ x: 150, z: -30 }, spot, 0, 6).arrived, false);
  assert.doesNotMatch(boardMessage({ x: 150, z: 0 }, spot), /선착장|E로/);
});

// engine.js: 자동 이동 사슬 — 선착장에 걸어 도착 → 저절로 타기 → 자동 운항 → 배 대고 내리기 → 목적지까지 자동 걷기
test('자동 이동은 섬 사이 · 바다 한가운데까지 수상택시를 저절로 타고 내리며 이어 간다', () => {
  const src = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const nav = src.slice(src.indexOf('function updateNavigation('), src.indexOf('const walkGoal ='));
  assert.match(nav, /boatNext && automatic && mainStory\.autoMoveUnlocked\(\)/, '자동 이동으로 온 길일 때만');
  assert.ok(nav.includes('boardTaxi(departPier, true)'), '출발 선착장에서 저절로 탐');
  const board = src.slice(src.indexOf('function boardTaxi('), src.indexOf('function updateNavigation('));
  assert.ok(board.includes('seaSpotPier(pending.sea)'), '바다 목적지면 그 자리까지 배 안내');
  assert.match(board, /leg\.automatic = true/, '배도 자동 운항');
  const docked = src.slice(src.indexOf('function boatAutoDocked('), src.indexOf('function leaveTaxiAt('));
  assert.ok(docked.includes('leaveTaxiAt(pier)'), '도착 선착장에서 저절로 내림');
  assert.ok(docked.includes('startNavigationTo(leg.final, true)'), '내린 뒤 목적지까지 자동 걷기');
  assert.match(docked, /leg\.pier\.sea\) \{ stopNavigation\(\)/, '바다 한가운데는 그 자리에 멈춤');
  const nav2 = src.slice(src.indexOf('function startNavigationTo('), src.indexOf('function startDirectNavigation('));
  assert.ok(nav2.includes('seaDeparturePier('), '바다 목적지는 지금 땅의 선착장부터');
  const pick = src.slice(src.indexOf('function pickMapPoint('), src.indexOf('function confirmMapPick('));
  assert.ok(pick.includes('isSeaPick(world.boatNav'), '지도에서 바다 한가운데를 고를 수 있음');
});
