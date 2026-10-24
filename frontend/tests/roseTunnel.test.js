import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, LANDMARKS, ZN } from '../src/game/seoulMap.js';
import { ROSE_TUNNEL as RT } from '../src/data/roseTunnel.js';
import { onRoseTunnel } from '../src/game/roseTunnelPlan.js';
import { GARDEN, tunnelArches, tunnelStats, tunnelDressing, TUNNEL_CLEAR } from '../src/game/roseGarden.js';
import { segDist } from '../src/game/roadData.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };

const map = new SeoulMap(), plan = map.roseTunnel;
const site = LANDMARKS.find((l) => l.id === 'rosepark'), door = [site.x + site.door[0], site.z + site.door[1]];
const hwa = LANDMARKS.find((l) => l.id === 'hwarangdae'), hwaDoor = [hwa.x + hwa.door[0], hwa.z + hwa.door[1]];
const lineDist = (x, z, pts) => Math.min(...pts.slice(1).map((b, i) => segDist(x, z, pts[i][0], pts[i][1], b[0], b[1])));

// 중랑천 동쪽 동부간선도로를 따라 약 5km (1칸 ≈ 100m) · 차도 바로 옆
test('the rose tunnel runs about 5 km along the east side of the Dongbu expressway', () => {
  assert.ok((plan.spine.length + plan.spur.length) * RT.step >= 45, `${plan.spine.length} + ${plan.spur.length} arches`);
  const lane = ROADS.roads.filter((r) => r.name === RT.road);
  for (const p of plan.spine) {
    const d = Math.min(...lane.map((r) => lineDist(p.x, p.z, r.points) - r.halfWidth));
    assert.ok(d > RT.half && d < RT.half + RT.gap + 2.2, `arch ${p.x.toFixed(1)},${p.z.toFixed(1)} is ${d.toFixed(2)} from the road edge`);
  }
});

// 장미공원 출입구(갈림목)를 가운데로 양쪽 같은 수 · 중간에 빈 곳 없음 (갈림목 세 자리만 아치 없이 돌길)
test('the tunnel is symmetric about the garden entrance with no gaps', () => {
  const ks = plan.spine.map((p) => p.k);
  assert.equal(Math.min(...ks), -Math.max(...ks));
  for (const p of plan.spine) assert.equal(p.open, Math.abs(p.k) >= 2, `k ${p.k}`);
  assert.ok(Math.abs(plan.junction.z - door[1]) < 1e-6, 'junction at the entrance');
  assert.deepEqual(plan.spine.map((p) => p.k), [...Array(ks.length)].map((_, i) => i - Math.max(...ks)));
});

