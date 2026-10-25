import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { SeoulMap, LANDMARKS, T, WK, ZN } from '../src/game/seoulMap.js';
import { STATIONS } from '../src/game/subwayStations.js';
import { selfCrossings, DECK, CLEARANCE, PORTAL_H } from '../src/game/railPlan.js';
import { TRAM_STEP, TRACK_OFFSET, RAIL_GAUGE, tramJunctionAt, tramHeldByRace, tramGeo, stopSurfaceAt, stopWalkY, stopStepOk, STOP_TOP, STAIR_RUN, STAIR_Z } from '../src/game/tramPlan.js';
import { segDist } from '../src/game/roadData.js';
import { RESIDENCES, residenceLotBounds } from '../src/data/residences.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };

// 2호선 초록 순환열차: 실제 2호선 본선 순환선(shared/seoul-line2.src.json, 남북으로 조금 넓힘 tramGeo)을 땅 위 전용 선로로 · 도로는 고가로 넘고 한강은 다리 두 곳 · 정류장 7
const map = new SeoulMap(), plan = map.transport, S = plan.railSamples;
const SRC = JSON.parse(readFileSync(new URL('../../shared/seoul-line2.src.json', import.meta.url), 'utf8'));
const realLen = (() => { const p = SRC.line.map(([lon, lat]) => tramGeo(lon, lat)); let L = 0; for (let i = 0; i < p.length; i++) L += Math.hypot(p[(i + 1) % p.length][0] - p[i][0], p[(i + 1) % p.length][1] - p[i][1]); return L; })();
const tileAt = (x, z) => map.i(...map.t(x, z));
const railPts = (s) => [TRACK_OFFSET + RAIL_GAUGE / 2, -TRACK_OFFSET - RAIL_GAUGE / 2].map((o) => [s.x + s.tz * o, s.z - s.tx * o]);

test('the tram follows the real Line 2 main loop: closed, never crossing itself, close to the real length', () => {
  assert.match(SRC.license, /ODbL/); assert.match(SRC.source, /OpenStreetMap/);
  assert.equal(SRC.stations.length, 43);
  assert.deepEqual(selfCrossings(S.map((s) => [s.x, s.z])), []);
  const L = S.length * TRAM_STEP;
  assert.ok(L > realLen * 0.95 && L < realLen * 1.25, `tram ${L.toFixed(0)} vs real ${realLen.toFixed(0)}`);
  for (let i = 0; i < S.length; i++) { const a = S[i], b = S[(i + 1) % S.length]; assert.ok(Math.hypot(b.x - a.x, b.z - a.z) < TRAM_STEP * 1.6, `gap at ${i}`); }
  // 잔디 궤도 · 다리가 모두 있음
  for (const k of ['grass', 'bridge']) assert.ok(S.some((s) => s.kind === k), `no ${k} section`);
});

