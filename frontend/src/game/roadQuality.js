// ============================================================
//  도로망 품질 판정 (순수 데이터 — node 에서 그대로 씀): roads.json 을 만들 때(roadSource)·검사 스크립트·테스트가 같은 기준을 씀
//   - 막다른 끝: 다른 길에 닿지 않는 길 끝 (옛 강변도로 띠는 화면에서 지워져 길로 치지 않음) (의도된 종점은 뺌: 연결로의 출입구·역·다리 끝 쪽, 한강 다리, 출입구·역 출구 옆 끝)
//   - 되접힌 꼭짓점: 차선을 그리는 길에서 120° 넘게 꺾이는 꼭짓점 (교차로 밖에 차선 파편이 남음)
//   - 차선 없는 4차선 토막: 6칸(MIN_LANE_LEN) 미만이라 차선이 빠진 4차선 조각
//   - 보행 다리에 닿는 차도 끝: 차도가 아닌 작은 다리(나무 보행교) 옆에서 끝나는 길
// ============================================================
import { segDist } from './roadData.js';
import { NX, NZ, HX, HZ, T, EX, ZN, WK } from './mapConst.js';
import { ROAD_PLAN_RESIDENCES as RESIDENCES, residenceDoor } from '../data/residences.js'; // 철거한 단독주택 자리도 도로 계획엔 그대로
import { FIXED_ROADS } from '../data/roadCuts.js';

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
// 의도된 종점: 랜드마크 출입구 · 역 출구 · 주거 건물 출입구 (src/data/residences.js)
export const terminiOf = (map) => [...(map.doors || []).map((d) => [d.x, d.z]), ...(map.transport?.stationAnchors || []).map((s) => [s.exitX, s.exitZ]), ...RESIDENCES.map((b) => { const p = residenceDoor(b); return [p.x, p.z]; }), ...FIXED_ROADS.map((r) => r.points.at(-1))]; // 직접 놓는 길 끝 (강변도로에 이어 붙기 전)