// 다른 길은 터널에 닿지 않고, 부지와도 겹치지 않음 (T자 가지는 장미공원 출입구에서 멈춤)
test('no road or landmark site runs through an arch', () => {
  const others = ROADS.roads.filter((r) => r.name !== RT.road);
  for (const p of tunnelArches(plan)) {
    for (const r of others) assert.ok(lineDist(p.x, p.z, r.points) > r.halfWidth + RT.half, `${r.name} through arch ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
    for (const s of LANDMARKS) if (!s.inRiver && !s.island && s !== site) assert.ok(Math.abs(p.x - s.x) > s.hw + RT.half || Math.abs(p.z - s.z) > s.hd + RT.half, `${s.id} under arch`);
    assert.ok(p.x < site.x - site.hw, 'T branch stops at the garden entrance');
  }
});

// T자 가지 → 서쪽 출입구 · 장미공원·화랑대 철도공원엔 차도 연결로가 없음 (걸어서)
test('walks: T branch to the west entrance, a ring joining all four garden entrances, a stone path to Hwarangdae', () => {
  assert.ok(Math.abs(plan.spurLine.at(-1)[0] - door[0]) < 1e-6 && Math.abs(plan.spurLine[0][0] - plan.junction.x) < 1e-6, 'branch from junction to entrance');
  for (const n of ['rosepark', 'hwarangdae']) assert.ok(!ROADS.roads.some((r) => r.name === `연결로 (출입구 ${n})`), `no car connector to ${n}`);
  const ring = plan.walks.find((w) => w.name === 'ring'), loop = [...ring.pts, ring.pts[0]];
  const R = RT.walk.ring;
  for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { // 네 출입구 바로 밖이 둘레 돌길 위
    assert.ok(lineDist(site.x + dx * R, site.z + dz * R, loop) < 1e-6, `entrance ${dx},${dz}`);
    assert.ok(R - RT.walk.half <= GARDEN.half + 1e-6, 'ring touches the garden edge (no gap to the inside path)');
  }
  const link = plan.walks.find((w) => w.name === 'hwarangdae');
  assert.ok(Math.hypot(link.pts[0][0] - hwaDoor[0], link.pts[0][1] - hwaDoor[1]) < 0.5, 'reaches the Hwarangdae entrance');
  assert.ok(lineDist(...link.pts.at(-1), loop) < 1e-6, 'joins the ring');
  assert.ok(lineDist(...plan.spurLine.at(-1), loop) < RT.walk.half + 0.5, 'T branch meets the ring');
});

// 이 구간 동부간선도로는 편도 1차선(2차선)
test('the Dongbu expressway beside the tunnel is one lane each way', () => {
  const nb = RT.narrow;
  for (const r of ROADS.roads.filter((x) => x.name === RT.road)) {
    const inside = r.points.filter(([x, z]) => x > nb.x[0] + 1 && x < nb.x[1] - 1 && z > nb.z[0] + 1 && z < nb.z[1] - 1);
    if (inside.length) assert.equal(r.lanes, 2, `${r.name} #${r.id}`);
  }
});

// 터널·돌길 자리 잔디는 랜드마크 구역 (나무·꽃·길가 소품·가로등이 안 들어옴) · 차도 칸은 그대로
test('tunnel and walk ground is kept clear of trees and roadside props, roads untouched', () => {
  let n = 0, free = 0;
  map.each(plan.junction.x - 12, site.x + site.hw + 2, RT.z[0], RT.z[1], (k, x, z) => {
    if (!onRoseTunnel(plan, x, z, 0) || map.roadClass[k]) return;
    if (Math.abs(x - site.x) < site.hw && Math.abs(z - site.z) < site.hd) return;
    if (map.zone[k] === ZN.LANDMARK) n++; else free++;
  });
  assert.ok(n > 150, `${n} tunnel tiles`);
  assert.ok(free <= 2, `${free} tunnel tiles left open to props`);
  assert.ok(tunnelStats(plan).tris < 300000);
});

// 덩굴 터널: 아치 사이가 이어짐(지붕·옆면) · 장미는 위쪽에 많음 · 걷는 길(폭·머리 높이)은 비어 있음 · 삼각형 한도
test('vines join the arches, roses gather up high, and the walkway stays clear', () => {
  const D = tunnelDressing(plan), arches = tunnelArches(plan);
  const local = (it) => { let b = arches[0], d = Infinity; for (const a of arches) { const e = (it.x - a.x) ** 2 + (it.z - a.z) ** 2; if (e < d) { d = e; b = a; } } return { a: b, side: -(it.x - b.x) * b.tz + (it.z - b.z) * b.tx, along: (it.x - b.x) * b.tx + (it.z - b.z) * b.tz }; };
  const between = D.clumps.filter((k) => Math.abs(local(k).along) > RT.step * 0.25);
  assert.ok(between.length > arches.length * 3, `${between.length} vine clumps between arches`);
  assert.ok(between.some((k) => k.y > 1.8) && between.some((k) => k.y < 1.5), 'roof and side links');
  const flowers = [...D.roses, ...D.florets], hi = flowers.filter((r) => r.y > 1.3).length;
  assert.ok(hi > flowers.length * 0.6, `${hi}/${flowers.length} flowers up high`);
  for (const k of [...D.clumps.map((c) => ({ ...c, r: c.s * 0.9 })), ...flowers.map((f) => ({ ...f, r: f.s * 0.8 }))]) {
    const { side } = local(k);
    assert.ok(k.y - k.r >= TUNNEL_CLEAR.head - 1e-6 || Math.abs(side) - k.r >= TUNNEL_CLEAR.side - 1e-6, `vine in the walkway at ${k.x.toFixed(2)},${k.y.toFixed(2)},${k.z.toFixed(2)}`);
  }
  for (const t of D.strands) { const { side } = local(t); if (Math.abs(side) < TUNNEL_CLEAR.side) assert.ok(t.y - t.len >= TUNNEL_CLEAR.head, 'hanging vine above head height'); }
  assert.ok(D.petals.length >= arches.length, 'fallen petals');
  assert.ok(tunnelStats(plan).tris < 260000, `${tunnelStats(plan).tris} triangles`);
});
