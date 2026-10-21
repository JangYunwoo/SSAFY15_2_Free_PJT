// ============================================================
//  차도 중심선 데이터 (순수 데이터 — DOM/three 없이 동작, node 에서 그대로 씀)
//  src/data/roads.json 의 모양: { version, source, tileHash, roads: [{ id, from, to, kind, lanes, halfWidth, points: [[x, z], ...] }] }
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
//  A* 경로가 있는 간선: 경로 점(칸 모서리 = 2·4차선 중심선)을 단순화
//  한강 다리: 다리 가운데 줄(city.js 다리 곡면과 같은 x)을 따라 북쪽 진입로 끝 ~ 남쪽 진입로 끝
//  스카이웨이: 지도에 길을 칠할 때 쓴 꺾은선(seoulMap.SKYWAY) 그대로 · 포털: 칸 무리에서 뽑은 곧은 선
export function extractRoads(map, { skyway = null } = {}) {
  const plan = map.transport, roads = [], report = [];
  const toWorld = ([x, z]) => [round(x - HX), round(z - HZ)];
  const anchorOf = (id) => plan.anchors[id];
  for (const e of plan.roadEdges) {
    const lanes = e.narrow ? 1 : e.class === RC.ARTERIAL ? 4 : 2;
    let halfWidth = e.narrow ? NARROW_HALF : HALF[e.class];
    let kind = e.narrow ? 'narrow' : e.class === RC.ARTERIAL ? 'arterial' : 'local', pts;
    if (e.path) {
      const o = e.narrow ? 0.5 : 1; // roadPlan.nodePoint 와 같은 자리
      pts = simplify(e.path.map((k) => [tx(k) + o, tz(k) + o]));
    } else if (e.fixed === 'bridge') {
      kind = 'bridge';
      const a = anchorOf(e.from), b = anchorOf(e.to);
      const info = (map.bridgeInfo || []).find((bi) => a.x >= bi.x0 - 0.5 && a.x <= bi.x1 + 0.5) || null;
      const cx = info ? (info.x0 + info.x1) / 2 + HX : tx(a.k) + 1;
      const za = Math.min(tz(a.k), tz(b.k)), zb = Math.max(tz(a.k), tz(b.k)) + 1;
      pts = [[cx, za], [cx, zb]];
      halfWidth = info ? (info.x1 - info.x0) / 2 : halfWidth; // 다리 칸 폭 그대로 (인도까지 판정 칸, city.js 다리 곡면과 같은 폭)
    } else if (e.fixed === 'skyway' && skyway) {
      kind = 'skyway';
      pts = skyway.map(([x, z]) => [x + HX, z + HZ]);
    } else {
      kind = e.fixed; // portal (또는 꺾은선이 없는 skyway)
      const land = Array.from(e.tiles).filter((k) => map.tile[k] === T.ROAD);
      const { points, rms } = lineFromTiles(land.length ? land : Array.from(e.tiles));
      pts = points;
      report.push({ id: e.id, kind, tiles: e.tiles.length, rms: +rms.toFixed(3) });
    }
    const road = { id: e.id, from: e.from, to: e.to, kind, lanes, halfWidth, points: pts.map(toWorld) };
    if (kind === 'bridge' || kind === 'portal') road.caps = 'flat';
    roads.push(road);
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
