import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GARDEN, gardenLayout, gardenStats, borderHedge, paved, bed, buildRoseGarden } from '../src/game/roseGarden.js';
import { BENCH_W, BENCH_SEAT_H, BENCH_SEATS } from '../src/game/props.js';
import * as THREE from 'three';
import { Merger } from '../src/game/city.js';
import { SeoulMap, LANDMARKS, T, EX } from '../src/game/seoulMap.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };

const L = gardenLayout();
const key = (x, z) => `${x.toFixed(3)},${z.toFixed(3)}`;

// 위에서 보면 좌우·상하 대칭: 모든 자리는 좌우·상하로 뒤집은 자리에도 같은 것이 있음 (장미는 색까지)
test('the rose garden is mirror-symmetric left-right and top-bottom', () => {
  for (const [name, list] of Object.entries(L)) {
    const at = new Map(list.map((p) => [key(p.x, p.z), p]));
    for (const p of list) for (const [sx, sz] of [[-1, 1], [1, -1]]) {
      const q = at.get(key(p.x * sx, p.z * sz));
      assert.ok(q, `${name} ${key(p.x, p.z)} has no mirror`);
      if (p.color) assert.equal(q.color, p.color, `${name} mirror color`);
    }
  }
  // 바깥 생울타리도 대칭 (네 변 가운데 출입구 틈)
  const hedge = new Set(borderHedge().map((p) => key(p.x, p.z)));
  for (const p of borderHedge()) assert.ok(Math.min(Math.abs(p.x), Math.abs(p.z)) >= GARDEN.gate, 'entrance gap'), assert.ok(hedge.has(key(-p.x, p.z)) && hedge.has(key(p.x, -p.z)), `border ${key(p.x, p.z)}`);
});

test('roses and edging hedges sit on lawn beds, benches on the paths face the fountain', () => {
  for (const r of L.roses) assert.ok(bed(r.x, r.z), `rose on path at ${key(r.x, r.z)}`);
  for (const h of L.hedges) assert.ok(bed(h.x, h.z), `hedge on path at ${key(h.x, h.z)}`);
  assert.ok(L.benches.length >= 4 && L.benches.length <= 8);
  for (const b of L.benches) {
    assert.ok(paved(b.x, b.z), 'bench stands on stone');
    const fx = Math.sin(b.ry), fz = Math.cos(b.ry), r = Math.hypot(b.x, b.z); // 앞(+z)이 가운데를 봄
    assert.ok(Math.abs(fx + b.x / r) < 1e-9 && Math.abs(fz + b.z / r) < 1e-9, `bench ${key(b.x, b.z)} faces the fountain`);
  }
  const colors = L.roses.map((r) => r.color), white = colors.filter((c) => c === '#fff3f5').length;
  assert.ok(white > 0 && white < colors.length * 0.2, `white roses ${white}/${colors.length}`);
  for (const p of [...L.roses, ...L.hedges, ...L.lamps, ...L.benches, ...borderHedge()]) assert.ok(Math.max(Math.abs(p.x), Math.abs(p.z)) <= GARDEN.half, 'inside the site');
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

// 장미가 많아도 렉이 없게: InstancedMesh 세 개 · 삼각형 합계 제한 (예전 장미 터널 하나가 약 40만 개)
test('instanced roses, hedges and stones stay within the triangle budget', () => {
  const s = gardenStats();
  // 벤치를 길가 벤치 규격(폭 1.7)으로 넓힌 벤치 자리만큼 덤불 520 → 492 · 분수 광장을 반지름 3 → 4.2 로 넓혀 안쪽 화단만큼 → 392
  assert.ok(s.counts.roses >= 800 && s.counts.bushes >= 380, `${s.counts.roses} roses · ${s.counts.bushes} bushes`);
  assert.ok(s.total < 800000, `${s.total} triangles`);
});

// 자리: 18×18칸 정사각형 · 화랑대 철도공원 남쪽 · 도로·선로·물·강변도로·다른 부지와 겹치지 않음 · 출입구는 서쪽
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
  assert.ok(site.door[0] < -site.hw, 'entrance on the west side (장미터널 T자 가지로 들어옴 · tests/roseTunnel.test.js)');
});

