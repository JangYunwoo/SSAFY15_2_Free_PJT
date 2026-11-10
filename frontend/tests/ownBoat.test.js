import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { OwnBoat } from '../src/game/ownBoat.js';
import { pendingKeys } from '../src/game/pendingKeys.js';
import { bakeWaterMask, serialize, OUT } from '../scripts/bake-water-mask.mjs';
import { SeoulMap, T, WK, NX, HX, HZ } from '../src/game/seoulMap.js';
import { PIER_DEFS } from '../src/game/pierDefs.js';
import { fitScale, mainColor } from '../src/game/drawnBoat.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

// ---------- 내 보트: 꺼내기 · 타기 · 내리기 · 회수 ----------

function fakeApi(over = {}) {
  const calls = [];
  const state = {
    items: [{ id: 'b1', name: '고래배', selected: true, revision: 1, colors: ['#ff0000'] }],
    active: null,
  };
  const api = {
    calls, state,
    overview: async () => { calls.push(['overview']); return { ...state }; },
    launch: async (pierId, key) => {
      calls.push(['launch', pierId, key]);
      if (state.active) return { already: true, active: state.active };
      state.active = { boatId: 'b1', aboard: false, pier: { id: pierId, name: pierId } };
      return { already: false, active: state.active };
    },
    board: async () => { calls.push(['board']); state.active = { ...state.active, aboard: true }; return { active: state.active }; },
    disembark: async () => { calls.push(['disembark']); state.active = { ...state.active, aboard: false }; return { active: state.active, pier: state.active.pier }; },
    recall: async () => { calls.push(['recall']); state.active = null; return { recalled: true }; },
    select: async () => { calls.push(['select']); return {}; },
    ...over,
  };
  return api;
}

function boatWith(api) {
  let n = 0;
  const world = { piers: [{ id: 'ichon', boatAt: [0, 0], dir: [0, 1] }, { id: 'jamsil', boatAt: [50, 0], dir: [0, 1] }], scene: new THREE.Group() };
  const boat = new OwnBoat({ world, api, keys: pendingKeys(() => `key${++n}`), makeBoat: (model, look) => Object.assign(new THREE.Group(), { userData: { look } }) });
  boat.hullFor = async () => new THREE.Group(); // 그림 불러오기는 브라우저에서만 (여기선 모형만)
  return boat;
}

test('선착장에서 고른 보트를 꺼내 타기: 꺼내기 → 탑승', async () => {
  const api = fakeApi();
  const boat = boatWith(api);
  await boat.refresh();
  const r = await boat.launchAndBoard('ichon');
  assert.equal(r.ok, true);
  assert.deepEqual(api.calls.filter((c) => c[0] !== 'overview').map((c) => c[0]), ['launch', 'board']);
  assert.equal(boat.active.aboard, true);
});

test('빨리 두 번 눌러도 꺼내기는 한 번만 (처리 중이면 두 번째는 막힘)', async () => {
  const api = fakeApi();
  const boat = boatWith(api);
  await boat.refresh();
  const [a, b] = await Promise.all([boat.launchAndBoard('ichon'), boat.launchAndBoard('ichon')]);
  assert.equal([a, b].filter((x) => x.ok).length, 1);
  assert.equal(api.calls.filter((c) => c[0] === 'launch').length, 1);
});

test('통신이 끊긴 꺼내기는 같은 키로 다시 보냄 (서버가 같은 요청으로 알아봐 보트가 두 척 안 생김)', async () => {
  let fail = true;
  const api = fakeApi();
  const realLaunch = api.launch;
  api.launch = async (pierId, key) => { if (fail) { fail = false; api.calls.push(['launch', pierId, key]); throw new TypeError('Failed to fetch'); } return realLaunch(pierId, key); };
  const boat = boatWith(api);
  await boat.refresh();
  assert.equal((await boat.launchAndBoard('ichon')).ok, false);
  assert.equal((await boat.launchAndBoard('ichon')).ok, true);
  const keys = api.calls.filter((c) => c[0] === 'launch').map((c) => c[2]);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1], '재시도는 같은 키');
});

test('보트가 다른 선착장에 있으면 새로 꺼내지 않고 그 선착장을 알려 줌', async () => {
  const api = fakeApi();
  api.state.active = { boatId: 'b1', aboard: false, pier: { id: 'jamsil', name: '잠실', stand: [50, 1] } };
  const boat = boatWith(api);
  await boat.refresh();
  const r = await boat.launchAndBoard('ichon');
  assert.equal(r.ok, false);
  assert.equal(r.elsewhere.name, '잠실');
  assert.match(r.message, /잠실/);
  assert.equal(api.calls.filter((c) => c[0] === 'launch' || c[0] === 'board').length, 0);
});

