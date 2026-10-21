// ============================================================
//  차도 중심선 데이터 (순수 데이터 — DOM/three 없이 동작, node 에서 그대로 씀)
//  src/data/roads.json 의 모양: { version, source, tileHash, roads: [{ id, from, to, kind, lanes, halfWidth, points: [[x, z], ...] }] }
//   - from/to: 양 끝 점 이름 ("x,z"). 같은 이름이면 같은 교차점 (교차로·이어짐 판단에 씀)
//   - points: 세계 좌표 (칸 단위, 지도 가운데가 0) 의 꺾은선. 첫 점·끝 점은 앵커(교차점·출입구) 자리로 고정
//   - kind: local(2차선) · arterial(4차선 큰길) · narrow(1칸 길) · bridge(한강 다리) · skyway · portal
//   - halfWidth: 차도 반폭 (칸). 판정 칸(roadClass)을 칠할 때 쓰는 값과 같음 (roadPlan.HALF)
//   - caps: 'flat' 이면 양 끝을 반듯하게 자름 (다리·포털: 판정 칸이 앵커 줄에서 끊김). 없으면 둥근 끝 (다른 길과 이어지는 교차점)
//  처음에는 지금 칸 지도의 도로 계획(roadPlan 의 A* 경로)에서 뽑아 채움 (scripts/export-roads.mjs)
//  나중에 실제 서울 도로 선으로 바꿀 때는 이 파일만 바꾸면 그리는 모양이 바뀜
// ============================================================
import { NX, NZ, HX, HZ, T, RC } from './mapConst.js';
import { HALF } from './roadPlan.js';

export const ROAD_KINDS = ['local', 'arterial', 'narrow', 'bridge', 'skyway', 'portal'];
const NARROW_HALF = 0.5;
export const SIMPLIFY_EPS = 0.45; // 단순화 허용 오차 (칸): 판정 칸 띠에서 0.5칸 넘게 벗어나지 않게

// 판정 칸(roadClass)이 바뀌었는지 알아보는 지문 (FNV-1a)
export function tileHash(roadClass) {
  let h = 0x811c9dc5;
  for (let k = 0; k < roadClass.length; k++) { h ^= roadClass[k]; h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

// 점 p 에서 선분 ab 까지 거리 · 반듯한 끝(flat)이면 첫 선분 앞(u<0)·끝 선분 뒤(u>1)는 Infinity
export function capDist(px, pz, ax, az, bx, bz, cutA, cutB) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const u = l2 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  if ((cutA && u < 0) || (cutB && u > 1)) return Infinity;
  const c = Math.max(0, Math.min(1, u));
  return Math.hypot(px - ax - dx * c, pz - az - dz * c);
}
// 점 p 에서 선분 ab 까지 거리
export function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const u = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - ax - dx * u, pz - az - dz * u);
}

// Ramer–Douglas–Peucker: 첫 점·끝 점은 그대로, 사이 점은 eps 안에서 지움 (칸 계단·지그재그가 곧은 선이 됨)
export function simplify(pts, eps = SIMPLIFY_EPS) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(pts[i][0], pts[i][1], pts[a][0], pts[a][1], pts[b][0], pts[b][1]);
      if (d > best) { best = d; bi = i; }
    }
    if (best > eps) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const tx = (k) => k % NX, tz = (k) => (k / NX) | 0;
const round = (v) => Math.round(v * 1000) / 1000;

// 칸 무리에서 곧은 중심선 뽑기 (스카이웨이·포털): 칸 가운데들의 주축 방향으로 양 끝까지
//  rms: 칸 가운데가 그 선에서 벗어난 정도 (크면 곧은 띠가 아님 → 보고용)
export function lineFromTiles(tiles) {
  const n = tiles.length;
  let mx = 0, mz = 0;
  for (const k of tiles) { mx += tx(k) + 0.5; mz += tz(k) + 0.5; }
  mx /= n; mz /= n;
  let sxx = 0, szz = 0, sxz = 0;
  for (const k of tiles) { const dx = tx(k) + 0.5 - mx, dz = tz(k) + 0.5 - mz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), ux = Math.cos(ang), uz = Math.sin(ang);
  let lo = Infinity, hi = -Infinity, err = 0;
  for (const k of tiles) {
    const dx = tx(k) + 0.5 - mx, dz = tz(k) + 0.5 - mz, t = dx * ux + dz * uz, s = -dx * uz + dz * ux;
    lo = Math.min(lo, t); hi = Math.max(hi, t); err += s * s;
  }
  // 양 끝 칸의 바깥 모서리까지 (칸 가운데 + 반 칸)
  lo -= 0.5; hi += 0.5;
  return { points: [[mx + ux * lo, mz + uz * lo], [mx + ux * hi, mz + uz * hi]], rms: Math.sqrt(err / n) };
}

