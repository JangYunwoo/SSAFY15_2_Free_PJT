import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { SeoulMap, LANDMARKS, T, WK, ZN } from '../src/game/seoulMap.js';
import { STATIONS } from '../src/game/subwayStations.js';
import { selfCrossings } from '../src/game/railPlan.js';
import { TRAM_STEP, TRACK_OFFSET, RAIL_GAUGE, tramJunctionAt, tramHeldByRace, tramGeo } from '../src/game/tramPlan.js';
import { segDist } from '../src/game/roadData.js';
import { RESIDENCES, residenceLotBounds } from '../src/data/residences.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };

// 2호선 트램: 실제 2호선 본선 순환선(shared/seoul-line2.src.json, 남북으로 조금 넓힘 tramGeo)을 땅 위 전용 궤도로 · 잔디 궤도 / 한강 트램 다리 두 곳 · 정류장 7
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

// 트램 전용 궤도: 도로와 구간을 같이 쓰지 않고 가로지를 때만 차도 칸 위 (건널목 하나가 8칸 안)
test('the tram runs on its own track and meets roads only where it crosses them', () => {
  assert.ok(S.every((s) => s.kind === 'grass' || s.kind === 'bridge'));
  let run = 0, crossings = 0;
  for (let i = 0; i <= S.length; i++) {
    const s = S[i % S.length], on = i < S.length && s.h <= 0.1 && plan.roadClass[tileAt(s.x, s.z)] > 0;
    if (on) { run++; continue; }
    if (run) { crossings++; assert.ok(run * TRAM_STEP <= 8, `tram runs ${run * TRAM_STEP} tiles on a road near ${S[i - 1].x.toFixed(1)}, ${S[i - 1].z.toFixed(1)}`); }
    run = 0;
  }
  assert.ok(crossings >= 5, `${crossings} level crossings`);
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
    assert.ok(map.zone[k] !== ZN.LANDMARK && map.tile[k] !== T.WATER && !plan.roadClass[k], `${a.name} platform is not on the curb`);
  }
});

test('the Han is crossed only on two straight tram bridges, high enough for the water taxi and clear of the road bridges', () => {
  const han = (s) => { const k = tileAt(s.x, s.z); return map.tile[k] === T.WATER && map.wk[k] === WK.HAN; };
  let runs = 0;
  for (let i = 0; i < S.length; i++) {
    if (!han(S[i])) continue;
    assert.equal(S[i].kind, 'bridge'); assert.ok(S[i].h >= 1.45, `deck too low over the Han at ${S[i].x.toFixed(1)}, ${S[i].z.toFixed(1)}`);
    if (!han(S[(i - 1 + S.length) % S.length])) runs++;
    for (const b of map.bridgeInfo) if (S[i].z > b.z0 && S[i].z < b.z1) assert.ok(S[i].x < b.x0 - 3 || S[i].x > b.x1 + 3, `${b.name} too close to the tram bridge`);
  }
  assert.equal(runs, 2);
});

test('the seven stops sit beside the line, at grade, in the real Line 2 loop order', () => {
  assert.deepEqual(STATIONS.map((s) => s.name), ['시청', '홍대입구', '신도림', '사당', '강남', '잠실', '왕십리']);
  const order = STATIONS.map((st) => plan.stationAnchors.find((a) => a.id === st.id));
  for (const a of order) {
    assert.ok(a, 'stop missing from the plan');
    const s = S[a.sample], [rx, rz] = tramGeo(a.lon, a.lat);
    assert.ok(s.h < 0.1, `${a.name} stop on a bridge ramp`);
    assert.ok(Math.hypot(s.x - rx, s.z - rz) <= 14, `${a.name} is too far from the real station`);
    const off = Math.hypot(a.platformX - s.x, a.platformZ - s.z);
    assert.ok(off > TRACK_OFFSET + 0.4 && off < 3, `${a.name} platform is not beside the tracks (${off.toFixed(2)})`);
  }
  const idx = order.map((a) => a.sample), n = S.length;
  assert.ok(idx.every((v, i) => i === 0 || (v - idx[i - 1] + n) % n < n / 2), `stops out of order: ${idx.join(',')}`);
});

// 신호등용: 교차로 목록(경로 거리 순)과 트램이 막고 있는 교차로
test('junctions on the line are listed in route order and the tram reports which one it is blocking', () => {
  const J = plan.tram.junctions;
  assert.ok(J.length >= 5, `${J.length} junctions`);
  for (let i = 1; i < J.length; i++) assert.ok(J[i].s >= J[i - 1].s);
  const j = J[2];
  assert.ok(tramJunctionAt(plan.tram, j.s + 2, 9).includes(j), 'a tram over the junction blocks it');
  assert.ok(!tramJunctionAt(plan.tram, j.s - 20, 9).includes(j), 'a tram far before the junction does not');
});

// 레이스 중에는 코스에 들어가기 전에 멈춤 · 레이스가 없으면 그대로 달림 (차·주민과는 부딪히지 않음 → 충돌체 없음)
test('the tram holds before entering an active race course and runs on once it is clear', () => {
  const at = (d) => ({ x: d, z: 0 }); // 곧은 선로 위 거리 d
  const course = (x0, x1) => (x) => x >= x0 && x <= x1;
  assert.equal(tramHeldByRace(at, 10, 1, 6, course(14, 30), 0.1), true, 'holds 4 tiles before the course');
  assert.equal(tramHeldByRace(at, 10, 1, 6, course(40, 60), 0.1), false, 'far course does not hold it');
  assert.equal(tramHeldByRace(at, 20, 1, 6, course(14, 30), 0.1), false, 'already on the course: keeps going to clear it');
  assert.equal(tramHeldByRace(at, 10, -1, 6, course(14, 30), 0.1), false, 'running away from the course');
  assert.equal(tramHeldByRace(at, 10, 1, 6, () => false, 0.1), false, 'no race');
});
