// ============================================================
//  도로망 품질 판정 (순수 데이터 — node 에서 그대로 씀): roads.json 을 만들 때(roadSource)·검사 스크립트·테스트가 같은 기준을 씀
//   - 막다른 끝: 다른 길·강변도로 띠에 닿지 않는 길 끝 (의도된 종점은 뺌: 연결로의 출입구·역·다리 끝 쪽, 한강 다리, 출입구·역 출구 옆 끝)
//   - 되접힌 꼭짓점: 차선을 그리는 길에서 120° 넘게 꺾이는 꼭짓점 (교차로 밖에 차선 파편이 남음)
//   - 차선 없는 4차선 토막: 6칸(MIN_LANE_LEN) 미만이라 차선이 빠진 4차선 조각
//   - 보행 다리에 닿는 차도 끝: 차도가 아닌 작은 다리(나무 보행교) 옆에서 끝나는 길
// ============================================================
import { NX, NZ, HX, HZ, T, EX, ZN, WK } from './mapConst.js';

export const TERMINUS_R = 3;       // 출입구·역 출구에서 이 안의 끝은 의도된 종점
export const HAIRPIN_DEG = 120;
export const SHORT_FOUR = 6;       // roadNetwork.MIN_LANE_LEN 과 같음

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const roadLen = (pts) => { let L = 0; for (let i = 1; i < pts.length; i++) L += dist(pts[i], pts[i - 1]); return L; };
// 점 p 에서 꺾은선까지: 거리 d · 가장 가까운 점 q · 선분 i · 길을 따라 잰 거리 s
export function nearOnLine(p, pts) {
  let best = { d: Infinity }, acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz, l = Math.sqrt(l2) || 1;
    const u = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)) : 0, q = [a[0] + dx * u, a[1] + dz * u], d = dist(p, q);
    if (d < best.d) best = { d, q, i, s: acc + u * l };
    acc += l;
  }
  return best;
}
const tileK = (x, z) => { const tx = Math.floor(x + HX), tz = Math.floor(z + HZ); return tx < 0 || tz < 0 || tx >= NX || tz >= NZ ? -1 : tz * NX + tx; };
// 끝 바깥 방향(길 안쪽의 반대)으로 3칸 안에 무엇이 있어 끊겼는지
function whyEnded(map, p, inward) {
  for (let s = 0.5; s <= 3; s += 0.5) {
    const k = tileK(p[0] - inward[0] * s, p[1] - inward[1] * s);
    if (k < 0) return 'outside';
    const t = map.tile[k];
    if (t === T.WATER) return map.wk[k] === WK.STREAM ? 'stream' : 'sea';
    if (map.zone[k] === ZN.LANDMARK || map.zone[k] === ZN.PARK) return 'site';
    if (map.transport?.railReserve?.[k]) return 'rail';
  }
  return 'plain';
}
const inwardDir = (pts, first) => { const a = first ? pts[0] : pts.at(-1), b = first ? pts[1] : pts.at(-2), l = dist(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };

// 의도된 종점 자리: 랜드마크 출입구 · 역 출구
export const terminiOf = (map) => [...(map.doors || []).map((d) => [d.x, d.z]), ...(map.transport?.stationAnchors || []).map((s) => [s.exitX, s.exitZ])];

export function deadEnds(map, roads, termini = terminiOf(map)) {
  const out = [];
  const nearExpress = (p, r) => { for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) { const k = tileK(p[0] + dx, p[1] + dz); if (k >= 0 && map.express[k] !== EX.NONE) return true; } return false; };
  for (const r of roads) {
    if (r.kind === 'bridge') continue;
    for (const first of [true, false]) {
      if (r.kind === 'connector' && !first) continue; // 연결로 끝(출입구·역·다리 끝 쪽)
      const p = first ? r.points[0] : r.points.at(-1);
      if (roads.some((o) => o !== r && nearOnLine(p, o.points).d <= o.halfWidth + 0.3)) continue;
      if (nearExpress(p, Math.ceil(r.halfWidth) + 1)) continue;
      if (termini.some((t) => dist(t, p) <= TERMINUS_R)) continue;
      out.push({ road: r, first, p, why: whyEnded(map, p, inwardDir(r.points, first)) });
    }
  }
  return out;
}

export function hairpins(roads) {
  const out = [], lim = Math.cos((HAIRPIN_DEG * Math.PI) / 180);
  for (const r of roads) {
    if (r.kind === 'connector' || r.kind === 'bridge' || roadLen(r.points) < SHORT_FOUR) continue;
    for (let j = 1; j < r.points.length - 1; j++) {
      const a = r.points[j - 1], b = r.points[j], c = r.points[j + 1], u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
      if ((u[0] * v[0] + u[1] * v[1]) / ((Math.hypot(...u) * Math.hypot(...v)) || 1) < lim) out.push({ road: r, p: b });
    }
  }
  return out;
}

export const shortFourLane = (roads) => roads.filter((r) => r.kind !== 'bridge' && r.lanes >= 4 && roadLen(r.points) < SHORT_FOUR).map((r) => ({ road: r, p: r.points[r.points.length >> 1] }));

// 보행 다리(차도가 아닌 작은 다리)에 닿는 차도 끝 · roadClass 가 없으면(roads.json 을 만들 때) 모든 작은 다리를 보행 다리로 봄
export function endsAtFootbridge(map, roads) {
  const out = [];
  for (const r of roads) {
    if (r.kind === 'bridge') continue;
    for (const p of [r.points[0], r.points.at(-1)]) {
      const R = Math.ceil(r.halfWidth + 1);
      let hit = false;
      for (let dz = -R; dz <= R && !hit; dz++) for (let dx = -R; dx <= R; dx++) {
        const k = tileK(p[0] + dx, p[1] + dz);
        if (k < 0 || map.tile[k] !== T.BRIDGE || map.bkind[k] !== 2 || map.roadClass?.[k] || map.express[k] !== EX.NONE) continue;
        if (Math.hypot((k % NX) + 0.5 - HX - p[0], ((k / NX) | 0) + 0.5 - HZ - p[1]) <= r.halfWidth + 1) { hit = true; break; }
      }
      if (hit) out.push({ road: r, p });
    }
  }
  return out;
}
