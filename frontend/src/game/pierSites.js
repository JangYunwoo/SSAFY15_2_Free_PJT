// 선착장 자리 찾기 (순수 계산 — 장면 · 메시 없이 지도만 봄)
//  watertaxi.buildPiers 가 실제 선착장을 세울 때, scripts/bake-water-mask.mjs 가 서버용 선착장 좌표를 뽑을 때 같이 씀
import { T, WK, ZN, NX, NZ, HX, HZ, GU, W as wide, geo } from './seoulMap.js';
import { isNortheastSeaTile } from './gangwonNav.js';
import { isFarmSeaTile } from './farmIsland.js';

export const DOCK_LEN = 3;                  // 선착장이 물 쪽으로 나간 길이 (칸)
const BAND = Math.round(wide(9));           // 서울 밖 물(강서 앞 한강 하류)은 강서구 물가에서 이만큼까지만 다닐 수 있음
const GI = Object.fromEntries(GU.map((g, i) => [g.name, i]));

/** 선착장을 세울 수 있는 항로 물 칸인지: 한강 + 지천 + 강서 앞 물 띠 + 북동쪽 바다 + 농장섬 둘레 바다 */
export function pierRouteTiles(m) {
  const band = new Uint8Array(NX * NZ);
  const q = [];
  const dist = new Int16Array(NX * NZ).fill(-1);
  for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
    const k = m.i(tx, tz);
    if (m.wk[k] !== WK.OUT || tx - HX > wide(-66)) continue;
    const touch = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => m.inb(tx + dx, tz + dz) && (m.gu[m.i(tx + dx, tz + dz)] === GI['강서구'] || m.wk[m.i(tx + dx, tz + dz)] === WK.HAN));
    if (touch) { dist[k] = 0; q.push(k); }
  }
  for (let h = 0; h < q.length; h++) {
    const k = q[h]; band[k] = 1;
    if (dist[k] >= BAND) continue;
    const tx = k % NX, tz = (k / NX) | 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (!m.inb(tx + dx, tz + dz)) continue;
      const j = m.i(tx + dx, tz + dz);
      if (dist[j] < 0 && m.wk[j] === WK.OUT && tx + dx - HX <= wide(-66)) { dist[j] = dist[k] + 1; q.push(j); }
    }
  }
  return (k) => (m.tile[k] === T.WATER || m.tile[k] === T.BRIDGE) && (m.wk[k] === WK.HAN || m.wk[k] === WK.STREAM || band[k] === 1 || isNortheastSeaTile(m, k) || isFarmSeaTile(m, k));
}

/**
 * 선착장 P (target 또는 lon/lat · gu) 에서 가장 가까운 물가 땅 칸과 물 쪽 방향.
 * 그 구의 땅 + 물 쪽으로 DOCK_LEN+2 칸이 다 항로 물이고 다리에서 bridgeGap 칸 떨어진 곳. 없으면 null
 */
export function findPierSpot(m, P, routeK, canWalk = () => true) {
  const [cx, cz] = P.target ?? geo(P.lon, P.lat);
  const gi = GI[P.gu];
  let best = null;
  for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
    const x = tx + 0.5 - HX, z = tz + 0.5 - HZ, d = Math.hypot(x - cx, z - cz);
    if (d > wide(18) || (best && d >= best.d)) continue;
    const k = m.i(tx, tz);
    if (m.gu[k] !== gi || m.tile[k] === T.WATER || m.tile[k] === T.BRIDGE || m.zone[k] === ZN.LANDMARK) continue;
    if (!canWalk(x, z)) continue;
    for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      let ok = true;
      for (let i = 1; i <= DOCK_LEN + 2 && ok; i++) for (const side of [-1, 0, 1]) {
        const ax = tx + dx * i + (dz ? side : 0), az = tz + dz * i + (dx ? side : 0);
        if (!m.inb(ax, az) || !routeK(m.i(ax, az)) || m.tile[m.i(ax, az)] !== T.WATER) { ok = false; break; }
        const gap = P.bridgeGap ?? 2;
        for (let bz = -gap; bz <= gap && ok; bz++) for (let bx = -gap; bx <= gap; bx++) if (m.inb(ax + bx, az + bz) && m.tile[m.i(ax + bx, az + bz)] === T.BRIDGE) { ok = false; break; }
      }
      if (ok) { best = { d, x, z, dx, dz }; break; }
    }
  }
  return best;
}

/** 찾은 자리 → 선착장 점들 (watertaxi.buildPiers 와 같은 식): 서는 곳 · 배 대는 곳 · 뭍 */
export function pierPoints({ x, z, dx, dz }) {
  const ex = x + dx * (0.5 + DOCK_LEN), ez = z + dz * (0.5 + DOCK_LEN);
  return { stand: [ex - dx * 0.6, ez - dz * 0.6], boatAt: [ex + dx * 1.4, ez + dz * 1.4], land: [x, z], end: [ex, ez] };
}
