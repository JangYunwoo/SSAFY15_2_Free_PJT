// 월드 랜드마크와 부동산 외관에서 공유하는 한옥 형상. Merger 호환 생성기만 받는다.
export function hanokHouse(M, x, z, ry = 0, w = 2.2, d = 1.4) {
  const rot = (lx, lz) => [x + lx * Math.cos(ry) + lz * Math.sin(ry), z - lx * Math.sin(ry) + lz * Math.cos(ry)];
  M.box(w + 0.2, 0.25, d + 0.2, '#b3ab9b', x, 0.125, z, ry);
  M.box(w, 0.75, d, '#f1ead9', x, 0.62, z, ry);
  for (const s of [-1, 1]) { const [px, pz] = rot(s * w / 2, d / 2); M.box(0.12, 0.8, 0.12, '#7a4a26', px, 0.65, pz); }
  const [dx, dz] = rot(0, d / 2 + 0.01); M.box(0.7, 0.55, 0.04, '#c9a46a', dx, 0.55, dz, ry);
  M.box(w + 0.1, 0.08, d + 0.1, '#7a4a26', x, 1.02, z, ry);
  M.hanokRoof(w + 0.7, d + 0.7, 0.65, '#4a4f58', x, 1.04, z, ry);
}