// 네 출입구 (각 변 가운데 · 사방 돌길과 일직선) · 바깥 생울타리는 막힘 (걷기·점프 모두 같은 충돌 판정)
//  공원 안 걸을 수 있는 곳은 전부 네 출입구에서 닿음 (화단·생울타리·분수·벤치·가로등 사이에 갇히는 곳 없음)
// 분수 둘레를 한 바퀴 걸어서 돌 수 있음: 분수와 광장 벤치 사이에 캐릭터(반지름 0.3 · world.canWalk) 둘이 나란히 지나갈 틈
test('you can walk all the way around the fountain, between it and the plaza benches', () => {
  const cols = [], ctx = {
    M: new Merger(), g: new THREE.Group(), l: { x: 0, z: 0 },
    world: { glowSpots: [], interactables: [], addCollider: (c) => cols.push(c) },
    col: (x0, x1, z0, z1) => cols.push({ type: 'r', x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1) }),
    colC: (x, z, r) => cols.push({ type: 'c', x, z, r }),
  };
  buildRoseGarden(ctx);
  for (const p of ctx.world.gardenLamps) cols.push({ type: 'c', x: p.x, z: p.z, r: 0.14 });
  const R = 0.3, blocked = (x, z) => cols.some((c) => !c.decor && (c.type === 'c' ? Math.hypot(x - c.x, z - c.z) < c.r + R
    : x > c.x0 - R && x < c.x1 + R && z > c.z0 - R && z < c.z1 + R));
  const fountain = GARDEN.basin + 0.2, inner = Math.min(...gardenLayout().benches.map((b) => Math.hypot(b.x, b.z))) - 0.4; // 분수 충돌체 · 광장 벤치 앞 끝
  assert.ok(inner - fountain >= 4 * R + 0.3, `gap ${(inner - fountain).toFixed(2)} between the fountain and the plaza benches`);
  const r = (fountain + inner) / 2;
  for (let k = 0; k < 360; k++) { const a = (k * Math.PI) / 180; assert.ok(!blocked(r * Math.cos(a), r * Math.sin(a)), `blocked at ${k}° on the ring around the fountain`); }
  for (let k = 0; k < 360; k += 5) { const a = (k * Math.PI) / 180; assert.ok(paved(r * Math.cos(a), r * Math.sin(a)), `ring paved at ${k}°`); }
});

test('four entrances in line with the cross paths, a solid border hedge, and nowhere to get stuck inside', () => {
  const cols = [], ctx = {
    M: new Merger(), g: new THREE.Group(), l: { x: 0, z: 0 },
    world: { glowSpots: [], addCollider: (c) => cols.push(c) },
    col: (x0, x1, z0, z1) => cols.push({ type: 'r', x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1) }),
    colC: (x, z, r) => cols.push({ type: 'c', x, z, r }),
  };
  buildRoseGarden(ctx);
  for (const p of ctx.world.gardenLamps) cols.push({ type: 'c', x: p.x, z: p.z, r: 0.14 }); // world.buildLamps 와 같은 기둥
  const R = 0.3, blocked = (x, z) => cols.some((c) => !c.decor && (c.type === 'c' ? Math.hypot(x - c.x, z - c.z) < c.r + R
    : x > c.x0 - R && x < c.x1 + R && z > c.z0 - R && z < c.z1 + R));
  for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    for (const t of [GARDEN.ring[1] + 0.1, GARDEN.half - 0.05]) assert.ok(paved(dx * t, dz * t), `entrance ${dx},${dz} is paved`);
    for (const u of [-GARDEN.cross + 0.3, 0, GARDEN.cross - 0.3]) assert.ok(!blocked(dx * GARDEN.hedge + dz * u, dz * GARDEN.hedge + dx * u), `entrance ${dx},${dz} open at ${u}`);
  }
  for (const u of [-6, -3, 3, 6]) for (const [x, z] of [[u, GARDEN.hedge], [u, -GARDEN.hedge], [GARDEN.hedge, u], [-GARDEN.hedge, u]]) assert.ok(blocked(x, z), `border hedge at ${x},${z} blocks`);
  // 0.2칸 격자: 네 출입구 바깥에서 출발해 걸어서 닿는 칸 = 부지 안 막히지 않은 칸 전부
  const S = 0.2, n = Math.round((2 * GARDEN.half) / S), at = (i, j) => [-GARDEN.half + (i + 0.5) * S, -GARDEN.half + (j + 0.5) * S];
  const open = (i, j) => i >= 0 && j >= 0 && i < n && j < n && !blocked(...at(i, j));
  const seen = new Set(), q = [];
  for (const [i, j] of [[0, n / 2], [n - 1, n / 2], [n / 2, 0], [n / 2, n - 1]]) if (open(i, j)) { seen.add(i * n + j); q.push([i, j]); }
  assert.equal(q.length, 4, 'all four entrances walkable');
  while (q.length) {
    const [i, j] = q.pop();
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (open(a, b) && !seen.has(a * n + b)) { seen.add(a * n + b); q.push([a, b]); }
  }
  const stuck = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (open(i, j) && !seen.has(i * n + j)) { const [x, z] = at(i, j); if (Math.max(Math.abs(x), Math.abs(z)) < GARDEN.hedge - 0.4) stuck.push(`${x.toFixed(1)},${z.toFixed(1)}`); }
  assert.deepEqual(stuck.slice(0, 5), [], `${stuck.length} walkable spots cannot be reached`);
});

