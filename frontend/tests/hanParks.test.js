import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T, ZN, EX, NX, HX, HZ } from '../src/game/seoulMap.js';
import { HAN_PARKS, HAN_ROAD_D, VIADUCT_MIN_D, hanRoadDist, inParkFill } from '../src/game/hanParks.js';
import { bridgeDeckSpans, deckHeight, BRIDGE_H, BRIDGE_RAMP } from '../src/game/bridgePiers.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };

const map = new SeoulMap();
const P = (k) => [(k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ];

// 한강공원 8곳: 물가에서 옮긴 강변도로 앞까지 공원 구역 · 공원 칸엔 강변도로·차도가 없음
test('eight Han river parks sit between the water and the moved riverside road', () => {
  assert.deepEqual(HAN_PARKS.map((p) => p.name), ['난지한강공원', '강서한강공원', '양화한강공원', '여의도한강공원', '반포한강공원', '잠실한강공원', '뚝섬한강공원', '광나루한강공원']);
  HAN_PARKS.forEach((p, i) => {
    const ks = []; for (let k = 0; k < map.hanParkOf.length; k++) if (map.hanParkOf[k] === i) ks.push(k);
    assert.ok(ks.length >= 30, `${p.name}: ${ks.length} tiles`);
    for (const k of ks) {
      assert.equal(map.zone[k], ZN.PARK, `${p.name}: park zone`);
      assert.equal(map.express[k], EX.NONE, `${p.name}: riverside road inside the park at ${P(k)}`);
      if (map.roadClass[k] && !map.viaduct[k]) assert.ok([1, -1, NX, -NX].some((o) => map.express[k + o]), `${p.name}: road inside the park at ${P(k)}`); // 강변도로 곡선이 덮은 가장자리 칸만 (고가 진입로 밑은 위 상판이 차도)
      if (p.fill) assert.ok(map.reclaimed[k] && inParkFill(p, ...P(k)), `${p.name}: park tile outside the filled land`); // 강을 메운 땅 (뚝섬)
      else assert.ok(map.dHan[k] >= 1 && map.dHan[k] < hanRoadDist(...P(k)), `${p.name}: park tile beyond the road line`);
    }
  });
});

// 공원 자리에선 강변도로가 공원 깊이만큼 안쪽으로 (공원 밖은 예전처럼 물가 2~3칸)
test('the riverside road runs inland of each park and back to the bank beyond it', () => {
  for (const p of HAN_PARKS.filter((q) => !q.fill)) { // 강을 메운 공원은 강변도로를 옮기지 않음 (아래 테스트)
    const band = []; for (let k = 0; k < map.express.length; k++) if (map.express[k] && Math.hypot(P(k)[0] - p.x, P(k)[1] - p.z) <= p.r) band.push(map.dHan[k]);
    if (!band.length) continue;
    assert.ok(Math.min(...band) >= Math.min(p.depth, 4), `${p.name}: riverside road ${Math.min(...band)} tiles from the water`);
  }
  assert.equal(hanRoadDist(0, -200), HAN_ROAD_D);
  for (const name of ['강변북로', '올림픽대로']) assert.ok(ROADS.roads.some((r) => r.name === name), name);
});

// 뚝섬한강공원: 성수동 강변북로 남쪽 한강을 메운 땅 · 강변도로는 옛 강둑에서 2칸 그대로 · 새 물가는 모래
test('the Ttukseom park is river filled south of the unmoved riverside road', () => {
  const i = HAN_PARKS.findIndex((p) => p.id === 'ttukseom'), p = HAN_PARKS[i], ks = [];
  for (let k = 0; k < map.hanParkOf.length; k++) if (map.hanParkOf[k] === i) ks.push(k);
  assert.ok(ks.length >= 120, `${ks.length} tiles`);
  assert.ok(ks.every((k) => map.reclaimed[k]), 'all filled ground'); // 메운 칸 + 옛 강둑 모래
  assert.ok(ks.filter((k) => map.hanOrig[k]).length >= ks.length * 0.6, 'mostly former river'); // 물가 광장을 잘라 강변도로 쪽 잔디 띠만 남아 옛 강둑 칸 비율이 늘어남
  assert.ok(ks.some((k) => [1, -1, NX, -NX].some((o) => map.tile[k + o] === T.WATER)), 'new shore on the river');
  for (let k = 0; k < map.express.length; k++) if (map.express[k] && map.reclaimed[k]) assert.fail(`riverside road on the filled land at ${P(k)}`);
});

// 공원에 닿는 다리 끝은 공원 위를 고가로 (상판 높이 그대로) 건넌 뒤 비탈로 강변도로 자리에 내려옴
test('bridges reaching a park cross it on a viaduct and ramp down at the moved road', () => {
  const { decks } = bridgeDeckSpans(map), elevated = decks.filter((d) => d.h1 > d.s1 + 0.01 || d.h0 < d.s0 - 0.01);
  assert.deepEqual(elevated.map((d) => d.name).sort(), ['가양대교', '마포대교', '반포대교', '양화대교'].sort()); // 가양대교 북단은 넓힌 난지한강공원 위
  for (const d of elevated) {
    const [lo, hi] = d.h1 > d.s1 ? [d.s1, d.h1] : [d.h0, d.s0];
    assert.ok(hi - lo >= VIADUCT_MIN_D, `${d.name}: viaduct ${(hi - lo).toFixed(1)} tiles`);
    const mid = d.h1 > d.s1 ? d.s1 + 1 : d.s0 - 1, foot = d.h1 > d.s1 ? d.h1 : d.h0;
    assert.equal(deckHeight(d.h0, d.h1, mid), BRIDGE_H, `${d.name}: full height over the bank`);
    assert.ok(deckHeight(d.h0, d.h1, foot) < 0.05 && Math.abs(foot - (d.h1 > d.s1 ? d.h1 - BRIDGE_RAMP : d.h0 + BRIDGE_RAMP)) > 0, `${d.name}: ramps down to the ground`);
  }
  // 다른 다리는 예전처럼 강둑에서 땅 높이
  for (const d of decks.filter((q) => !elevated.includes(q))) assert.ok(d.h0 === d.s0 && d.h1 === d.s1, d.name);
  // 고가 밑 칸은 공원 땅 그대로 (아스팔트 차도 칸 아님 · 걸어서 지나감) · 위 상판은 차도 속도
  for (const name of ['양화대교', '마포대교', '반포대교']) {
    const b = map.bridgeInfo.find((q) => q.name === name), under = [];
    for (let s = b.s1; s < b.h1; s += 0.5) { const k = map.i(...map.t(b.cx + b.ux * s, b.cz + b.uz * s)); if (map.viaduct[k]) under.push(k); }
    assert.ok(under.some((k) => map.zone[k] === ZN.PARK), `${name}: park ground under the viaduct`); // 위 상판이 차도라 판정 칸(roadClass)은 칠해지지만 밑은 공원
    assert.ok(under.every((k) => map.tile[k] !== T.WATER), `${name}: no water under the land viaduct`);
  }
});
