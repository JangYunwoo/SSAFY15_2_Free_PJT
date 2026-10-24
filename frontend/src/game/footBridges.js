// ============================================================
//  보행 다리 모양 (지천·노들섬 나무 다리 · 순수 데이터 — three 없이, node --test 로 검사)
//  - 지도에는 칸(bkind 2)으로만 있어서 칸대로 그리면 비스듬한 다리가 계단꼴(지그재그)로 보임
//  - 칸 묶음(이어진 보행 다리 칸)마다 양쪽 강둑에 닿는 자리를 잇는 곧은 띠 하나로 → 그리기(city.js)와 걷기(terrainSurface.js)가 같은 띠
//  - 띠: 강둑 A → B (끝은 땅으로 FOOT_EXT 칸 더 · 둑 가장자리 흐린 땅에서도 끊기지 않게) · 폭은 지천 위 1.3칸 · 한강 위(노들섬 보행교, 지도에서 2칸 폭) 2칸
//    (칸 수로 재면 지천을 따라 비스듬히 놓인 계단꼴 다리가 너무 넓어짐)
//  - 강둑이 둘이 아닌 묶음(갈래 다리 등)은 띠 없이 예전처럼 칸 그대로
// ============================================================
import { NX, NZ, HX, HZ, T, WK } from './mapConst.js';

export const FOOT_EXT = 0.75;                 // 띠 끝이 강둑 너머 땅으로 들어가는 길이
const HW_STREAM = 0.65, HW_HAN = 1.0;         // 띠 반폭 (지천 · 한강)
const isFoot = (map, k) => map.tile[k] === T.BRIDGE && map.bkind[k] === 2 && !map.roadClass?.[k];

// { strips: [{ ax, az, bx, bz, ux, uz, vx, vz, len, hw, tiles }], of: 칸 → 띠 번호 (-1 없음), at(x, z) → 띠 | null }
//  ax..bz: 띠 양 끝 (땅 쪽으로 FOOT_EXT 늘린 뒤) · u: A → B 방향 · v: 옆 방향 · len = |B − A|
export function footBridges(map) {
  if (map._footBridges) return map._footBridges;
  const strips = [], of = new Int32Array(NX * NZ).fill(-1), seen = new Uint8Array(NX * NZ);
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let k0 = 0; k0 < NX * NZ; k0++) {
    if (seen[k0] || !isFoot(map, k0)) continue;
    const comp = [k0]; seen[k0] = 1;
    for (let h = 0; h < comp.length; h++) {
      const q = comp[h], qx = q % NX, qz = (q / NX) | 0;
      for (const [dx, dz] of N4) { const nx = qx + dx, nz = qz + dz; if (!map.inb(nx, nz)) continue; const n = nz * NX + nx; if (!seen[n] && isFoot(map, n)) { seen[n] = 1; comp.push(n); } }
    }
    // 강둑: 다리 칸에 붙은 땅 칸 → 다리 둘레(묶음 상자 + 3칸) 안에서 땅끼리 이어진 묶음 · 닿는 자리 = 다리 칸과 땅 칸 사이 변의 가운데
    const xs = comp.map((q) => q % NX), zs = comp.map((q) => (q / NX) | 0);
    const bx0 = Math.min(...xs) - 3, bx1 = Math.max(...xs) + 3, bz0 = Math.min(...zs) - 3, bz1 = Math.max(...zs) + 3;
    const land = (tx, tz) => tx >= bx0 && tx <= bx1 && tz >= bz0 && tz <= bz1 && map.inb(tx, tz) && map.tile[tz * NX + tx] !== T.WATER && map.tile[tz * NX + tx] !== T.BRIDGE;
    const bankOf = new Map(), banks = [];
    for (const q of comp) {
      const qx = q % NX, qz = (q / NX) | 0;
      for (const [dx, dz] of N4) {
        const nx = qx + dx, nz = qz + dz;
        if (!land(nx, nz)) continue;
        let g = bankOf.get(nz * NX + nx);
        if (g === undefined) {
          g = banks.length; banks.push([]);
          const st = [[nx, nz]]; bankOf.set(nz * NX + nx, g);
          while (st.length) { const [cx, cz] = st.pop(); for (const [ex, ez] of N4) { const k = (cz + ez) * NX + cx + ex; if (land(cx + ex, cz + ez) && !bankOf.has(k)) { bankOf.set(k, g); st.push([cx + ex, cz + ez]); } } }
        }
        banks[g].push([qx + 0.5 + dx * 0.5 - HX, qz + 0.5 + dz * 0.5 - HZ]);
      }
    }
    if (banks.length !== 2) continue;
    const mid = (pts) => [pts.reduce((t, p) => t + p[0], 0) / pts.length, pts.reduce((t, p) => t + p[1], 0) / pts.length];
    const [A, B] = banks.map(mid), d = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (d < 0.5) continue;
    const ux = (B[0] - A[0]) / d, uz = (B[1] - A[1]) / d, vx = uz, vz = -ux;
    const hw = comp.filter((q) => map.wk[q] === WK.HAN).length * 2 > comp.length ? HW_HAN : HW_STREAM;
    const n = strips.length;
    strips.push({ ax: A[0] - ux * FOOT_EXT, az: A[1] - uz * FOOT_EXT, bx: B[0] + ux * FOOT_EXT, bz: B[1] + uz * FOOT_EXT, ux, uz, vx, vz, len: d + 2 * FOOT_EXT, hw, tiles: comp });
    for (const q of comp) of[q] = n;
  }
  // 띠 안인지: 둘레 칸의 띠만 봄 (띠 끝은 다리 칸 밖 땅으로 FOOT_EXT 만큼 나감)
  const R = Math.ceil(FOOT_EXT + HW_HAN) + 1, near = new Uint8Array(NX * NZ); // near: 띠 둘레 칸 (그 밖은 바로 null)
  for (let k = 0; k < NX * NZ; k++) if (of[k] >= 0) {
    const kx = k % NX, kz = (k / NX) | 0;
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) if (map.inb(kx + dx, kz + dz)) near[(kz + dz) * NX + kx + dx] = 1;
  }
  const inside = (s, x, z) => { const px = x - s.ax, pz = z - s.az, a = px * s.ux + pz * s.uz, b = px * s.vx + pz * s.vz; return a >= 0 && a <= s.len && Math.abs(b) <= s.hw; };
  const at = (x, z) => {
    const tx = Math.floor(x + HX), tz = Math.floor(z + HZ);
    if (tx < 0 || tz < 0 || tx >= NX || tz >= NZ || !near[tz * NX + tx]) return null;
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const nx = tx + dx, nz = tz + dz;
      if (nx < 0 || nz < 0 || nx >= NX || nz >= NZ) continue;
      const n = of[nz * NX + nx];
      if (n >= 0 && inside(strips[n], x, z)) return strips[n];
    }
    return null;
  };
  return (map._footBridges = { strips, of, at });
}
