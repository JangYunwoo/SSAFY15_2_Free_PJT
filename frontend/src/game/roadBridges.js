// ============================================================
//  지천을 건너는 차도 다리 모양 (순수 데이터 — three 없이, node --test 로 검사)
//  - 지도에는 칸(bkind 2 · roadClass)으로만 있어서 칸대로 상판·난간을 그리면 곡선 차도와 어긋나 끊기고 차도 위로 튀어나옴
//  - 그린 차도 곡선(roads.json → smoothRoads)을 0.25칸마다 따라가며 가운데가 지천(물·작은 다리 칸) 위인 구간 = 건너는 자리
//  - 건너는 자리 앞뒤 CROSS_WIN 안에서 양쪽 차도 가장자리가 물 위인 구간 → 그쪽 난간 (가장자리를 따라 끊김 없이 한 줄)
//  - 상판 = 양쪽 난간 구간을 합친 길이 · 차도 폭 + 양옆 DECK_PAD (world.js 가 이 상판 위 차도 겉면을 물 위에서도 그림)
// ============================================================
import { T, WK } from './mapConst.js';
import { visibleTerrain } from './terrainSurface.js';
import { segDist } from './roadData.js';

export const ROAD_BRIDGE_STEP = 0.25, DECK_PAD = 0.22, RAIL_OUT = 0.12; // 따라가는 간격 · 상판이 차도 밖으로 나온 폭 · 난간 가운데가 차도 가장자리 밖으로
const CROSS_WIN = 12;   // 건너는 자리 앞뒤로 가장자리 물을 찾는 범위 (마디 · 3칸)
const RAIL_EXT = 2;     // 난간 끝을 둑 쪽으로 더 (마디 · 0.5칸) → 둑에 붙음
export const RAIL_JOIN_PAD = 0.3; // 접속 도로 바깥까지 기둥·갓돌 여유

// 다리 끝에 다른 길이 합류하면 난간·끝기둥이 차도를 가로막지 않도록 그 부분만 연다.
export function bridgeRailRuns(bridge, roads) {
  const others = roads.filter(r => r.id !== bridge.roadId);
  return bridge.sides.map((side,n) => {
    if (!side) return [];
    const off = (n ? 1 : -1) * (bridge.hw + RAIL_OUT);
    const point = i => { const p=bridge.pts[i]; return [p.x+p.nx*off,p.z+p.nz*off]; };
    const blocked = p => others.some(r => r.curve.some((q,j) => j>0 && segDist(...p,...r.curve[j-1],...q) <= r.halfWidth+RAIL_JOIN_PAD));
    const runs=[];let start=null;
    for(let i=side[0];i<side[1];i++){
      const a=point(i),b=point(i+1),open=!blocked(a)&&!blocked(b)&&!blocked([(a[0]+b[0])/2,(a[1]+b[1])/2]);
      if(open&&start===null)start=i;
      if(!open&&start!==null){if(i-start>=3)runs.push([start,i]);start=null;}
    }
    if(start!==null&&side[1]-start>=3)runs.push([start,side[1]]);
    return runs;
  });
}

// 곡선을 0.25칸 마디로 다시 뽑음: [{ x, z, nx, nz }] (n: 진행 방향 왼쪽 법선)
function resample(curve) {
  const out = [];
  for (let i = 0; i < curve.length - 1; i++) {
    const [ax, az] = curve[i], [bx, bz] = curve[i + 1], len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const n = Math.max(1, Math.round(len / ROAD_BRIDGE_STEP));
    for (let j = 0; j < n; j++) out.push([ax + ((bx - ax) * j) / n, az + ((bz - az) * j) / n]);
  }
  out.push(curve[curve.length - 1].slice());
  return out.map(([x, z], i) => {
    const [px, pz] = out[Math.max(0, i - 1)], [qx, qz] = out[Math.min(out.length - 1, i + 1)], d = Math.hypot(qx - px, qz - pz) || 1;
    return { x, z, nx: -(qz - pz) / d, nz: (qx - px) / d };
  });
}

// [{ road, hw, pts, deck: [i0, i1], sides: [[i0, i1] | null (왼쪽), …(오른쪽)] }] · deckAt(x, z): 상판 위인지
export function roadBridges(map, curves, land, stream) {
  const wet = (x, z) => {
    const [tx, tz] = map.t(x, z);
    if (!map.inb(tx, tz)) return false;
    const k = map.i(tx, tz), t = map.tile[k];
    return (t === T.WATER || (t === T.BRIDGE && map.bkind[k] === 2)) && map.wk[k] === WK.STREAM && !visibleTerrain(map, land, stream, x, z);
  };
  const out = [];
  for (const r of curves) {
    if (r.kind === 'bridge' || r.curve.length < 2) continue; // 한강 다리는 city.js 가 따로
    const hw = r.halfWidth, pts = resample(r.curve), N = pts.length;
    const cross = pts.map((p) => wet(p.x, p.z));
    const edge = (p, sg) => wet(p.x + p.nx * sg * (hw + RAIL_OUT), p.z + p.nz * sg * (hw + RAIL_OUT));
    let last = null;
    for (let i = 0; i < N; i++) {
      if (!cross[i]) continue;
      let j = i; while (j + 1 < N && cross[j + 1]) j++;
      const w0 = Math.max(0, i - CROSS_WIN), w1 = Math.min(N - 1, j + CROSS_WIN);
      const sides = [-1, 1].map((sg) => {
        let a = -1, b = -1;
        for (let q = w0; q <= w1; q++) if (edge(pts[q], sg)) { if (a < 0) a = q; b = q; }
        return a < 0 ? null : [Math.max(0, a - RAIL_EXT), Math.min(N - 1, b + RAIL_EXT)];
      });
      const lo = Math.min(i, ...sides.filter(Boolean).map((s) => s[0])), hi = Math.max(j, ...sides.filter(Boolean).map((s) => s[1]));
      if (last && lo <= last.deck[1] + 1) { // 앞 다리와 겹치면 하나로
        last.deck[1] = Math.max(last.deck[1], hi);
        last.sides = last.sides.map((s, n) => (!s ? sides[n] : !sides[n] ? s : [Math.min(s[0], sides[n][0]), Math.max(s[1], sides[n][1])]));
      } else out.push((last = { road: r.name, roadId: r.id, hw, pts, deck: [lo, hi], sides }));
      i = j;
    }
  }
  // 상판 위인지: 상판 마디 선분까지 거리 ≤ 차도 반폭 + DECK_PAD (묶음 상자로 먼저 거름)
  for (const b of out) {
    b.railRuns = bridgeRailRuns(b, curves);
    const s = b.pts.slice(b.deck[0], b.deck[1] + 1), R = b.hw + DECK_PAD;
    b.box = [Math.min(...s.map((p) => p.x)) - R, Math.max(...s.map((p) => p.x)) + R, Math.min(...s.map((p) => p.z)) - R, Math.max(...s.map((p) => p.z)) + R];
  }
  const deckAt = (x, z) => out.some((b) => {
    if (x < b.box[0] || x > b.box[1] || z < b.box[2] || z > b.box[3]) return false;
    const R = b.hw + DECK_PAD;
    for (let i = b.deck[0]; i < b.deck[1]; i++) {
      const p = b.pts[i], q = b.pts[i + 1], dx = q.x - p.x, dz = q.z - p.z, L2 = dx * dx + dz * dz || 1;
      const u = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / L2));
      if (Math.hypot(x - p.x - dx * u, z - p.z - dz * u) <= R) return true;
    }
    return false;
  });
  return { bridges: out, deckAt };
}
