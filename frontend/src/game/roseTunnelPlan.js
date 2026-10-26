// 중랑 장미터널 자리 (순수 데이터 — node 에서 그대로 씀 · src/data/roseTunnel.js)
//  spine: 중랑천 동쪽 동부간선도로(가장 동쪽 차로) 차도 끝에서 gap 만큼 떨어진 줄 · 장미공원 서쪽 출입구 높이(갈림목)에서 양쪽으로 step 칸마다 같은 수의 아치
//         (한쪽이라도 다른 길·부지에 닿으면 거기서 양쪽 다 멈춤 → 출입구를 가운데로 좌우 대칭 · 중간에 끊긴 곳 없음)
//  spur:  갈림목에서 장미공원 서쪽 출입구까지 동쪽으로 뻗는 T자 가지
//  walks: 공원 밖 둘레 돌길(네 출입구를 이음) + 화랑대 철도공원 출입구까지 돌길 (막다른 곳 없음)
//  각 자리: { x, z, tx, tz, open, pave } (tx, tz = 터널 방향 단위 벡터 · open = 아치를 세움 · pave = 바닥 돌길 (갈림목은 아치 없이 돌길만))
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

// 꺾은선 위 길이 s 자리 (x, z, 진행 방향)
function pointAt(pts, cum, s) {
  let i = 1;
  while (i < pts.length - 1 && cum[i] < s) i++;
  const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = cum[i] - cum[i - 1], u = (s - cum[i - 1]) / L;
  return { x: ax + (bx - ax) * u, z: az + (bz - az) * u, tx: (bx - ax) / L, tz: (bz - az) / L };
}

