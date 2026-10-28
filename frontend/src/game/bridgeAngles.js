// ============================================================
//  한강 다리 방향 계획 (순수 데이터 — three 없이, node --test 로 검사)
//  - 실제 방향: shared/seoul-han-bridges.src.json (OSM 양 끝 경위도) 를 geo() 로 섬 좌표에 옮긴 것
//  - 동글스울 한강은 넓히고 단순화해서 실제 각도를 그대로 쓰지 않음: 다리 자리 강둑에 직각인 방향에서 ±MAX_TILT 안으로,
//    그 안에서 실제 방향에 가장 가깝게
//  - 다리 가운데는 지금 자리 그대로 · 길이는 새 방향으로 강을 건너는 물 위 길이
//  기울기(tilt): 남북 일직선 0° · 남쪽 끝이 동쪽으로 가면 + (북서→남동 \) · 서쪽으로 가면 − (북동→남서 /)
// ============================================================
import { geo, T, WK } from './mapConst.js';
import SRC from '../../../shared/seoul-han-bridges.src.json' with { type: 'json' };

export const MAX_TILT = 15;      // 강둑 직각에서 이만큼(도)까지만 실제 방향 쪽으로
const BANK_RUN = 8;              // 이만큼 이어진 땅이면 강둑 (노들섬처럼 강 가운데 섬은 건너뜀)
const deg = (r) => (r * 180) / Math.PI, rad = (d) => (d * Math.PI) / 180;
export const tiltOf = (dx, dz) => deg(Math.atan2(dx, dz)); // (북 → 남 방향 벡터) 의 남북선 기준 기울기

// 강물(다리 칸 포함 · 다리는 물 위에 놓인 것)
const riverAt = (m, x, z) => { const [tx, tz] = m.t(x, z); if (!m.inb(tx, tz)) return false; const k = m.i(tx, tz); return (m.tile[k] === T.WATER && m.wk[k] === WK.HAN) || (m.tile[k] === T.BRIDGE && m.bkind[k] === 1); };
const landAt = (m, x, z) => { const [tx, tz] = m.t(x, z); return m.inb(tx, tz) && m.tile[m.i(tx, tz)] !== T.WATER && !(m.tile[m.i(tx, tz)] === T.BRIDGE && m.bkind[m.i(tx, tz)] === 1); };
// (x, z) 에서 (dx, dz) 쪽으로 강둑까지 거리 (BANK_RUN 칸 넘게 이어진 땅) · 못 찾으면 null
export function toBank(m, x, z, dx, dz, max = 80) {
  const step = 0.25;
  for (let d = 0; d < max; d += step) {
    if (!landAt(m, x + dx * d, z + dz * d)) continue;
    let run = 0; while (run < BANK_RUN && landAt(m, x + dx * (d + run), z + dz * (d + run))) run += step;
    if (run >= BANK_RUN) return d;
  }
  return null;
}
// 강둑 방향: 다리가 강둑에 닿는 자리 둘레 SHORE_R 칸 안의 물가 칸(강물과 붙은 땅)을 주성분으로 → 그 자리 강둑에 직각인 북 → 남 기울기
//  북·남 양쪽 끝에서 재서 평균 (강이 굽는 곳(잠실)도 다리가 닿는 자리 강둑 기준)
const SHORE_R = 7;
function shoreNormal(m, x, z) {
  const pts = [];
  for (let dz = -SHORE_R; dz <= SHORE_R; dz++) for (let dx = -SHORE_R; dx <= SHORE_R; dx++) {
    const px = Math.floor(x + dx) + 0.5, pz = Math.floor(z + dz) + 0.5;
    if (dx * dx + dz * dz > SHORE_R * SHORE_R || !landAt(m, px, pz)) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([ex, ez]) => riverAt(m, px + ex, pz + ez))) pts.push([px, pz]);
  }
  if (pts.length < 4) return null;
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, mz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  let sxx = 0, szz = 0, sxz = 0;
  for (const [px, pz] of pts) { sxx += (px - mx) ** 2; szz += (pz - mz) ** 2; sxz += (px - mx) * (pz - mz); }
  const a = 0.5 * Math.atan2(2 * sxz, sxx - szz); // 강둑 방향 (cos a, sin a) → 직각 (−sin a, cos a)
  let nx = -Math.sin(a), nz = Math.cos(a);
  if (nz < 0) { nx = -nx; nz = -nz; } // 북 → 남
  return tiltOf(nx, nz);
}
export function bankNormal(m, mid, dir) {
  const dn = toBank(m, mid[0], mid[1], -dir[0], -dir[1]), ds = toBank(m, mid[0], mid[1], dir[0], dir[1]);
  const n = dn === null ? null : shoreNormal(m, mid[0] - dir[0] * dn, mid[1] - dir[1] * dn), s = ds === null ? null : shoreNormal(m, mid[0] + dir[0] * ds, mid[1] + dir[1] * ds);
  return n === null ? s : s === null ? n : (n + s) / 2;
}

