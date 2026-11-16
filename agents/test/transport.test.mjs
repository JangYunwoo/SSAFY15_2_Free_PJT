// node --test agents/test/transport.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCards } from '../card.mjs';
import { CAR_SPEED, PLAYER_RUN_SPEED, PLAYER_WALK_SPEED, PARK_BEFORE_M, WalkGrid, Wanderer } from '../walk.mjs';
import { planTrip, nearestStation, CAR_MIN, SUBWAY_MIN } from '../transport.mjs';
import { sameMove, snapshot } from '../core/move-pose.mjs';
import { readFileSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const cards = loadCards(join(ROOT, 'cards'));
const stations = [
  { id: 'a', name: 'A', x: 0, z: 0, exit: { x: 0, z: 1 } },
  { id: 'b', name: 'B', x: 200, z: 0, exit: { x: 200, z: 1 } },
];

test('tram carrier publishes train presence only while actually aboard and restores the outdoor place on exit',()=>{
  const w=new Wanderer(grid,cards[0],{rng:()=>.5});
  w.place='world';
  let seat={x:50,z:-30,h:4,yaw:.7};
  w.carrier=()=>seat;
  const boarded=w.step(.1);
  assert.equal(boarded.pl,'train');
  assert.equal(boarded.y,4.3);
  assert.equal(boarded.a,'idle');
  assert.equal(w.place,'world','underlying walking destination is preserved');
  seat={...seat,x:55};
  assert.equal(w.step(.1).x,55,'position follows the moving train');
  seat=null;
  assert.equal(w.step(.1).pl??w.place,'world','alighting restores outdoor presence');
});

test('역 자리를 읽고, 모든 역 출구에서 걷기 칸을 찾는다', () => {
  assert.ok(grid.stations.length >= 4, `쓸 수 있는 역 ${grid.stations.map((s) => s.id).join(',')}`);
  for (const s of grid.stations) {
    assert.ok(Number.isFinite(s.exit.x) && Number.isFinite(s.exit.z), s.id);
    const c = grid.nearest(s.exit.x, s.exit.z);
    assert.ok(Math.hypot(c.x - s.exit.x, c.z - s.exit.z) < 1, `${s.id} 출구는 걷기 칸`);
  }
});

test('train presence is used consistently by move comparison, sending and snapshots', () => {
  const pose = { x: 50, y: 4.3, z: -30, yaw: .7, a: 'idle', pl: 'train' };
  const walkingPlace = 'world', place = pose.pl ?? walkingPlace;
  const sent = JSON.parse(JSON.stringify({ t: 'move', ...pose, pl: place }));
  const last = snapshot(pose, place);
  assert.equal(sent.pl, 'train');
  assert.equal(sameMove(last, pose, place), true, 'identical riding poses keep deduplication');
  const alighted = { ...pose }; delete alighted.pl;
  assert.equal(sameMove(last, alighted, alighted.pl ?? walkingPlace), false, 'alighting must send even with unchanged coordinates');
  const runner = readFileSync(new URL('../runner.mjs', import.meta.url), 'utf8');
  assert.match(runner, /const place = pose\.pl \?\? w\.place;/);
  assert.match(runner, /sameMove\(last, pose, place\)/);
  assert.match(runner, /snapshot\(pose, place\)/);
  assert.match(runner, /t: 'move', \.\.\.pose, pl: place/);
});

test('가까우면 걷고, 멀면 차, 아주 멀고 역이 양쪽에 가까우면 지하철', () => {
  const always = () => 0, never = () => 0.99;
  assert.equal(planTrip(stations, { x: 0, z: 0 }, { x: 10, z: 0 }, { rng: always }).mode, 'walk');
  assert.equal(planTrip(stations, { x: 0, z: 0 }, { x: CAR_MIN + 5, z: 0 }, { rng: always }).mode, 'car');
  assert.equal(planTrip(stations, { x: 0, z: 0 }, { x: CAR_MIN + 5, z: 0 }, { rng: never }).mode, 'walk', '버릇상 안 탈 수도');
  assert.equal(planTrip(stations, { x: 5, z: 5 }, { x: 195, z: 5 }, { rng: always, ownCar: true }).mode, 'car', '내 차가 있으면 지하철보다 내 차');
  const sub = planTrip(stations, { x: 5, z: 5 }, { x: 195, z: 5 }, { rng: always });
  assert.equal(sub.mode, 'subway');
  assert.equal(sub.from.id, 'a'); assert.equal(sub.to.id, 'b');
  assert.equal(planTrip(stations, { x: 5, z: 5 }, { x: 5, z: SUBWAY_MIN + 10 }, { rng: always }).mode, 'car', '도착 쪽에 역이 없으면 차');
  assert.equal(planTrip([], { x: 0, z: 0 }, { x: 300, z: 0 }, { rng: always }).mode, 'car', '역 정보가 없으면 지하철 없음');
  assert.equal(nearestStation(stations, { x: 150, z: 0 }).station.id, 'b');
});

test('연습차: 차 속도로 가고 move 에 car 가 붙으며, 도착하면 내린다', () => {
  const w = new Wanderer(grid, cards[0], { rng: () => 0.5 });
  const far = grid.spots.map((s) => ({ s, d: Math.hypot(s.x - w.x, s.z - w.z) })).sort((a, b) => b.d - a.d)[0].s;
  assert.ok(w.walkTo(far, { why: far.id, drive: true }));
  assert.equal(w.driving, true);
  assert.equal(w.speed, CAR_SPEED);
  const pose = w.step(0.1);
  assert.equal(pose.a, 'sit');
  assert.deepEqual(pose.car, { x: pose.x, z: pose.z, h: pose.yaw, d: true });
  let carNulls = 0, lastCarPose = null, walkedLast = false;
  for (let i = 0; i < 100_000 && w.path; i++) {
    const p = w.step(0.1);
    if (p.car === null) carNulls++;
    if (p.car) lastCarPose = { x: p.x, z: p.z };
    if (!w.driving && p.a === 'walk') walkedLast = true;
  }
  assert.equal(w.arrived, far.id);
  assert.equal(w.driving, false, '도착하면 내린다');
  assert.ok(carNulls > 1, '내릴 때 car:null 을 한 번 보내 차를 치운다');
  assert.ok(Math.hypot(lastCarPose.x - far.x, lastCarPose.z - far.z) >= PARK_BEFORE_M - 1.5, '목적지 좀 전에 세운다');
  assert.ok(walkedLast, '코앞에서는 걷는다');
  assert.equal(w.step(0.1).car, null);
  const walk = new Wanderer(grid, cards[0], { rng: () => 0.5 });
  assert.ok(walk.walkTo(far, { why: far.id, drive: false }));
  assert.equal(walk.driving, false);
  assert.equal(walk.speed, PLAYER_RUN_SPEED, '유저처럼 늘 달린다');
});

test('지하철: 내릴 역 출구로 옮겨 가고 순간이동 알림을 한 번 남긴다', () => {
  const w = new Wanderer(grid, cards[0], { rng: () => 0.5 });
  const st = grid.stations[0];
  w.teleport(st.exit, 'subway');
  assert.ok(Math.hypot(w.x - st.exit.x, w.z - st.exit.z) < 6);
  assert.equal(w.pendingWarp, 'subway');
  assert.equal(w.path, null);
  assert.ok(grid.canWalk(w.x, w.z));
});

// ---------- 2026-11-12: 산 차가 있을 때만 차 · 연습차를 택시처럼 타지 않음 ----------

test('산 차가 없으면(canDrive false) 먼 길도 차를 고르지 않는다 — 걷기나 지하철', () => {
  for (let i = 0; i < 50; i++) {
    const plan = planTrip(stations, { x: 0, z: 0 }, { x: CAR_MIN + 5, z: 0 }, { rng: () => 0, habits: { carChance: 1, subwayChance: 0 }, canDrive: false });
    assert.notEqual(plan.mode, 'car');
  }
  assert.equal(planTrip(stations, { x: 0, z: 0 }, { x: CAR_MIN + 5, z: 0 }, { rng: () => 0, habits: { carChance: 1, subwayChance: 0 }, canDrive: true }).mode, 'car', '산 차가 있으면 예전처럼');
});

test('Wanderer: 산 차가 없으면 버릇으로 차를 타지 않는다 · drive:true (운전면허처럼 꼭 필요한 일)는 그대로', () => {
  const w = new Wanderer(grid, cards[0], { rng: () => 0 });
  w.habits = { ...w.habits, carChance: 1 };
  w.canDrive = () => false;
  w.length = 999;
  w.chooseVehicle(null);
  assert.equal(w.driving, false);
  w.chooseVehicle(true);
  assert.equal(w.driving, true, '운전면허 시험은 연습차');
  w.canDrive = () => true;
  w.chooseVehicle(null);
  assert.equal(w.driving, true, '산 차가 있으면 예전처럼 버릇대로');
});

test('지하철 열차가 안 오면 역 사이 순간이동 대신 걸어간다 (2026-11-12)', async () => {
  const { Life } = await import('../life.mjs');
  const [a, b] = grid.stations;
  const w = new Wanderer(grid, cards[0], { rng: () => 0 });
  w.x = a.exit.x; w.z = a.exit.z;
  w.habits = { ...w.habits, subwayChance: 1, carChance: 0 };
  const teleports = [];
  w.teleport = (t, why) => teleports.push(why);
  const life = new Life({ wander: w, card: cards[0], api: async () => ({ ok: true, json: {} }), sleep: async () => {}, now: () => 0 });
  life.rng = () => 0;
  life.grid = grid;
  life.tram = { track: true, go: async () => ({ ok: false, reason: 'no_track' }) };
  const walked = [];
  life.walkAndWait = async (target, why) => { walked.push(why); return true; };
  const events = [];
  life.onEvent = (type, data) => events.push({ type, ...data });
  const target = { x: b.exit.x + 1, z: b.exit.z + 1 };
  const ok = await life.travelAndWait(target, 'far-goal');
  assert.equal(ok, true);
  assert.deepEqual(teleports, [], '순간이동 없음');
  assert.equal(walked.at(-1), 'far-goal', '목적지까지 걸어감');
  assert.equal(events.find((e) => e.type === 'subway')?.mode, 'walk');
});

// ---------- 2026-11-16: 차 있는 에이전트는 차를 많이 탄다 · 못 산 에이전트는 걷는다 ----------
test('내 차가 있으면 조금만 멀어도 거의 늘 차, 없으면 걷기', () => {
  const half = () => 0.5;
  assert.equal(planTrip(stations, { x: 0, z: 0 }, { x: 22, z: 0 }, { rng: half, habits: { carChance: 0.35 }, canDrive: true, ownCar: true }).mode, 'car');
  assert.equal(planTrip(stations, { x: 0, z: 0 }, { x: 22, z: 0 }, { rng: half, habits: { carChance: 0.35 }, canDrive: false }).mode, 'walk');
  const w = new Wanderer(grid, cards[0], { rng: () => 0.5 });
  w.habits = { ...w.habits, carChance: 0.35 };
  w.length = 22; w.canDrive = () => true; w.ownCar = () => true; w.chooseVehicle(null);
  assert.equal(w.driving, true, '내 차가 있으면 탄다');
  w.canDrive = () => false; w.ownCar = () => false; w.chooseVehicle(null);
  assert.equal(w.driving, false, '못 샀으면 걷는다');
});