// 지금 칸 지도의 도로 계획(map.transport.roadEdges) → roads.json 내용
//  2·4차선: A* 경로들을 하나의 도로망으로 합쳐 교차점·앵커·차선 수가 바뀌는 점 사이를 한 도로로 (겹친 길은 한 번만), 그리고 단순화
//  한강 다리: 다리 가운데 줄(city.js 다리 곡면과 같은 x)을 따라 북쪽 진입로 끝 ~ 남쪽 진입로 끝
//  스카이웨이: 지도에 길을 칠할 때 쓴 꺾은선(seoulMap.SKYWAY) 그대로 · 포털: 칸 무리에서 뽑은 곧은 선
export function extractRoads(map, { skyway = null } = {}) {
  const plan = map.transport, roads = [], report = [];
  const toWorld = ([x, z]) => [round(x - HX), round(z - HZ)];
  const anchorOf = (id) => plan.anchors[id];
  const push = (kind, lanes, halfWidth, pts, caps) => {
    const points = pts.map(toWorld), key = ([x, z]) => `${x},${z}`;
    const road = { id: roads.length, from: key(points[0]), to: key(points[points.length - 1]), kind, lanes, halfWidth, points };
    if (caps) road.caps = caps;
    roads.push(road);
  };
  // 1) 2·4차선 A* 경로를 하나의 도로망으로 합침
  //  A* 가 깔린 길을 다시 쓰면서 여러 간선이 같은 길을 겹쳐 지나가므로, 칸 모서리 점 사이 걸음을 한 번씩만 남김
  //  걸음마다 지나가는 간선 중 가장 넓은 차선 수
  const node = (k) => tz(k) * (NX + 1) + tx(k) + 1 + (NX + 1); // 칸 모서리 점 (tx+1, tz+1) 의 번호
  const nx = (n) => n % (NX + 1), nz = (n) => (n / (NX + 1)) | 0;
  const adj = new Map(), stepCls = new Map(), anchorNode = new Set();
  const stepKey = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  for (const e of plan.roadEdges) {
    if (!e.path || e.narrow) continue;
    const ns = e.path.map(node);
    anchorNode.add(ns[0]); anchorNode.add(ns[ns.length - 1]);
    for (let i = 1; i < ns.length; i++) {
      const a = ns[i - 1], b = ns[i];
      if (a === b) continue;
      if (!adj.has(a)) adj.set(a, new Set());
      if (!adj.has(b)) adj.set(b, new Set());
      adj.get(a).add(b); adj.get(b).add(a);
      const k = stepKey(a, b);
      stepCls.set(k, Math.max(stepCls.get(k) || 0, e.class));
    }
  }
  // 2) 끊는 점: 교차점(이웃 수가 2 가 아님) · 앵커(출입구·역·다리 끝 등) · 차선 수가 바뀌는 점 → 사이를 한 도로로
  const clsAt = (a, b) => stepCls.get(stepKey(a, b));
  const isBreak = (n) => {
    const nb = adj.get(n);
    if (nb.size !== 2 || anchorNode.has(n)) return true;
    const [p, q] = [...nb];
    return clsAt(n, p) !== clsAt(n, q);
  };
  const used = new Set();
  const walk = (start, next) => {
    const chain = [start];
    let prev = start, cur = next;
    used.add(stepKey(start, next));
    while (true) {
      chain.push(cur);
      if (isBreak(cur)) break;
      const nb = [...adj.get(cur)].find((v) => v !== prev && !used.has(stepKey(cur, v)));
      if (nb === undefined) break;
      used.add(stepKey(cur, nb)); prev = cur; cur = nb;
      if (cur === start) { chain.push(cur); break; } // 끊는 점 없는 고리
    }
    return chain;
  };
  const chains = [];
  for (const n of adj.keys()) if (isBreak(n)) for (const v of adj.get(n)) if (!used.has(stepKey(n, v))) chains.push(walk(n, v));
  for (const n of adj.keys()) for (const v of adj.get(n)) if (!used.has(stepKey(n, v))) chains.push(walk(n, v)); // 남은 고리
  for (const ch of chains) {
    const cls = clsAt(ch[0], ch[1]);
    push(cls === RC.ARTERIAL ? 'arterial' : 'local', cls === RC.ARTERIAL ? 4 : 2, HALF[cls], simplify(ch.map((n) => [nx(n), nz(n)])));
  }
  // 3) 1칸 길·다리·스카이웨이·포털은 간선 하나씩
  for (const e of plan.roadEdges) {
    if (e.path && !e.narrow) continue;
    if (e.path) { push('narrow', 1, NARROW_HALF, simplify(e.path.map((k) => [tx(k) + 0.5, tz(k) + 0.5]))); continue; } // roadPlan.nodePoint(narrow)
    if (e.fixed === 'bridge') {
      const a = anchorOf(e.from), b = anchorOf(e.to);
      const info = (map.bridgeInfo || []).find((bi) => a.x >= bi.x0 - 0.5 && a.x <= bi.x1 + 0.5) || null;
      const cx = info ? (info.x0 + info.x1) / 2 + HX : tx(a.k) + 1;
      const za = Math.min(tz(a.k), tz(b.k)), zb = Math.max(tz(a.k), tz(b.k)) + 1;
      // 다리 칸 폭 그대로 (인도까지 판정 칸, city.js 다리 곡면과 같은 x·폭)
      push('bridge', 4, info ? (info.x1 - info.x0) / 2 : HALF[RC.ARTERIAL], [[cx, za], [cx, zb]], 'flat');
    } else if (e.fixed === 'skyway' && skyway) {
      push('skyway', 2, HALF[e.class], skyway.map(([x, z]) => [x + HX, z + HZ]));
    } else {
      const land = Array.from(e.tiles).filter((k) => map.tile[k] === T.ROAD);
      const { points, rms } = lineFromTiles(land.length ? land : Array.from(e.tiles));
      push(e.fixed || 'portal', 2, HALF[e.class], points, 'flat');
      report.push({ id: roads.length - 1, kind: e.fixed, tiles: e.tiles.length, rms: +rms.toFixed(3) });
    }
  }
  return { data: { version: 1, source: 'roadPlan', tileHash: tileHash(map.roadClass), roads }, report };
}

