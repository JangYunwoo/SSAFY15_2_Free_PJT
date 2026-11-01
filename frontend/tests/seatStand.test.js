import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { benchSpot } from '../src/game/props.js';
import { GYEONGDONG_MARKET_PLAN as P } from '../src/game/gyeongdongMarketPlan.js';
import { PERSON_CLEAR, STAND_SLIDE, STAND_STEP, pickStandSpot, seatAway, slideStep, standCandidates } from '../src/game/seatStand.js';

const SCALE = 1.5, CENTER = [59, -30]; // 농부의마켓 부지 가운데 · 배율 (gyeongdongMarket.test.js 와 같음)
const STOOLS = [[-0.72, 0, Math.PI / 2], [0.72, 0, -Math.PI / 2], [0, -0.72, 0]]; // gyeongdongMarket.addFoodZone 의자 자리
const TABLE_R = 0.5 * SCALE; // 테이블 충돌 반지름 (colC 0.5 · 섬 좌표)
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// 농부의마켓 파라솔 테이블의 의자 아홉 개 (게임과 같은 계산)
function marketStools() {
  const out = [];
  for (const [x, z] of P.food.tables) {
    const table = [CENTER[0] + x * SCALE, CENTER[1] + z * SCALE];
    for (const [dx, dz, ry] of STOOLS) out.push({ table, spot: benchSpot(CENTER[0] + (x + dx) * SCALE, CENTER[1] + (z + dz) * SCALE, ry, 0.57, [0], { label: '의자에 앉기', table }) });
  }
  return out;
}

test('농부의마켓 테이블 의자: 테이블을 보고 앉고 · 일어서는 곳 · 부르는 곳은 테이블 반대쪽 바깥', () => {
  const stools = marketStools();
  assert.equal(stools.length, P.features.tableSeats);
  for (const { table, spot } of stools) {
    const seat = spot.seats[0];
    assert.equal(spot.label, '의자에 앉기');
    // 앉아서 보는 쪽 = 테이블 중심
    const toTable = Math.atan2(table[0] - seat[0], table[1] - seat[1]);
    assert.ok(Math.abs(Math.atan2(Math.sin(spot.ry - toTable), Math.cos(spot.ry - toTable))) < 1e-9);
    // 일어서는 곳 (저장된 자리가 없을 때) · 부르는 곳: 테이블에서 의자보다 멀고 · 테이블 충돌 밖
    const stand = pickStandSpot({ seat, away: seatAway(seat, spot.ry, spot.table), front: spot.front }, () => true);
    assert.ok(dist(stand, table) > dist(seat, table) + 0.5, '테이블 반대쪽으로');
    assert.ok(dist(stand, table) > TABLE_R + 0.3, '테이블 상판에 끼지 않음');
    assert.ok(dist([spot.x, spot.z], table) > dist(seat, table), '부르는 곳도 바깥');
  }
});

test('일어서는 자리 순서: 앉기 전 자리 → 바깥 → 왼쪽 → 오른쪽 · 처음 빈 곳', () => {
  const seat = [0, 0], away = [0, 1], saved = [0.4, 0.9];
  const [s, out, left, right] = standCandidates({ seat, away, saved });
  assert.deepEqual(s, saved);
  assert.deepEqual(out, [0, STAND_STEP]);
  assert.deepEqual(left, [STAND_STEP, 0]); // +z 를 보고 섰을 때 왼쪽 = +x (three.js · 캐릭터 앞 +z)
  assert.deepEqual(right, [-STAND_STEP, 0]);
  const blocked = (...spots) => (x, z) => !spots.some((b) => dist(b, [x, z]) < 0.01);
  assert.deepEqual(pickStandSpot({ seat, away, saved }, () => true), saved);
  assert.deepEqual(pickStandSpot({ seat, away, saved }, blocked(saved)), out);
  assert.deepEqual(pickStandSpot({ seat, away, saved }, blocked(saved, out)), left);
  assert.deepEqual(pickStandSpot({ seat, away, saved }, blocked(saved, out, left)), right);
  // 다 막혔으면 바깥 자리 (테이블 · 벽 쪽보다는 낫다)
  assert.deepEqual(pickStandSpot({ seat, away, saved }, () => false), out);
});

// 분수 가장자리: 바깥 0.75 에 화분 · 왼쪽 · 오른쪽은 분수 안 → 바깥쪽 대각선 · 더 먼 바깥에서 빈 곳을 찾음
test('넷 다 막히면 바깥쪽 대각선 → 더 먼 바깥', () => {
  const seat = [0, 0], away = [0, 1], saved = [0, 0.45];
  const pot = [0, STAND_STEP], fountain = (x, z) => z < 0.3; // 분수 안 (자리 뒤 · 옆)
  const free = (x, z) => !fountain(x, z) && dist([x, z], pot) > 0.5 && dist([x, z], saved) > 0.01;
  const stand = pickStandSpot({ seat, away, saved }, free);
  assert.ok(free(...stand));
  assert.ok(stand[1] > 0.3 && Math.abs(stand[0]) > 0.3, '바깥쪽 대각선');
  // 대각선도 막히면 더 먼 바깥
  const far = pickStandSpot({ seat, away, saved }, (x, z) => free(x, z) && Math.abs(x) < 0.1);
  assert.deepEqual(far, [0, STAND_STEP * 2]); // 1.5 배 자리도 화분에 걸림
});