export function roseTunnelPlan(roads, sites, door) {
  // 1) 차도 끝에서 gap + half 만큼 동쪽으로 띄운 줄 (0.5칸마다) → 이동 평균으로 매끈하게
  const raw = [], laneX = [];
  for (let z = RT.z[0]; z <= RT.z[1] + 1e-6; z += 0.5) {
    const L = eastLane(roads, z);
    if (!L) continue;
    const n = Math.hypot(L.dx, L.dz), nx = Math.abs(L.dz / n), nz = (-L.dx / n) * Math.sign(L.dz / n || 1); // 동쪽(+x)을 향한 법선
    const off = L.hw + RT.gap + RT.half;
    raw.push([L.x + nx * off, z + nz * off]); laneX.push(L.x);
  }
  // 서쪽에서 동부간선도로에 붙는 길(북부간선도로 끝 등): 교차로 포장이 동쪽으로 불룩하면 그 둘레만큼 더 동쪽으로 비킴 → 앞뒤 4칸에 걸쳐 부드럽게
  const joins = roads.filter((r) => r.name !== RT.road && r.points.some(([x, z]) => raw.some((p, i) => Math.abs(p[1] - z) < 1 && x <= laneX[i] + 0.2 && x > laneX[i] - 3)));
  const need = raw.map(([x0, z]) => { let x = x0; for (let t = 0; t < 40 && joins.some((r) => lineDist(x, z, r.points) < r.halfWidth + RT.half + RT.clear + 0.05); t++) x += 0.1; return x; });
  const avg = (xs, i) => { let s = 0, c = 0; for (let d = -8; d <= 8; d++) if (xs[i + d] !== undefined) { s += xs[i + d]; c++; } return s / c; };
  const lift = need.map((x, i) => Math.max(x, avg(need, i))), xs = lift.map((x, i) => Math.max(need[i], avg(lift, i)));
  const line = raw.map(([, z], i) => [xs[i], z]).map((p, i, a) => { let z = 0, c = 0; for (let d = -2; d <= 2; d++) if (a[i + d]) { z += a[i + d][1]; c++; } return [p[0], z / c]; });
  const cum = [0]; for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  // 2) 다른 길·부지에 닿는지 (기둥 양쪽 끝까지 clear 여유)
  const others = roads.filter((r) => r.name !== RT.road);
  const free = (p, pad = 0) => {
    const reach = RT.half + RT.clear + pad;
    if (others.some((r) => lineDist(p.x, p.z, r.points) < r.halfWidth + reach)) return false;
    return sites.every((s) => Math.abs(p.x - s.x) > s.hw + reach || Math.abs(p.z - s.z) > s.hd + reach);
  };
  // 3) 갈림목 = 줄에서 출입구 높이 · 양쪽으로 k 번째 아치를 둘 다 놓을 수 있는 데까지 (k = ±1 은 갈림목 · 아치 없이 돌길)
  let sj = 0;
  for (let i = 1; i < line.length; i++) if ((line[i - 1][1] - door[1]) * (line[i][1] - door[1]) <= 0) { sj = cum[i - 1] + ((door[1] - line[i - 1][1]) / (line[i][1] - line[i - 1][1])) * (cum[i] - cum[i - 1]); break; }
  const junction = pointAt(line, cum, sj), spine = [];
  for (const k of [-1, 0, 1]) spine.push({ ...pointAt(line, cum, sj + k * RT.step), k, open: false, pave: true });
  for (let k = 2; ; k++) {
    const sn = sj - k * RT.step, ss = sj + k * RT.step;
    if (sn < 0 || ss > cum.at(-1) || k - 1 > (RT.maxPairs ?? Infinity)) break;
    const a = pointAt(line, cum, sn), b = pointAt(line, cum, ss);
    if (!free(a) || !free(b)) break;
    spine.unshift({ ...a, k: -k, open: true, pave: true }); spine.push({ ...b, k, open: true, pave: true });
  }
  // 4) T자 가지: 갈림목 → 출입구 (가지 아치는 터널 줄에서 한 칸 띄워 시작)
  const spurLine = [[junction.x, door[1]], [door[0], door[1]]], spurLen = door[0] - junction.x, spur = [];
  for (let d = RT.half + 0.4 + RT.step / 2; d <= spurLen + 1e-6; d += RT.step) spur.push({ x: junction.x + d, z: door[1], tx: 1, tz: 0, open: true, pave: true });
  // 5) 공원 밖 둘레 돌길 + 화랑대 철도공원 출입구까지 돌길
  const park = sites.find((s) => s.id === 'rosepark'), hwa = sites.find((s) => s.id === 'hwarangdae'), R = RT.walk.ring, walks = [];
  if (park) walks.push({ name: 'ring', closed: true, half: RT.walk.half, pts: [[park.x - R, park.z - R], [park.x + R, park.z - R], [park.x + R, park.z + R], [park.x - R, park.z + R]] });
  if (park && hwa?.door) { const hx = hwa.x + hwa.door[0], hz = hwa.z + hwa.door[1]; walks.push({ name: 'hwarangdae', half: RT.walk.half, pts: [[hx, hz - 0.3], [hx, park.z - R], [park.x - R, park.z - R]] }); }
  return { spine, spur, junction, spurLine, line, walks };
}

// 터널·돌길이 깔린 자리인지 (터널 줄·가지는 half + pad · 둘레 돌길은 그 반폭 + pad)
export function onRoseTunnel(plan, x, z, pad = 0.35) {
  const r = RT.half + pad;
  for (const list of [plan.spine.filter((p) => p.pave), plan.spur]) for (const p of list) if (Math.hypot(x - p.x, z - p.z) < RT.step / 2 + r) {
    const ax = x - p.x, az = z - p.z, along = ax * p.tx + az * p.tz, side = -ax * p.tz + az * p.tx;
    if (Math.abs(along) <= RT.step / 2 + 0.05 && Math.abs(side) <= r) return true;
  }
  for (const w of plan.walks || []) if (lineDist(x, z, w.closed ? [...w.pts, w.pts[0]] : w.pts) <= w.half + pad) return true;
  return false;
}
