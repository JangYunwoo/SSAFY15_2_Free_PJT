// ============================================================
//  세빛섬: 한강 위에 떠 있는 섬 세 개 (순수 데이터 — three 없이, node --test 로 검사)
//  - 실제 배치처럼: 반포대교 쪽 세빛섬(가운데 크기) · 북서쪽 작은 솔빛섬 · 남서쪽 남북으로 긴 가장 큰 가빛섬
//  - 세 섬은 보행 다리로 삼각형으로 이어지고, 세빛섬·가빛섬에서 강둑으로 다리 (세빛섬 다리 끝 = 출입구)
//  - 칸은 한강 물 그대로 · 섬과 다리는 걷는 판(walkRects 의 inside) · 배는 둥근 범위에 부딪힘 (boatSail.pierHit)
//  좌표는 세빛섬 랜드마크 가운데(L.x, L.z) 기준 월드 칸 (landmarkSites.js scale 1.0 · 출입구 L.door 가 세빛섬 다리 끝에 오게 섬은 0.5칸 서쪽)
// ============================================================

// 섬: 가운데 [x, z] · 타원 반지름 rx, rz
export const SEBIT_ISLANDS = Object.freeze([
  Object.freeze({ id: 'sebit', name: '세빛섬', x: -0.5, z: 0, rx: 2.5, rz: 1.5 }),
  Object.freeze({ id: 'solbit', name: '솔빛섬', x: -5, z: -2.1, rx: 1.3, rz: 0.95 }),
  Object.freeze({ id: 'gabit', name: '가빛섬', x: -7, z: 3.3, rx: 2.6, rz: 3.1 }),
]);
// 보행 다리: 섬 가운데끼리 (섬 판이 끝을 덮음) · bank: 강둑으로 · hw 반폭
export const SEBIT_WALKS = Object.freeze([
  Object.freeze({ a: [-5, -2.1], b: [-0.5, 0], hw: 0.5 }),      // 솔빛 ↔ 세빛
  Object.freeze({ a: [-5, -2.1], b: [-7, 3.3], hw: 0.5 }),      // 솔빛 ↔ 가빛
  Object.freeze({ a: [-7, 3.3], b: [-0.5, 0], hw: 0.5 }),       // 가빛 ↔ 세빛
  Object.freeze({ a: [1.5, 0], b: [1.5, 6.2], hw: 0.75, bank: true }),   // 세빛 → 강둑 (출입구 = L.door)
  Object.freeze({ a: [-7, 3.3], b: [-5.5, 7.9], hw: 0.6, bank: true }), // 가빛 → 강둑
]);

// 월드 좌표로
export function sebitParts(L) {
  return {
    islands: SEBIT_ISLANDS.map((i) => ({ ...i, x: L.x + i.x, z: L.z + i.z })),
    walks: SEBIT_WALKS.map((w) => ({ ...w, a: [L.x + w.a[0], L.z + w.a[1]], b: [L.x + w.b[0], L.z + w.b[1]] })),
  };
}

const segDist = ([ax, az], [bx, bz], x, z) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};
export const onIsland = (i, x, z, margin = 0) => ((x - i.x) / (i.rx - margin)) ** 2 + ((z - i.z) / (i.rz - margin)) ** 2 <= 1;
export const onWalk = (w, x, z, margin = 0) => segDist(w.a, w.b, x, z) <= w.hw - margin;

// 걷는 판 하나 (World.walkRects): 묶음 상자 + inside (섬 가장자리·다리 난간 안쪽만)
export function sebitWalkArea(parts, margin = 0.12) {
  const xs = [...parts.islands.flatMap((i) => [i.x - i.rx, i.x + i.rx]), ...parts.walks.flatMap((w) => [w.a[0] - w.hw, w.b[0] - w.hw, w.a[0] + w.hw, w.b[0] + w.hw])];
  const zs = [...parts.islands.flatMap((i) => [i.z - i.rz, i.z + i.rz]), ...parts.walks.flatMap((w) => [w.a[1] - w.hw, w.b[1] - w.hw, w.a[1] + w.hw, w.b[1] + w.hw])];
  return {
    x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs),
    inside: (x, z) => parts.islands.some((i) => onIsland(i, x, z, margin)) || parts.walks.some((w) => onWalk(w, x, z, margin)),
  };
}

// 배가 못 지나가게 덮는 둥근 범위 { x, z, r } (교각과 같은 판정) · 섬은 안쪽을 촘촘히, 다리는 줄을 따라
export function floatingBoatBlocks(parts) {
  const out = [];
  for (const i of parts.islands) {
    const r = Math.min(0.85, Math.min(i.rx, i.rz) * 0.8), step = r * 0.9;
    for (let z = i.z - i.rz + r * 0.6; z <= i.z + i.rz - r * 0.6 + 1e-6; z += step) for (let x = i.x - i.rx + r * 0.6; x <= i.x + i.rx - r * 0.6 + 1e-6; x += step) {
      if (onIsland(i, x, z, r * 0.55)) out.push({ x, z, r });
    }
  }
  for (const w of parts.walks) {
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), n = Math.ceil(len / 0.6);
    for (let k = 0; k <= n; k++) {
      const x = w.a[0] + ((w.b[0] - w.a[0]) * k) / n, z = w.a[1] + ((w.b[1] - w.a[1]) * k) / n;
      if (!parts.islands.some((i) => onIsland(i, x, z))) out.push({ x, z, r: w.hw });
    }
  }
  return out;
}
