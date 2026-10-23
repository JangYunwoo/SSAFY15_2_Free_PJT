import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GARDEN, gardenLayout, gardenStats, borderHedge, paved, bed } from '../src/game/roseGarden.js';
import { SeoulMap, LANDMARKS, T, EX } from '../src/game/seoulMap.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };

const L = gardenLayout();
const key = (x, z) => `${x.toFixed(3)},${z.toFixed(3)}`;

// 위에서 보면 좌우·상하 대칭: 모든 자리는 좌우·상하로 뒤집은 자리에도 같은 것이 있음 (장미는 색까지) · 서쪽 입구만 하나
test('the rose garden is mirror-symmetric left-right and top-bottom', () => {
  for (const [name, list] of Object.entries(L)) {
    const at = new Map(list.map((p) => [key(p.x, p.z), p]));
    for (const p of list) for (const [sx, sz] of [[-1, 1], [1, -1]]) {
      if (name === 'slabs' && Math.abs(p.x) > GARDEN.ring[1]) continue; // 서쪽 입구 돌길 (입구는 하나)
      const q = at.get(key(p.x * sx, p.z * sz));
      assert.ok(q, `${name} ${key(p.x, p.z)} has no mirror`);
      if (p.color) assert.equal(q.color, p.color, `${name} mirror color`);
    }
  }
  // 바깥 생울타리는 서쪽 입구 틈만 빼고 대칭
  const hedge = new Set(borderHedge().map((p) => key(p.x, p.z)));
  for (const p of borderHedge()) if (Math.abs(p.z) >= GARDEN.gate) assert.ok(hedge.has(key(-p.x, p.z)) && hedge.has(key(p.x, -p.z)), `border ${key(p.x, p.z)}`);
});

test('roses and edging hedges sit on lawn beds, stones on the paths, benches face the fountain', () => {
  for (const r of L.roses) assert.ok(bed(r.x, r.z), `rose on path at ${key(r.x, r.z)}`);
  for (const h of L.hedges) assert.ok(bed(h.x, h.z), `hedge on path at ${key(h.x, h.z)}`);
  for (const s of L.slabs) assert.ok(paved(s.x, s.z), `stone off the path at ${key(s.x, s.z)}`);
  assert.ok(L.benches.length >= 4 && L.benches.length <= 8);
  for (const b of L.benches) {
    assert.ok(paved(b.x, b.z), 'bench stands on stone');
    const fx = Math.sin(b.ry), fz = Math.cos(b.ry), r = Math.hypot(b.x, b.z); // 앞(+z)이 가운데를 봄
    assert.ok(Math.abs(fx + b.x / r) < 1e-9 && Math.abs(fz + b.z / r) < 1e-9, `bench ${key(b.x, b.z)} faces the fountain`);
  }
  const colors = L.roses.map((r) => r.color), white = colors.filter((c) => c === '#fff3f5').length;
  assert.ok(white > 0 && white < colors.length * 0.2, `white roses ${white}/${colors.length}`);
  for (const p of [...L.roses, ...L.hedges, ...L.slabs, ...L.lamps, ...L.benches, ...borderHedge()]) assert.ok(Math.max(Math.abs(p.x), Math.abs(p.z)) <= GARDEN.half, 'inside the site');
});

// 서쪽 입구 → 둘레길 → 사방 돌길 → 분수 광장·벤치까지 돌길로 이어짐 (0.25칸 격자 너비 우선 탐색)
test('stone paths connect the west entrance to the fountain plaza and every bench', () => {
  const R = 0.25, id = (i, j) => `${i},${j}`, seen = new Set([id(Math.round(-8.9 / R), 0)]), q = [[Math.round(-8.9 / R), 0]];
  while (q.length) {
    const [i, j] = q.pop();
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (!seen.has(id(a, b)) && paved(a * R, b * R)) { seen.add(id(a, b)); q.push([a, b]); }
    }
  }
  for (const [x, z] of [[0, 2.5], [7.5, 7.5], [-7.5, -7.5], ...L.benches.map((b) => [b.x, b.z])]) assert.ok(seen.has(id(Math.round(x / R), Math.round(z / R))), `reach ${key(x, z)}`);
});

// 장미가 많아도 렉이 없게: InstancedMesh 몇 개 · 삼각형 합계 제한 (예전 장미 터널은 송이마다 약 1,400개였음)
test('instanced roses, hedges and stones stay within the triangle budget', () => {
  const s = gardenStats();
  assert.ok(s.counts.roses >= 700, `${s.counts.roses} roses`);
  assert.ok(s.total < 220000, `${s.total} triangles`);
});

// 자리: 18×18칸 정사각형 · 화랑대 철도공원 남쪽 · 도로·선로·물·강변도로·다른 부지와 겹치지 않음 · 서쪽 출입구 앞까지 연결로
test('the rose garden site is a large square south of Hwarangdae, clear of roads, rails, water and other sites', () => {
  const map = new SeoulMap(), site = LANDMARKS.find((l) => l.id === 'rosepark'), hwa = LANDMARKS.find((l) => l.id === 'hwarangdae');
  assert.deepEqual([site.hw, site.hd, site.scale], [GARDEN.half, GARDEN.half, 1]);
  assert.ok(hwa.z + hwa.hd < site.z - site.hd, 'Hwarangdae is north of the garden');
  const rail = new Set(map.transport.railTiles);
  map.each(site.x - site.hw, site.x + site.hw - 0.01, site.z - site.hd, site.z + site.hd - 0.01, (k, x, z) => {
    assert.equal(map.tile[k], T.GRASS, `lawn at ${x},${z}`);
    assert.ok(!map.roadClass[k] && map.express[k] === EX.NONE && !rail.has(k), `no road or rail at ${x},${z}`);
  });
  for (const o of LANDMARKS) {
    if (o === site || o.inRiver || o.island) continue;
    const gap = Math.max(Math.abs(o.x - site.x) - o.hw - site.hw, Math.abs(o.z - site.z) - o.hd - site.hd);
    assert.ok(gap >= 3, `${o.id} is ${gap} tiles from the garden`);
  }
  const door = [site.x + site.door[0], site.z + site.door[1]];
  assert.ok(site.door[0] < -site.hw, 'entrance on the west side (toward the Jungnangcheon bank road)');
  const conn = ROADS.roads.find((r) => r.name === '연결로 (출입구 rosepark)');
  assert.ok(conn && Math.hypot(conn.points.at(-1)[0] - door[0], conn.points.at(-1)[1] - door[1]) < 5, 'connector road reaches the entrance');
});