test('고른 보트가 없으면 안내만 · 서버 거절은 쉬운 말로 (코드 숨김)', async () => {
  const api = fakeApi();
  api.state.items = [{ id: 'b1', name: 'x' }];
  const boat = boatWith(api);
  await boat.refresh();
  assert.match((await boat.launchAndBoard('ichon')).message, /골라/);

  const api2 = fakeApi({ board: async () => { const e = new Error('BOAT_FAR'); e.status = 422; e.code = 'BOAT_FAR'; throw e; } });
  const boat2 = boatWith(api2);
  await boat2.refresh();
  const r = await boat2.launchAndBoard('ichon');
  assert.equal(r.ok, false);
  assert.doesNotMatch(r.message, /BOAT_/);
});

test('내리기 실패(선착장에서 멂)면 배에 그대로 · 회수하면 대 둔 보트가 사라짐', async () => {
  const api = fakeApi({ disembark: async () => { const e = new Error('x'); e.status = 422; e.code = 'BOAT_NOT_AT_PIER'; throw e; } });
  const boat = boatWith(api);
  await boat.refresh();
  await boat.launchAndBoard('ichon');
  const r = await boat.disembark();
  assert.equal(r.ok, false);
  assert.match(r.message, /선착장/);
  assert.equal(boat.active.aboard, true);

  const api2 = fakeApi();
  api2.state.active = { boatId: 'b1', aboard: false, pier: { id: 'ichon', name: '이촌' } };
  const boat2 = boatWith(api2);
  await boat2.refresh();
  assert.ok(boat2.moored, '재접속하면 꺼내 둔 보트가 선착장에 보임');
  assert.equal((await boat2.recall()).ok, true);
  assert.equal(boat2.moored, null);
  assert.equal(boat2.active, null);
});

test('계정이 바뀌면 이전 주민의 보트 상태를 내려놓음', async () => {
  const api = fakeApi();
  api.state.active = { boatId: 'b1', aboard: false, pier: { id: 'ichon', name: '이촌' } };
  const boat = boatWith(api);
  await boat.refresh();
  boat.reset();
  assert.equal(boat.state, null);
  assert.equal(boat.moored, null);
  assert.equal(boat.hasBoats(), false);
});

// ---------- 그린 보트 모습 ----------

test('그린 몸통은 선체 크기에 맞춰 줄이거나 키움 · 그림 대표 색이 선체 색', () => {
  assert.ok(fitScale({ w: 10, h: 10, d: 10 }) * 10 <= 1.15 + 1e-9);
  assert.ok(fitScale({ w: 0.1, h: 0.1, d: 0.2 }) * 0.2 <= 2.2 + 1e-9);
  assert.equal(mainColor({ regions: { a: '#123456' } }), '#123456');
  assert.equal(mainColor(null), '#f28c28');
});