// 정원 벤치 8개도 길가 벤치와 같은 규격으로 두 사람이 앉음 (가까이 가서 E · engine.sitOnBench)
//  앉는 자리 둘은 벤치 위 · 자리마다 일어서는 곳은 막히지 않은 돌길이고 거기서 E 가 뜸 (분수 광장 벤치는 앞이 분수라 양 끝 옆)
test('every garden bench seats two like the street benches; each seat stands up onto open paving within E range', () => {
  const cols = [], l = { x: 10, z: -5 }, ctx = {
    M: new Merger(), g: new THREE.Group(), l,
    world: { glowSpots: [], interactables: [], addCollider: (c) => cols.push(c) },
    col: (x0, x1, z0, z1) => cols.push({ type: 'r', x0: l.x + Math.min(x0, x1), x1: l.x + Math.max(x0, x1), z0: l.z + Math.min(z0, z1), z1: l.z + Math.max(z0, z1) }), // landmarks.js ctx.col 처럼 부지 자리만큼 옮김
    colC: (x, z, r) => cols.push({ type: 'c', x: x + l.x, z: z + l.z, r }),
  };
  buildRoseGarden(ctx);
  for (const p of ctx.world.gardenLamps) cols.push({ type: 'c', x: p.x, z: p.z, r: 0.14 }); // world.buildLamps 와 같은 기둥
  const spots = ctx.world.interactables.filter((it) => it.kind === 'bench'), L = gardenLayout();
  assert.equal(spots.length, L.benches.length);
  const R = 0.3, blockedBy = (x, z) => cols.some((c) => (c.type === 'c' ? Math.hypot(x - c.x, z - c.z) < c.r + R
    : x > c.x0 - R && x < c.x1 + R && z > c.z0 - R && z < c.z1 + R));
  spots.forEach((s, i) => {
    const b = L.benches[i], bx = l.x + b.x, bz = l.z + b.z;
    assert.equal(s.seatH, BENCH_SEAT_H, 'same seat height as the street bench');
    assert.equal(s.seats.length, BENCH_SEATS.length, 'two seats');
    s.seats.forEach(([sx, sz], k) => {
      assert.ok(Math.abs(Math.hypot(sx - bx, sz - bz) - Math.hypot(BENCH_SEATS[k], 0.03)) < 0.01, `bench ${i}: seat ${k} on the bench`);
      const [fx, fz] = s.fronts?.[k] ?? s.front;
      assert.ok(paved(fx - l.x, fz - l.z), `bench ${i} seat ${k}: stand-up spot is paved`);
      assert.ok(!blockedBy(fx, fz), `bench ${i} seat ${k}: stand-up spot is open`);
      assert.ok(Math.hypot(fx - s.x, fz - s.z) < s.r, `bench ${i} seat ${k}: E prompt shows from the stand-up spot`);
    });
    // 벤치 몸통(폭 BENCH_W)이 돌 위에 놓임 (화단 · 장미 위로 나오지 않음)
    const c = Math.cos(b.ry), sn = Math.sin(b.ry);
    for (const u of [-BENCH_W / 2, BENCH_W / 2]) for (const v of [0.12, -0.24]) assert.ok(paved(b.x + u * c + v * sn, b.z - u * sn + v * c), `bench ${i}: corner ${u},${v} on paving`);
  });
});
