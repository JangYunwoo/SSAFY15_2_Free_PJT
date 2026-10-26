// ============================================================
//  꺾은선(중심선) 도구 — 차 길 안내 carNavigation 이 씀
//  - smooth: 칸 중심 계단 → 이동 평균 (양 끝 고정)
//  - resample: 길이 step 마다 다시 찍기 → { x, z, s }
//  - projectLine: 꺾은선 위 가장 가까운 점 (hint 주변만 찾음)
// ============================================================

export function smooth(pts, win = 3) {
  const out = pts.map((p, i) => {
    if (i < win || i >= pts.length - win) return { ...p };
    let x = 0, z = 0;
    for (let d = -win; d <= win; d++) { x += pts[i + d].x; z += pts[i + d].z; }
    return { x: x / (win * 2 + 1), z: z / (win * 2 + 1) };
  });
  return out;
}

export function resample(pts, step = 1) {
  const out = [{ ...pts[0], s: 0 }];
  let s = 0, carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.z - a.z);
    let d = step - carry;
    while (d <= L) { const u = d / L; out.push({ x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, s: s + d }); d += step; }
    carry = L - (d - step); s += L;
  }
  const last = pts[pts.length - 1];
  if (Math.hypot(last.x - out[out.length - 1].x, last.z - out[out.length - 1].z) > 1e-6) out.push({ ...last, s });
  return out;
}

// 꺾은선 위 가장 가까운 점 (hint 주변만 찾음 → 길끼리 가까워도 건너뛰지 않음)
export function projectLine(line, pos, hint = null, back = 12, ahead = 30) {
  const P = line.points, n = P.length;
  let lo = 0, hi = n - 2;
  if (hint != null) { lo = Math.max(0, hint - back); hi = Math.min(n - 2, hint + ahead); }
  let best = null;
  for (let i = lo; i <= hi; i++) {
    const a = P[i], b = P[i + 1], ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1e-9;
    const u = Math.max(0, Math.min(1, ((pos.x - a.x) * ex + (pos.z - a.z) * ez) / L2));
    const qx = a.x + ex * u, qz = a.z + ez * u, d = Math.hypot(pos.x - qx, pos.z - qz);
    if (!best || d < best.dist) best = { index: i, dist: d, s: a.s + (b.s - a.s) * u, x: qx, z: qz };
  }
  return best;
}