test('다른 주민이 앉기 전 자리 바로 뒤에 서 있으면 빈 자리로 섬', () => {
  for (const { table, spot } of marketStools()) {
    const seat = spot.seats[0], away = seatAway(seat, spot.ry, spot.table);
    const saved = [seat[0] + away[0] * 0.9, seat[1] + away[1] * 0.9]; // 앉기 전에 의자 뒤에 서 있었음
    const person = [saved[0] + 0.1, saved[1]];                        // 그 자리에 다른 주민
    const free = (x, z) => dist([x, z], table) > TABLE_R + 0.3 && dist([x, z], person) >= PERSON_CLEAR;
    const stand = pickStandSpot({ seat, away, saved, front: spot.front }, free);
    assert.ok(free(...stand), '고른 자리는 비어 있음');
    assert.ok(dist(stand, person) >= PERSON_CLEAR);
  }
});

test('테이블 없는 벤치 · 분수 가장자리: 바깥 = 앉아서 보는 앞 (ry)', () => {
  for (const ry of [0, Math.PI / 2, Math.PI, -2.1]) {
    const spot = benchSpot(10, 20, ry);
    const [ax, az] = seatAway(spot.seats[0], spot.ry, spot.table);
    assert.ok(Math.abs(ax - Math.sin(ry)) < 1e-9 && Math.abs(az - Math.cos(ry)) < 1e-9);
    assert.equal(spot.label, '벤치에 앉기');
  }
  assert.equal(benchSpot(0, 0, 0, 0.4, [0], { label: '분수 가장자리에 앉기' }).label, '분수 가장자리에 앉기');
});

// 한강공원 물가: 강을 보고 앉지만 일어서는 곳(fronts)은 광장 쪽 → 대신 고를 자리도 광장 쪽 (강 · 계단 쪽으로 찾지 않음)
test('일어서는 곳을 따로 정한 자리는 그 방향이 바깥', () => {
  const seat = [0, 0], ry = 0, front = [0, -0.8]; // 앞(+z)은 강 · 일어서는 곳은 뒤(-z)
  const away = seatAway(seat, ry, null, front);
  assert.ok(Math.abs(away[0]) < 1e-9 && Math.abs(away[1] + 1) < 1e-9);
  const person = [0.1, -0.85], river = (x, z) => z > 0.2;
  const free = (x, z) => !river(x, z) && dist([x, z], person) >= PERSON_CLEAR;
  const stand = pickStandSpot({ seat, away, saved: person, front }, free);
  assert.ok(free(...stand) && stand[1] <= 0, '강 쪽이 아닌 빈자리');
  // 옆도 막히면 대각선 · 더 먼 바깥은 광장 쪽
  const back = pickStandSpot({ seat, away, saved: person, front }, (x, z) => free(x, z) && Math.abs(z) > 0.1);
  assert.ok(free(...back) && back[1] < -0.1, '광장 쪽');
});

test('일어설 때 순간이동하지 않고 STAND_SLIDE 동안 미끄러져 감', () => {
  const slide = { x0: 0, z0: 0, x1: 1, z1: 0, t: 0 };
  const first = slideStep(slide, 1 / 60);
  assert.ok(first.x > 0 && first.x < 0.1 && !first.done, '첫 프레임은 조금만');
  let s = first;
  for (let i = 0; i < 60 && !s.done; i++) s = slideStep(slide, 1 / 60);
  assert.ok(s.done && s.x === 1 && s.z === 0);
  assert.ok(STAND_SLIDE > 0.1 && STAND_SLIDE < 0.4);
});

test('engine · 강의실 의자가 같은 일어서기 규칙을 씀', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const study = readFileSync(new URL('../src/game/multicampusInterior.js', import.meta.url), 'utf8');
  assert.match(engine, /pickStandSpot\(\{ seat: \[seated\.x, seated\.z\], away: seated\.away, saved: seated\.saved, front: seated\.front \}/);
  assert.match(engine, /world\.canWalk\(x, z\) && !personNear\(x, z\)/);
  assert.match(engine, /slideStep\(standSlide, dt\)/);
  assert.match(study, /pickStandSpot\(\{ seat, away: seatAway\(seat, s\.yaw, \[s\.x, MULTICAMPUS_DESK\.z\]\), saved: this\.studyFrom \}/);
  assert.match(study, /slideStep\(slide, dt\)/);
});

test('벤치에 앉아도 길 안내는 남고 자동 이동만 멈춘다', () => {
  const source = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('  function sitOnBench(it) {'), source.indexOf('  // 다른 주민이 (x, z)'));
  const run = new Function('navigation', 'seatAway', `
    let goal = {}, standSlide = null, seated = null, hipH = 0;
    const car = {}, taxi = {}, ride = {}, player = { position: { x: 0, z: 0 } };
    const avatar = { hipHeight: () => 1 }, sfx = { click() {} };
    let state = { navigation: navigation ? { automatic: navigation.automatic } : null };
    const ui = { get: () => state, set: (patch) => { state = { ...state, ...patch }; } };
    ${body}
    sitOnBench({ seats: [[0, 0]], ry: 0, seatH: 1 });
    return { navigation, seated, hud: state.navigation };
  `);
  for (const automatic of [true, false]) {
    const route = { automatic, path: [{ x: 4, z: 0 }] };
    const result = run(route, seatAway);
    assert.equal(result.navigation, route);
    assert.equal(route.automatic, false);
    assert.equal(result.hud.automatic, false);
    assert.ok(result.seated);
  }
  assert.ok(run(null, seatAway).seated);
});