// 전용 궤도: 도로와 구간을 같이 쓰지 않고 · 도로를 만나면 고가로 넘어감 (차도 칸 위에 땅 높이로 있는 곳 없음 · 고가 밑 차가 지날 만큼 높음)
test('the tram runs on its own track and rises over every road it meets', () => {
  assert.ok(S.every((s) => s.kind === 'grass' || s.kind === 'bridge'));
  let overpasses = 0, prev = false;
  for (const s of S) {
    if (plan.roadClass[tileAt(s.x, s.z)]) assert.ok(s.h - DECK >= CLEARANCE, `tram at ${s.h.toFixed(2)} over a road at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
    const high = !s.han && s.h >= PORTAL_H - 0.01;
    if (high && !prev) overpasses++;
    prev = high;
  }
  assert.ok(overpasses >= 5, `${overpasses} overpasses`);
  assert.deepEqual(plan.tram.junctions, [], 'no level crossing with cars');
});

test('grass tracks and the platforms stay off landmark sites, parks and residences', () => {
  const lots = RESIDENCES.map(residenceLotBounds), inLot = (x, z) => lots.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);
  const bad = [];
  for (const s of S) {
    if (s.kind === 'road' || s.h > 0.5) continue;
    for (const [x, z] of [[s.x, s.z], ...railPts(s)]) { const k = tileAt(x, z); if (map.zone[k] === ZN.LANDMARK || map.zone[k] === ZN.PARK || inLot(x, z)) bad.push(`${x.toFixed(1)},${z.toFixed(1)}`); }
  }
  assert.ok(bad.length <= 12, `${bad.length} track points on sites: ${bad.slice(0, 6).join(' ')}`);
  for (const a of plan.stationAnchors) {
    const k = tileAt(a.platformX, a.platformZ);
    assert.ok(map.zone[k] !== ZN.LANDMARK && map.tile[k] !== T.WATER && (a.platformH > 0 || !plan.roadClass[k]), `${a.name} platform is not beside the track`); // 고가 승강장 밑은 길이어도 됨
  }
});

test('the Han is crossed only on two straight tram bridges, high enough for the water taxi and clear of the road bridges', () => {
  const han = (s) => { const k = tileAt(s.x, s.z); return map.tile[k] === T.WATER && map.wk[k] === WK.HAN; };
  let runs = 0;
  for (let i = 0; i < S.length; i++) {
    if (!han(S[i])) continue;
    assert.equal(S[i].kind, 'bridge'); assert.ok(S[i].h >= 1.45, `deck too low over the Han at ${S[i].x.toFixed(1)}, ${S[i].z.toFixed(1)}`);
    if (!han(S[(i - 1 + S.length) % S.length])) runs++;
    for (const b of map.bridgeInfo) { const dx = S[i].x - b.cx, dz = S[i].z - b.cz, s = dx * b.ux + dz * b.uz, a = dx * b.vx + dz * b.vz; if (s > b.s0 && s < b.s1) assert.ok(Math.abs(a) > b.hw + 3, `${b.name} too close to the tram bridge`); } // 기울어진 다리 틀 (상판 옆으로 3칸 넘게)
  }
  assert.equal(runs, 2);
});

test('the seven stops sit beside the line, level with it, in the real Line 2 loop order', () => {
  assert.deepEqual(STATIONS.map((s) => s.name), ['시청', '홍대입구', '신도림', '사당', '강남', '잠실', '왕십리']);
  const order = STATIONS.map((st) => plan.stationAnchors.find((a) => a.id === st.id));
  for (const a of order) {
    assert.ok(a, 'stop missing from the plan');
    const s = S[a.sample], [rx, rz] = a.at || tramGeo(a.lon, a.lat);
    assert.ok(Math.abs(s.h - a.platformH) < 0.1 && (a.platformH === 0 || a.platformH >= PORTAL_H - 0.01), `${a.name} stop on a ramp`); // 땅 높이 또는 고가 승강장
    assert.ok(Math.hypot(s.x - rx, s.z - rz) <= 14, `${a.name} is too far from the real station`);
    const off = Math.hypot(a.platformX - s.x, a.platformZ - s.z);
    assert.ok(off > TRACK_OFFSET + 0.4 && off < 3, `${a.name} platform is not beside the tracks (${off.toFixed(2)})`);
  }
  const idx = order.map((a) => a.sample), n = S.length;
  assert.ok(idx.every((v, i) => i === 0 || (v - idx[i - 1] + n) % n < n / 2), `stops out of order: ${idx.join(',')}`);
});

// 신호등용 (평면 교차가 생기면): 교차로 목록에서 트램이 지금 막고 있는 곳 · 경로 거리는 닫힌 선 길이로 감음
test('tramJunctionAt reports the junctions the tram is covering', () => {
  const p = { samples: new Array(200), junctions: [{ s: 20 }, { s: 60 }, { s: 99 }] };
  assert.deepEqual(tramJunctionAt(p, 22, 9).map((j) => j.s), [20]);
  assert.deepEqual(tramJunctionAt(p, 40, 9), []);
  assert.deepEqual(tramJunctionAt(p, 1, 9).map((j) => j.s), [99], 'wraps around the loop');
});

// 레이스 중에는 땅 높이로 코스에 들어가기 전에 멈춤 · 레이스가 없으면 그대로 달림
test('the tram holds before entering an active race course and runs on once it is clear', () => {
  const at = (d) => ({ x: d, z: 0 }); // 곧은 선로 위 거리 d
  const course = (x0, x1) => (x) => x >= x0 && x <= x1;
  assert.equal(tramHeldByRace(at, 10, 1, 6, course(14, 30), 0.1), true, 'holds 4 tiles before the course');
  assert.equal(tramHeldByRace(at, 10, 1, 6, course(40, 60), 0.1), false, 'far course does not hold it');
  assert.equal(tramHeldByRace(at, 20, 1, 6, course(14, 30), 0.1), false, 'already on the course: keeps going to clear it');
  assert.equal(tramHeldByRace(at, 10, -1, 6, course(14, 30), 0.1), false, 'running away from the course');
  assert.equal(tramHeldByRace(at, 10, 1, 6, () => false, 0.1), false, 'no race');
});

test('raised tram stops: walk up the stairs onto the platform, pass under it at ground level', () => {
  // 선로가 +z 방향, 승강장은 선로의 -x 쪽(side = 1 이면 선로가 로컬 +x · 로컬 x = (tz, -tx) = 월드 +x) → 계단은 월드 -x 로 내려감
  const st = { x: 0, z: 0, h: 1.5, side: 1, tx: 0, tz: 1 }, stops = [st], ground = () => 0, top = 1.5 + STOP_TOP, run = 1.5 * STAIR_RUN;
  assert.deepEqual(stopSurfaceAt(st, 0, 1), { h: top, stair: false }, 'platform deck');
  assert.equal(stopSurfaceAt(st, -0.4 - run / 2, STAIR_Z).h.toFixed(3), (top / 2).toFixed(3), 'stair halfway');
  assert.equal(stopSurfaceAt(st, -0.4 - run / 2, 1.5), null, 'beside the stair');
  assert.equal(stopSurfaceAt({ ...st, h: 0 }, 0, 0), null, 'ground-level stops are flat ground');
  // 계단 발치에서 한 걸음씩 오르면 승강장 위
  let x = -0.4 - run - 0.05, y = 0;
  while (x < 0) { const nx = x + 0.05; assert.ok(stopStepOk(stops, x, STAIR_Z, nx, STAIR_Z, y, ground), `step at x=${nx.toFixed(2)}`); x = nx; y = stopWalkY(stops, x, STAIR_Z, y, 0); }
  assert.equal(y, top, 'climbed onto the deck');
  // 승강장 밑 땅에서는 땅 높이 그대로 · 땅에서 계단 옆면은 못 뚫음 · 승강장 가장자리에서 뛰어내리지 않음
  assert.equal(stopWalkY(stops, 0, 1, 0, 0), 0, 'under the platform stays on the ground');
  assert.equal(stopStepOk(stops, -0.4 - run * 0.3, STAIR_Z + 0.6, -0.4 - run * 0.3, STAIR_Z + 0.3, 0, ground), false, 'cannot walk into the stair side');
  assert.equal(stopStepOk(stops, 0, 1, -0.45, 1, top, ground), false, 'cannot step off the deck edge');
  assert.equal(stopStepOk(stops, 0, 1, 0, 1.2, top, ground), true, 'walks along the deck');
});
