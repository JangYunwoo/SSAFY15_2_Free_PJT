// 수상택시 한 걸음 (순수 함수 — three 없이, tests/bridgePiers.test.js 가 실제로 몰아 봄)
//  물(nav) 밖은 막고, 다리·철교 교각(world.bridgePiers)에 닿으면 기둥 둘레를 따라 미끄러짐
// 배 몸통 충돌 (다리·철교 교각 world.bridgePiers { x, z, r }): 가운데·뱃머리·고물 세 원 (배 길이 2.3 · 폭 1.15)
export const BOAT_HULL = [0, 0.85, -0.85], BOAT_R = 0.55;
export function pierHit(piers, x, z, heading) {
  const hx = Math.sin(heading), hz = Math.cos(heading);
  for (const p of piers || []) for (const o of BOAT_HULL) {
    const dx = x + hx * o - p.x, dz = z + hz * o - p.z, rr = p.r + BOAT_R;
    if (dx * dx + dz * dz < rr * rr) return { p, o };
  }
  return null;
}
// 한 걸음: 물(nav) 밖이면 막고, 교각에 닿으면 기둥 둘레를 따라 미끄러짐 (멈추지 않음) · 이미 겹쳐 있으면 밖으로 밀어냄
//  b = { x, z, heading, v } → 바뀐 b 와 { bump } (세게 부딪혔는지)
export function sailStep(nav, piers, b, dt) {
  const ok = (x, z) => [[0, 0], [0.42, 0], [-0.42, 0], [0, 0.42], [0, -0.42]].every(([ox, oz]) => nav(x + ox, z + oz));
  const free = (x, z) => ok(x, z) && !pierHit(piers, x, z, b.heading);
  const hx = Math.sin(b.heading), hz = Math.cos(b.heading), step = b.v * dt;
  const stuck = pierHit(piers, b.x, b.z, b.heading);
  if (stuck) { // 겹친 채 시작 (선착장·뱃머리 돌리기): 기둥 반대쪽으로 조금씩
    const cx = b.x + hx * stuck.o, cz = b.z + hz * stuck.o, d = Math.hypot(cx - stuck.p.x, cz - stuck.p.z) || 1;
    const px = b.x + ((cx - stuck.p.x) / d) * 0.12, pz = b.z + ((cz - stuck.p.z) / d) * 0.12;
    if (ok(px, pz)) { b.x = px; b.z = pz; }
  }
  const nx = b.x + hx * step, nz = b.z + hz * step;
  if (free(nx, nz)) { b.x = nx; b.z = nz; return { bump: false }; }
  const hit = ok(nx, nz) && pierHit(piers, nx, nz, b.heading);
  if (hit) { // 교각: 접선 방향으로 미끄러짐
    const cx = nx + hx * hit.o - hit.p.x, cz = nz + hz * hit.o - hit.p.z, d = Math.hypot(cx, cz) || 1;
    let tx = -cz / d, tz = cx / d;
    if (tx * hx + tz * hz < 0) { tx = -tx; tz = -tz; }
    const along = Math.max(0.35, tx * hx + tz * hz) * step;
    for (const push of [0, 0.05, 0.1]) {
      const sx = b.x + tx * along + (cx / d) * push, sz = b.z + tz * along + (cz / d) * push;
      if (free(sx, sz)) { b.x = sx; b.z = sz; b.v *= 0.94; return { bump: false }; }
    }
  }
  if (free(nx, b.z)) { b.x = nx; b.v *= 0.85; return { bump: false }; }
  if (free(b.x, nz)) { b.z = nz; b.v *= 0.85; return { bump: false }; }
  const bump = Math.abs(b.v) > 3; b.v *= -0.25;
  return { bump };
}
