import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, T } from '../src/game/seoulMap.js';
import { bridgePierRows, pierColumns, deckHeight, deckPoint, acrossOf, pierRowsMin, PIER_CLEAR, PIER_BANK_GAP, PIER_R, PIER_ROWS_MAX } from '../src/game/bridgePiers.js';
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

test('every Han bridge has 2–4 pier rows (1 on a short one) with at least 8 tiles of open water between rows and 4 from each bank', () => {
  assert.equal(rows.length, 8); // 양화·마포·한강·반포·성수·잠실 + 가양·천호
  for (const r of rows) {
    assert.ok(r.water, `${r.name}: no river under the deck`);
    assert.ok(r.rows.length >= pierRowsMin(r.water[1] - r.water[0]) && r.rows.length <= PIER_ROWS_MAX, `${r.name}: ${r.rows.length} rows`); // 짧은 다리(천호대교)는 1줄
    const edges = [r.water[0], ...r.rows, r.water[1]];
    for (let i = 1; i < edges.length; i++) {
      const open = edges[i] - edges[i - 1] - (i === 1 || i === edges.length - 1 ? PIER_R : 2 * PIER_R);
      assert.ok(open >= (i === 1 || i === edges.length - 1 ? PIER_BANK_GAP : PIER_CLEAR), `${r.name}: gap ${i} is ${open.toFixed(2)}`);
    }
    for (const sr of r.rows) assert.ok(deckHeight(r.s0, r.s1, sr) > 1.0, `${r.name}: row at ${sr.toFixed(1)} under the ramp`);
  }
});

// 다리 틀 (bridgePiers.js): s = 길이 방향, a = 옆 방향 · 배는 다리를 옆으로(±v) 가로질러 줄 사이를 지나감 (기울어진 다리도)
const across = (r) => Math.atan2(r.vx, r.vz);
test('a water taxi can run straight across every bridge through every gap, under a deck high enough not to duck', () => {
  for (const r of rows) {
    const edges = [r.water[0], ...r.rows, r.water[1]];
    for (let i = 1; i < edges.length; i++) {
      const sg = (edges[i - 1] + edges[i]) / 2;
      assert.ok(deckHeight(r.s0, r.s1, sg) >= CLEARANCE, `${r.name}: deck too low over gap ${i}`);
      for (let a = -r.hw - 3; a <= r.hw + 3; a += 0.25) for (const heading of [across(r), across(r) + Math.PI]) {
        const [x, z] = deckPoint(r, sg, a);
        assert.equal(pierHit(piers, x, z, heading), null, `${r.name}: pier in gap ${i} at ${x.toFixed(2)},${z.toFixed(2)}`);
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

// 실제로 몰아 봄: 다리 양옆 8칸에서 출발해 다리를 가로질러 줄 사이(틈 가운데)·기둥 정면·비스듬히 최고 속도로 3초
//  → 배 몸통이 기둥에 겹치지 않고, 기둥이 없을 때 건너가는 길이면 기둥이 있어도 건너감 (기둥에서 미끄러져 빠져나감)
test('driving the water taxi at the piers slides past them without overlapping or getting stuck', () => {
  const V = 12.75, dt = 1 / 30; // watertaxi.js MAX_V (8.5 × WORLD_SCALE 1.5) · 30fps
  const drive = (start, list, check) => { const b = { ...start }; for (let t = 0; t < 3; t += dt) { b.v = V; sailStep(nav, list, b, dt); if (check) assert.equal(pierHit(list, b.x, b.z, b.heading), null, `hull inside a pier at ${b.x.toFixed(2)},${b.z.toFixed(2)}`); } return b; };
  let runs = 0, hits = 0;
  for (const r of rows) {
    const edges = [r.water[0], ...r.rows, r.water[1]], targets = [...r.rows, ...edges.slice(1).map((s, i) => (edges[i] + s) / 2)];
    for (const sT of targets) for (const ds of [-0.6, 0, 0.6]) for (const dir of [1, -1]) for (const tilt of [0, 0.25, -0.25]) {
      const [x, z] = deckPoint(r, sT + ds, -dir * (r.hw + 8)), start = { x, z, heading: across(r) + (dir > 0 ? 0 : Math.PI) + tilt, v: V };
      if (!nav(start.x, start.z) || pierHit(piers, start.x, start.z, start.heading)) continue; // 출발 자리가 옆 트램 철교 기둥이면 뺌
      const crossed = (b) => dir * acrossOf(r, b.x, b.z) > r.hw + 1;
      if (!crossed(drive(start, [], false))) continue; // 기둥이 없어도 강가에 막히는 길은 뺌
      const b = drive(start, piers, true);
      assert.ok(crossed(b), `${r.name}: stuck at ${b.x.toFixed(1)},${b.z.toFixed(1)} (row ${sT.toFixed(1)}${ds >= 0 ? '+' : ''}${ds}, dir ${dir}, tilt ${tilt})`);
      runs++; if (r.rows.some((sr) => Math.abs(sT + ds - sr) < 1.2)) hits++;
    }
  }
  assert.ok(runs > 100 && hits > 30, `${runs} runs, ${hits} aimed at a pier row`);
});
