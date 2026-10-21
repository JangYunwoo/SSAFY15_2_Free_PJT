// ============================================================
//  차도 중심선 데이터 (순수 데이터 — DOM/three 없이 동작, node 에서 그대로 씀)
//  src/data/roads.json 의 모양: { version, source, sourceHash, roads: [{ id, from, to, kind, name, lanes, halfWidth, points: [[x, z], ...] }] }
//   - from/to: 양 끝 점 이름 ("x,z"). 같은 이름이면 같은 교차점 (교차로·이어짐 판단에 씀)
//   - points: 세계 좌표 (칸 단위, 지도 가운데가 0) 의 꺾은선
//   - kind: expressway(도시고속도로 4차선) · arterial(다리 잇는 대로 4차선 구간) · local(2차선 간선) · bridge(한강 다리 상판)
//           skyway(북악스카이웨이) · link(끊긴 도로를 잇는 길) · connector(출입구·역 출구·다리 끝 연결로)
//   - real: link·connector 가 실제 하위 도로(OSM secondary·tertiary)를 따라가면 true, 인공 연결로면 false
//   - halfWidth: 차도 반폭 (칸, roadPlan.HALF) · caps: 'flat' 이면 양 끝을 반듯하게 자름 (다리)
//  실제 서울 도로 원본(shared/seoul-roads.src.json)에서 만듦 (roadSource.js · scripts/export-roads.mjs)
// ============================================================
import { NX, NZ, HX, HZ } from './mapConst.js';

export const ROAD_KINDS = ['expressway', 'arterial', 'local', 'bridge', 'skyway', 'link', 'connector'];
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