export function deadEnds(map, roads, termini = terminiOf(map)) {
  const out = [];
  for (const r of roads) {
    if (r.kind === 'bridge') continue;
    for (const first of [true, false]) {
      if (r.kind === 'connector' && !first) continue; // 연결로 끝(출입구·역·다리 끝 쪽)
      const p = first ? r.points[0] : r.points.at(-1);
      if (roads.some((o) => o !== r && nearOnLine(p, o.points).d <= o.halfWidth + 0.3)) continue;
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

// ---------- 교차로 무리 (roadSource.snapNodes 와 같은 묶기) ----------
//  도로 끝들을 묶는 거리: NODE_R 과 두 길 반폭 합 + 0.5 중 큰 값 · 무리 안 모든 끝이 서로 그 거리 안일 때만 한 무리
//  지나가는 길: 무리 가운데에서 NODE_R 안을 몸통(양 끝 1.5칸 밖)이 지나는 길 → T자
export const NODE_R = 3;
export const joinR = (a, b) => Math.max(NODE_R, a.halfWidth + b.halfWidth + 0.5);
//  이미 다른 길 몸통(양 끝 밖)에 정확히 붙은 끝(T자)은 묶지 않음 — 그 자리가 이미 교차점
//  한강 다리(폭 6칸·끝이 반듯한 상판·진입로)는 띠가 겹치는 거리(다리 반폭 + 그 길 반폭 + 0.3) 안의 끝도 다리에 붙은 것으로 봄
export const attachedT = (roads, r, p) => roads.some((o) => {
  if (o === r) return false;
  const d = nearOnLine(p, o.points).d;
  if (o.kind === 'bridge' && r.kind !== 'bridge') return d <= o.halfWidth + r.halfWidth + 0.3;
  return d < 0.05 && dist(p, o.points[0]) > 0.05 && dist(p, o.points.at(-1)) > 0.05;
});
export function endGroups(roads) {
  const ends = [];
  const at = (e) => (e.first ? e.r.points[0] : e.r.points.at(-1));
  roads.forEach((r) => { for (const first of [true, false]) { const e = { r, first }; if (!attachedT(roads, r, at(e))) ends.push(e); } });
  const pairs = [];
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) { const d = dist(at(ends[i]), at(ends[j])); if (ends[i].r !== ends[j].r && d <= joinR(ends[i].r, ends[j].r)) pairs.push([d, i, j]); }
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const gid = ends.map((_, i) => i), members = new Map(ends.map((_, i) => [i, [i]]));
  for (const [, i, j] of pairs) {
    const gi = gid[i], gj = gid[j]; if (gi === gj) continue;
    const A = members.get(gi), B = members.get(gj);
    if (!A.every((a) => B.every((b) => ends[a].r !== ends[b].r && dist(at(ends[a]), at(ends[b])) <= joinR(ends[a].r, ends[b].r)))) continue;
    for (const b of B) gid[b] = gi;
    A.push(...B); members.delete(gj);
  }
  return [...members.values()].map((ix) => ix.map((i) => ({ ...ends[i], p: at(ends[i]) })));
}
// 무리마다: 가운데 · 지나가는 길 · 한 점에서 만나는지 · 무리 크기(끝 + 지나가는 길)
export function junctionClusters(roads) {
  const out = [];
  for (const list of endGroups(roads)) {
    const mine = new Set(list.map((e) => e.r));
    const c = [list.reduce((a, e) => a + e.p[0], 0) / list.length, list.reduce((a, e) => a + e.p[1], 0) / list.length];
    const through = [];
    for (const o of roads) {
      if (mine.has(o)) continue;
      const n = nearOnLine(c, o.points);
      if (n.d > NODE_R || dist(n.q, o.points[0]) < 1.5 || dist(n.q, o.points.at(-1)) < 1.5) continue;
      through.push({ o, ...n });
    }
    if (list.length < 2 && !through.length) continue;
    // 한 점: 끝들이 모두 같은 점이고, 지나가는 길이 있으면 그 점이 그 길 중심선 위
    const node = list[0].p, spread = Math.max(...list.map((e) => dist(e.p, node)));
    const off = Math.max(spread, ...through.map((t) => nearOnLine(node, t.o.points).d));
    out.push({ c, node, list, through, misaligned: off > 0.05, count: list.length + through.length });
  }
  return out;
}
// 부풂: 무리 가운데 반경 R 안에서 두 길의 차도 띠가 거의 같은 방향(PARALLEL_DEG 안)으로 겹친 넓이 (칸²)
//  (교차는 겹쳐도 방향이 달라 안 셈 · 갈라지고 합쳐지는 곳에서 띠가 나란히 겹쳐 아스팔트가 부푼 곳)
export const BLOAT_R = 4, PARALLEL_DEG = 30, BLOAT_MAX = 1.5;
export function bloatAt(roads, c, R = BLOAT_R) {
  const near = roads.filter((r) => nearOnLine(c, r.points).d <= R + r.halfWidth);
  const lim = Math.cos((PARALLEL_DEG * Math.PI) / 180), step = 0.25;
  const core = Math.max(0, ...near.map((r) => r.halfWidth)) + 0.5; // 노드 둘레(이어지는 길의 둥근 끝이 겹치는 곳)는 뺌
  let area = 0;
  for (let z = c[1] - R; z <= c[1] + R; z += step) for (let x = c[0] - R; x <= c[0] + R; x += step) {
    const rr = Math.hypot(x - c[0], z - c[1]);
    if (rr > R || rr <= core) continue;
    if (near.some((r) => dist([x, z], r.points[0]) <= core || dist([x, z], r.points.at(-1)) <= core)) continue; // 옆 노드 둘레도 뺌
    const hits = [];
    for (const r of near) {
      const n = nearOnLine([x, z], r.points);
      if (n.d > r.halfWidth) continue;
      const a = r.points[n.i], b = r.points[n.i + 1], l = dist(a, b) || 1;
      hits.push([(b[0] - a[0]) / l, (b[1] - a[1]) / l]);
    }
    let par = false;
    for (let i = 0; i < hits.length && !par; i++) for (let j = i + 1; j < hits.length; j++) if (Math.abs(hits[i][0] * hits[j][0] + hits[i][1] * hits[j][1]) > lim) { par = true; break; }
    if (par) area += step * step;
  }
  return area;
}
// 물결: 꺾임 방향이 WAVE_SPAN 칸 안에서 두 번 넘게 뒤집힘 · 잇는 길 꺾임: 120° 넘게 꺾임 · 방향이 TURN_DEG 넘게 바뀌는 곳이 MAX_TURNS 번 넘음
export const WAVE_SPAN = 6, WAVE_MIN_DEG = 3, TURN_DEG = 20, MAX_TURNS = 3;
const turnDeg = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]]; return (Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / ((Math.hypot(...u) * Math.hypot(...v)) || 1)))) * 180) / Math.PI; };
export function wavy(roads) {
  const out = [];
  for (const r of roads) {
    if (r.kind === 'bridge') continue;
    const t = [];
    for (let i = 1; i < r.points.length - 1; i++) {
      const a = r.points[i - 1], b = r.points[i], c = r.points[i + 1], cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (turnDeg(a, b, c) >= WAVE_MIN_DEG) t.push({ s: Math.sign(cr), p: b }); // 반올림으로 생기는 미세한 꺾임은 무시
    }
    for (let i = 2; i < t.length; i++) if (t[i].s !== t[i - 1].s && t[i - 1].s !== t[i - 2].s && dist(t[i].p, t[i - 2].p) < WAVE_SPAN) { out.push({ road: r, p: t[i].p }); break; }
  }
  return out;
}
export function linkTurns(roads) {
  const sharp = [], zigzag = [];
  for (const r of roads) {
    if (r.kind !== 'link' && r.kind !== 'connector') continue;
    let turns = 0, worst = null;
    for (let i = 1; i < r.points.length - 1; i++) { const d = turnDeg(r.points[i - 1], r.points[i], r.points[i + 1]); if (d > TURN_DEG) turns++; if (d > HAIRPIN_DEG && !worst) worst = r.points[i]; }
    if (worst) sharp.push({ road: r, p: worst });
    if (turns > MAX_TURNS) zigzag.push({ road: r, p: r.points[r.points.length >> 1], turns });
  }
  return { sharp, zigzag };
}