// 지금 다리: 도로 다리는 bridgeInfo · 철교는 2호선 선로의 한강 구간 (s.han)
function currentBridges(m) {
  const out = m.bridgeInfo.map((b) => ({ name: b.name, kind: 'road', a: b.north ?? [(b.x0 + b.x1) / 2, b.z0], b: b.south ?? [(b.x0 + b.x1) / 2, b.z1] })); // 기울어진 다리: 상판 북·남 끝 (예전 지도: 남북 칸 줄)
  const S = m.transport?.railSamples || [], runs = [];
  S.forEach((s, i) => { if (s.han && (!runs.length || runs.at(-1).i1 !== i - 1)) runs.push({ i0: i, i1: i }); else if (s.han) runs.at(-1).i1 = i; });
  for (const r of runs) {
    let [a, b] = [S[r.i0], S[r.i1]];
    if (a.z > b.z) [a, b] = [b, a];
    out.push({ name: a.x < 0 ? '당산철교' : '잠실철교', kind: 'rail', a: [a.x, a.z], b: [b.x, b.z] });
  }
  return out;
}

// 다리마다 계획: { name, kind, mid, now, real, normal, tilt, dir, before, after, ends }
export function planBridgeAngles(m) {
  return currentBridges(m).map((c) => {
    const src = SRC.bridges.find((s) => s.name === c.name);
    const mid = [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2];
    const now = tiltOf(c.b[0] - c.a[0], c.b[1] - c.a[1]);
    const [ax, az] = geo(...src.a), [bx, bz] = geo(...src.b), real = tiltOf(bx - ax, bz - az);
    // 강둑 직각: 지금 방향으로 닿는 강둑에서 재고, 정한 방향으로 한 번 더 재서 맞춤
    let normal = bankNormal(m, mid, [Math.sin(rad(now)), Math.cos(rad(now))]), tilt = normal + Math.max(-MAX_TILT, Math.min(MAX_TILT, real - normal));
    normal = bankNormal(m, mid, [Math.sin(rad(tilt)), Math.cos(rad(tilt))]) ?? normal; tilt = normal + Math.max(-MAX_TILT, Math.min(MAX_TILT, real - normal));
    const dir = [Math.sin(rad(tilt)), Math.cos(rad(tilt))];
    const dn = toBank(m, mid[0], mid[1], -dir[0], -dir[1]), ds = toBank(m, mid[0], mid[1], dir[0], dir[1]);
    const ends = [[mid[0] - dir[0] * dn, mid[1] - dir[1] * dn], [mid[0] + dir[0] * ds, mid[1] + dir[1] * ds]];
    return { name: c.name, kind: c.kind, mid, now, real, normal, tilt, dir, before: Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]), after: dn + ds, ends, nowEnds: [c.a, c.b] };
  });
}