test('내 보트는 수상택시와 같은 운전 코드에 모습만 바꿈 (물 위만 · 지도 밖 막힘은 sailStep 그대로)', () => {
  const taxi = read('../src/game/watertaxi.js');
  assert.match(taxi, /setHull\(mesh\)/);
  assert.match(taxi, /sailStep\(this\.world\.boatNav/);
  const engine = read('../src/game/engine.js');
  assert.match(engine, /taxi\.setHull\(r\.hull\)/);
  assert.match(engine, /if \(taxi\.own\) \{ void leaveOwnBoatAt\(pier\); return; \}/, '내 보트는 서버가 선착장 근처를 확인한 뒤 내림');
  assert.match(engine, /save\.savePosition\(pier\.land\[0\], pier\.land\[1\], yaw\)/, '끊기면 선착장에서 다시 시작');
});

// ---------- 서버 물 지도 ----------

test('서버 물 지도(shared/water-mask.json)는 지금 클라이언트 지도와 같다 (다르면 node scripts/bake-water-mask.mjs)', () => {
  const crlf = new RegExp('\r\n', 'g'); // 윈도 체크아웃 줄바꿈(CRLF)은 같은 것으로
  assert.equal(readFileSync(OUT, 'utf8').replace(crlf, '\n'), serialize(bakeWaterMask()));
});

test('물 지도: 바다 · 한강 칸이 맞고, 선착장은 수상택시 선착장과 섬 선착장 전부', () => {
  const m = new SeoulMap();
  const doc = JSON.parse(readFileSync(OUT, 'utf8'));
  const decode = (row) => { let out = '', n = ''; for (const c of row) { if (c >= '0' && c <= '9') n += c; else { out += c.repeat(+n); n = ''; } } return out; };
  const rows = doc.rows.map(decode);
  assert.equal(rows.length, doc.nz);
  let sea = 0, han = 0;
  for (let k = 0; k < m.tile.length; k += 7) {
    const tx = k % NX, tz = (k / NX) | 0, c = rows[tz][tx];
    if (m.tile[k] === T.WATER && m.wk[k] === WK.OUT && c === 's') sea++;
    if (m.tile[k] === T.WATER && m.wk[k] === WK.HAN && c === 'h') han++;
    if (m.tile[k] !== T.WATER && m.tile[k] !== T.BRIDGE) assert.equal(c, '.', `땅 ${tx - HX},${tz - HZ}`);
  }
  assert.ok(sea > 100 && han > 50);
  const ids = doc.piers.map((p) => p.id);
  for (const p of PIER_DEFS) assert.ok(ids.includes(p.id), p.id);
  for (const id of ['gangwon', 'farm', 'nodeul']) assert.ok(ids.includes(id), id);
  // 배 대는 곳은 물 위
  for (const p of doc.piers) {
    const c = rows[Math.floor(p.boatAt[1] + doc.hz)][Math.floor(p.boatAt[0] + doc.hx)];
    assert.notEqual(c, '.', `${p.id} 배 대는 곳`);
  }
});

test('로그인된 채로 새로고침해도 내 보트를 불러오고, 못 불러왔으면 선착장 E 는 메뉴를 연다 (수상택시로 새지 않음)', () => {
  const engine = read('../src/game/engine.js');
  const cont = engine.slice(engine.indexOf('async continueGame()'), engine.indexOf('setMakeView('));
  assert.match(cont, /save\.member && save\.authenticated && !ownBoat\.state\) void ownBoat\.refresh\(\)/, '이어하기에서 보트 상태 불러오기');
  assert.match(engine, /\(ownBoat\.hasBoats\(\) \|\| !ownBoat\.state\) && !walkGuide\.current\?\.automatic/, '상태 모르면 선착장 메뉴');
  const garage = read('../src/components/BoatGarage.jsx');
  assert.match(garage, /✓ 고른 보트/);
  assert.doesNotMatch(garage, /이 보트 타기/, '차고 단추는 고르기만 한다');
});

test('그린 보트: 밑에 기본 선체 판 없이 그린 몸통만 · 캐릭터는 몸통 윗면에 (돛대 꼭대기 아님)', async () => {
  const THREE = await import('three');
  const { generateVehicle } = await import('../src/vehicle/drawing3d/generate.js');
  const { makeDrawnBoat, BODY_BOTTOM, SIT_DROP, TAXI_RIDER_Y } = await import('../src/game/drawnBoat.js');
  // 옆에서 본 보트: 넓고 낮은 배 몸통 + 왼쪽에 가는 돛대 (사용자 그림과 비슷)
  const w = 400, h = 300, data = new Uint8ClampedArray(w * h * 4).fill(255);
  const fill = (x0, y0, x1, y1, c) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set(c, (y * w + x) * 4); };
  fill(40, 190, 360, 250, [200, 200, 205, 255]);
  fill(110, 60, 124, 190, [30, 30, 35, 255]);
  fill(124, 60, 170, 110, [30, 30, 35, 255]);
  const model = await generateVehicle({ width: w, height: h, data }, { view: 'side' });
  const g = makeDrawnBoat(model);
  assert.equal(g.userData.drawn, true);
  assert.equal(g.children.length, 1, '그린 몸통 하나만 (선체 · 갑판 · 뱃머리 · 모터 없음)');
  const bb = new THREE.Box3().setFromObject(g);
  assert.ok(Math.abs(bb.min.y - BODY_BOTTOM) < 0.02, '몸통 바닥이 물에 살짝 잠기는 높이');
  const seat = g.userData.riderY + SIT_DROP;
  assert.ok(seat > bb.min.y + 0.05, '배 바닥보다 위에 앉음');
  assert.ok(seat < bb.max.y - 0.2, '돛대 꼭대기에 앉지 않음');
  // 몸통을 못 만들면 기본 선체 + 수상택시 높이
  const fallback = makeDrawnBoat(null, { regions: { 0: '#123456' } });
  assert.equal(fallback.userData.drawn, false);
  assert.ok(fallback.children.length >= 4);
  assert.equal(fallback.userData.riderY, TAXI_RIDER_Y);
  assert.match(read('../src/game/watertaxi.js'), /this\.boat\.userData\.riderY \?\? -0\.3/, '캐릭터 높이는 배 모형이 정함');
});