// 한강 다리 옆구리에 붙은 길: 다리 도로 띠 옆 BRIDGE_SIDE 칸 안(끝에서 BRIDGE_JOIN 칸 안)에 끝나는데 다리 끝 노드가 아닌 길 끝
//  roadSource.joinBridgeEnds 가 끝 노드로 옮기므로 0이어야 함 (다리 끝은 끝에서 곧게 이어짐)
export function bridgeSideJoins(roads, side = 2.5, join = 6) {
  const out = [];
  for (const br of roads.filter((r) => r.kind === 'bridge')) {
    const [a, b] = [br.points[0], br.points.at(-1)];
    for (const r of roads) {
      if (r === br || r.kind === 'bridge') continue;
      for (const p of [r.points[0], r.points.at(-1)]) {
        if (r.kind === 'connector' && p === r.points.at(-1)) continue; // 연결로 끝 = 출입구·역 자리 (다리에 붙는 끝이 아님 · 천호대교 남단 옆 암사 출입구)
        const dE = Math.min(Math.hypot(p[0] - a[0], p[1] - a[1]), Math.hypot(p[0] - b[0], p[1] - b[1]));
        if (dE < 0.05 || dE > join) continue;
        if (segDist(p[0], p[1], a[0], a[1], b[0], b[1]) <= br.halfWidth + side) out.push({ road: r, p, bridge: br.name });
      }
    }
  }
  return out;
}
