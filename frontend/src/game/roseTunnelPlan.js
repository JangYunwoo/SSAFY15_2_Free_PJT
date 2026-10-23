// 중랑 장미터널 자리 (순수 데이터 — node 에서 그대로 씀 · src/data/roseTunnel.js)
//  spine: 중랑천 동쪽 동부간선도로(가장 동쪽 차로) 차도 끝에서 gap 만큼 떨어진 줄을 따라 step 칸마다 아치 자리
//         다른 길(연결로 등)·랜드마크 부지에 닿는 아치는 비움 → 그 길이 터널을 가로질러 지나감
//  spur:  터널에서 장미공원 서쪽 출입구까지 동쪽으로 뻗는 T자 가지 (출입구 높이 z 에서)
//  각 자리: { x, z, tx, tz, open, pave } (tx, tz = 터널 방향 단위 벡터 · open = 아치를 세움 · pave = 바닥 돌길·터널 자리 (갈림목은 아치 없이 돌길만))
import { ROSE_TUNNEL as RT } from '../data/roseTunnel.js';
import { segDist } from './roadData.js';

const lineDist = (x, z, pts) => { let d = Infinity; for (let i = 1; i < pts.length; i++) d = Math.min(d, segDist(x, z, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1])); return d; };

// 이 높이(z)에서 동부간선도로 가장 동쪽 차로 중심 x · 반폭 · 진행 방향
function eastLane(roads, z) {
  let best = null;
  for (const r of roads) {
    if (r.name !== RT.road) continue;
    const P = r.points;
    for (let i = 1; i < P.length; i++) {
      const [ax, az] = P[i - 1], [bx, bz] = P[i];
      if (az === bz || (az - z) * (bz - z) > 0) continue;
      const u = (z - az) / (bz - az), x = ax + (bx - ax) * u;
      if (!best || x > best.x) best = { x, hw: r.halfWidth, dx: bx - ax, dz: bz - az };
    }
  }
  return best;
}

export function roseTunnelPlan(roads, sites, door) {
  // 1) 차도 끝에서 gap + half 만큼 동쪽으로 띄운 줄 (0.5칸마다) → 이동 평균으로 매끈하게
  const raw = [];
  for (let z = RT.z[0]; z <= RT.z[1] + 1e-6; z += 0.5) {
    const L = eastLane(roads, z);
    if (!L) continue;
    const n = Math.hypot(L.dx, L.dz), nx = Math.abs(L.dz / n), nz = (-L.dx / n) * Math.sign(L.dz / n || 1); // 동쪽(+x)을 향한 법선
    const off = L.hw + RT.gap + RT.half;
    raw.push([L.x + nx * off, z + nz * off]);
  }
  const smooth = raw.map((p, i) => { let x = 0, z = 0, c = 0; for (let d = -2; d <= 2; d++) { const q = raw[i + d]; if (q) { x += q[0]; z += q[1]; c++; } } return [x / c, z / c]; });
  // 2) step 칸마다 다시 찍기
  const along = (pts, step) => {
    const out = [];
    let s0 = 0, next = 0; // s0: 이 토막 시작까지 길이 · next: 다음 자리까지 길이
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az);
      for (; next <= s0 + L + 1e-9; next += step) { const u = (next - s0) / L; out.push({ x: ax + (bx - ax) * u, z: az + (bz - az) * u, tx: (bx - ax) / L, tz: (bz - az) / L }); }
      s0 += L;
    }
    return out;
  };
  // 3) 다른 길·부지에 닿는 아치는 비움 (기둥 양쪽 끝까지 clear 여유)
  const others = roads.filter((r) => r.name !== RT.road);
  const free = (p, pad = 0) => {
    const reach = RT.half + RT.clear + pad;
    if (others.some((r) => lineDist(p.x, p.z, r.points) < r.halfWidth + reach)) return false;
    return sites.every((s) => Math.abs(p.x - s.x) > s.hw + reach || Math.abs(p.z - s.z) > s.hd + reach);
  };
  const spine = along(smooth, RT.step).map((p) => { const open = free(p); return { ...p, open, pave: open }; });
  // 4) T자 가지: 출입구 높이에서 터널 줄 → 출입구 (가지 아치는 터널 줄에서 한 칸 띄워 시작)
  const j = spine.reduce((b, p, i) => (Math.abs(p.z - door[1]) < Math.abs(spine[b].z - door[1]) ? i : b), 0), root = spine[j];
  const spurPts = [[root.x, door[1]], [door[0], door[1]]];
  const spur = along(spurPts, RT.step).filter((p) => p.x > root.x + RT.half + 0.4).map((p) => ({ ...p, open: true, pave: true }));
  for (const p of spine) if (Math.abs(p.z - door[1]) < RT.half + 0.2 && free(p, -RT.half)) { p.open = false; p.pave = true; } // 갈림목: 아치 없이 틔우고 돌길만 (가지로 들어감)
  return { spine, spur, junction: root, spurLine: spurPts, line: smooth };
}

// 터널이 깔린 자리인지 (칸 중심 기준 · 터널 줄·가지에서 half + pad 안)
export function onRoseTunnel(plan, x, z, pad = 0.35) {
  const r = RT.half + pad;
  for (const list of [plan.spine.filter((p) => p.pave), plan.spur]) for (const p of list) if (Math.hypot(x - p.x, z - p.z) < RT.step / 2 + r) {
    const ax = x - p.x, az = z - p.z, along = ax * p.tx + az * p.tz, side = -ax * p.tz + az * p.tx;
    if (Math.abs(along) <= RT.step / 2 + 0.05 && Math.abs(side) <= r) return true;
  }
  return false;
}
