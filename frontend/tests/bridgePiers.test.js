import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T } from '../src/game/seoulMap.js';
import { bridgePierRows, pierColumns, deckHeight, PIER_CLEAR, PIER_BANK_GAP, PIER_R, PIER_ROWS_MIN, PIER_ROWS_MAX } from '../src/game/bridgePiers.js';
import { railSupports } from '../src/game/railPlan.js';
import { pierHit, sailStep } from '../src/game/boatSail.js';
import { boatWater } from '../src/game/gangwonNav.js';

// 한강 다리 교각: 다리마다 줄 몇 개만 · 줄 사이 빈 물 8칸 이상 · 강가에서 4칸 이상 · 철교도 같은 규칙 · 수상택시는 기둥에 막히되 미끄러져 빠져나감
const map = new SeoulMap();
const rows = bridgePierRows(map);
const rail = railSupports(map.transport.railSamples, rows).pillars;
const piers = [...rows.flatMap(pierColumns), ...rail.map((p) => ({ x: p.x, z: p.z, r: p.r ?? 0.3 }))]; // 게임의 world.bridgePiers 와 같은 자리
const nav = (x, z) => boatWater(map, x, z);
const CLEARANCE = 1.45; // watertaxi.js: 상판이 이보다 낮으면 배가 잠기듯 지나감

test('every Han bridge has 2–4 pier rows with at least 8 tiles of open water between rows and 4 from each bank', () => {
  assert.equal(rows.length, 6);
  for (const r of rows) {
    assert.ok(r.water, `${r.name}: no river under the deck`);
    assert.ok(r.rows.length >= PIER_ROWS_MIN && r.rows.length <= PIER_ROWS_MAX, `${r.name}: ${r.rows.length} rows`);
    const edges = [r.water[0], ...r.rows, r.water[1]];
    for (let i = 1; i < edges.length; i++) {
      const open = edges[i] - edges[i - 1] - (i === 1 || i === edges.length - 1 ? PIER_R : 2 * PIER_R);
      assert.ok(open >= (i === 1 || i === edges.length - 1 ? PIER_BANK_GAP : PIER_CLEAR), `${r.name}: gap ${i} is ${open.toFixed(2)}`);
    }
    for (const z of r.rows) assert.ok(deckHeight(r.z0, r.z1, z) > 1.0, `${r.name}: row at ${z.toFixed(1)} under the ramp`);
  }
});

test('a water taxi can run straight east–west through every gap, under a deck high enough not to duck', () => {
  for (const r of rows) {
    const edges = [r.water[0], ...r.rows, r.water[1]];
    for (let i = 1; i < edges.length; i++) {
      const z = (edges[i - 1] + edges[i]) / 2;
      assert.ok(deckHeight(r.z0, r.z1, z) >= CLEARANCE, `${r.name}: deck too low over gap ${i}`);
      for (let x = r.x0 - 3; x <= r.x1 + 3; x += 0.25) for (const heading of [Math.PI / 2, -Math.PI / 2]) {
        assert.equal(pierHit(piers, x, z, heading), null, `${r.name}: pier in gap ${i} at ${x}`);
      }
    }
  }
});

test('rail bridge piers over the Han follow the same rule: thick single piers, 8+ tiles of water apart, 4+ from the bank', () => {
  const han = rail.filter((p) => p.han);
  assert.ok(han.length >= 2, `${han.length} rail piers on the Han`);
  const land = (x, z) => { const [tx, tz] = map.t(x, z); return !map.inb(tx, tz) || (map.tile[map.i(tx, tz)] !== T.WATER && map.tile[map.i(tx, tz)] !== T.BRIDGE); };
  for (const p of han) {
    assert.equal(p.r, PIER_R);
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      assert.ok(!land(p.x + Math.cos(ang) * (PIER_BANK_GAP + PIER_R), p.z + Math.sin(ang) * (PIER_BANK_GAP + PIER_R)), `rail pier at ${p.x.toFixed(1)},${p.z.toFixed(1)} too close to the bank`);
    }
    for (const q of han) if (q !== p) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) - 2 * PIER_R >= PIER_CLEAR, 'rail piers too close');
  }
  assert.ok(rail.filter((p) => !p.han).every((p) => !nav(p.x, p.z) || map.tile[map.i(...map.t(p.x, p.z))] !== T.WATER || map.wk[map.i(...map.t(p.x, p.z))] !== 1), 'thin rail pillars stay off the Han');
});

// 실제로 몰아 봄: 다리 동·서쪽 8칸에서 출발해 줄 사이(틈 가운데)·기둥 정면·비스듬히 최고 속도로 3초
//  → 배 몸통이 기둥에 겹치지 않고, 기둥이 없을 때 건너가는 길이면 기둥이 있어도 건너감 (기둥에서 미끄러져 빠져나감)
test('driving the water taxi at the piers slides past them without overlapping or getting stuck', () => {
  const V = 12.75, dt = 1 / 30; // watertaxi.js MAX_V (8.5 × WORLD_SCALE 1.5) · 30fps
  const drive = (start, list, check) => { const b = { ...start }; for (let t = 0; t < 3; t += dt) { b.v = V; sailStep(nav, list, b, dt); if (check) assert.equal(pierHit(list, b.x, b.z, b.heading), null, `hull inside a pier at ${b.x.toFixed(2)},${b.z.toFixed(2)}`); } return b; };
  let runs = 0, hits = 0;
  for (const r of rows) {
    const edges = [r.water[0], ...r.rows, r.water[1]], targets = [...r.rows, ...edges.slice(1).map((z, i) => (edges[i] + z) / 2)];
    for (const zT of targets) for (const dz of [-0.6, 0, 0.6]) for (const dir of [1, -1]) for (const tilt of [0, 0.25, -0.25]) {
      const start = { x: dir > 0 ? r.x0 - 8 : r.x1 + 8, z: zT + dz, heading: Math.atan2(dir, 0) + tilt, v: V };
      if (!nav(start.x, start.z) || pierHit(piers, start.x, start.z, start.heading)) continue; // 출발 자리가 옆 트램 철교 기둥이면 뺌
      const crossed = (b) => (dir > 0 ? b.x > r.x1 + 1 : b.x < r.x0 - 1);
      if (!crossed(drive(start, [], false))) continue; // 기둥이 없어도 강가에 막히는 길은 뺌
      const b = drive(start, piers, true);
      assert.ok(crossed(b), `${r.name}: stuck at ${b.x.toFixed(1)},${b.z.toFixed(1)} (row ${zT.toFixed(1)}${dz >= 0 ? '+' : ''}${dz}, dir ${dir}, tilt ${tilt})`);
      runs++; if (r.rows.some((z) => Math.abs(start.z - z) < 1.2)) hits++;
    }
  }
  assert.ok(runs > 100 && hits > 30, `${runs} runs, ${hits} aimed at a pier row`);
});
