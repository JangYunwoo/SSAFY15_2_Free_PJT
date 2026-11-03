import * as THREE from 'three';

// 농장 빌딩 텃밭 울타리 (2026-11-02: 모서리 기둥 4개 → 촘촘한 말뚝 울타리): 둘레에 FENCE_GAP 간격 말뚝 + 가로대 두 줄 (아래 · 위)
//  텃밭이 층마다 16개라 상자를 따로 만들지 않고 BoxGeometry 조각을 모아 메시 하나로 합침 (farmTowerInterior.js fenceMesh)
//  넘어 다닐 수 있게 충돌은 없음
export const FENCE_GAP = 0.5, FENCE_POST_H = 0.5, FENCE_RAILS = [0.16, 0.36];

/** 텃밭 하나 울타리 조각 (가운데 cx, cz · 반폭 hw · 반깊이 hd) → BoxGeometry 목록 */
export function fenceParts(cx, cz, hw, hd) {
  const parts = [], piece = (w, h, d, x, y, z) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  const side = (len, at) => { // at(t): 변 위 점 (t = −len/2 … len/2)
    const n = Math.max(1, Math.round(len / FENCE_GAP));
    for (let i = 0; i <= n; i++) { const [x, z] = at(-len / 2 + (len * i) / n); piece(0.09, FENCE_POST_H, 0.09, x, FENCE_POST_H / 2, z); }
  };
  for (const sz of [-1, 1]) {
    side(hw * 2, (t) => [cx + t, cz + sz * hd]);
    for (const y of FENCE_RAILS) piece(hw * 2 + 0.06, 0.06, 0.05, cx, y, cz + sz * hd);
  }
  for (const sx of [-1, 1]) {
    side(hd * 2 - FENCE_GAP * 2, (t) => [cx + sx * hw, cz + t]); // 모서리 말뚝은 위 · 아래 변이 이미 세움
    for (const y of FENCE_RAILS) piece(0.05, 0.06, hd * 2 + 0.06, cx + sx * hw, y, cz);
  }
  return parts;
}