// 꺾은선 + 반폭 → 칸 가운데가 차도 안에 드는지 (판정 칸을 데이터에서 다시 칠할 때 쓰는 공식, roadPlan.rasterize 와 같음)
export function rasterizeRoad(road) {
  const hw = road.halfWidth, out = [];
  const pts = road.points.map(([x, z]) => [x + HX, z + HZ]);
  const segs = pts.length === 1 ? [[pts[0], pts[0]]] : pts.slice(1).map((p, i) => [pts[i], p]);
  const seen = new Set();
  for (const [[ax, az], [bx, bz]] of segs) {
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - hw - 1)), x1 = Math.min(NX - 1, Math.ceil(Math.max(ax, bx) + hw));
    const z0 = Math.max(0, Math.floor(Math.min(az, bz) - hw - 1)), z1 = Math.min(NZ - 1, Math.ceil(Math.max(az, bz) + hw));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const k = z * NX + x;
      if (!seen.has(k) && segDist(x + 0.5, z + 0.5, ax, az, bx, bz) <= hw + 1e-9) { seen.add(k); out.push(k); }
    }
  }
  return out;
}

// 칸 가운데마다 그린 차도 경계까지 거리 (칸, 차도 안쪽이 음수) — 도로 근처(반폭 + margin) 칸만 계산, 나머지는 Infinity
export function edgeDistanceAtTiles(roads, margin = 1.5) {
  const e = new Float32Array(NX * NZ).fill(Infinity);
  for (const road of roads) {
    const hw = road.halfWidth, pts = road.points.map(([x, z]) => [x + HX, z + HZ]);
    for (let i = 0; i < Math.max(1, pts.length - 1); i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[Math.min(i + 1, pts.length - 1)];
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - hw - margin)), x1 = Math.min(NX - 1, Math.ceil(Math.max(ax, bx) + hw + margin));
      const z0 = Math.max(0, Math.floor(Math.min(az, bz) - hw - margin)), z1 = Math.min(NZ - 1, Math.ceil(Math.max(az, bz) + hw + margin));
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const flat = road.caps === 'flat', last = Math.max(1, pts.length - 1) - 1;
        const d = capDist(x + 0.5, z + 0.5, ax, az, bx, bz, flat && i === 0, flat && i === last) - hw, k = z * NX + x;
        if (d < e[k]) e[k] = d;
      }
    }
  }
  return e;
}
