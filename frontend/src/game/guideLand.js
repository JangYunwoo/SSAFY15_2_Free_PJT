// ============================================================
//  🧭 안내 NPC(김싸피)가 설 땅 찾기
//  강 · 바다 물 위나 다리 한가운데에 서지 않게, 원하는 자리에서 가장 가까운 걸을 수 있는 '땅' 을 고른다.
//  isLand(x, z) → 그 자리가 걸을 수 있는 땅인지 (물 · 다리 칸이 아님). 가까운 고리부터 넓혀 가며 찾고, 멀수록 촘촘함을 줄인다.
// ============================================================
export const GUIDE_LAND_RADIUS = 48; // 이 안에 땅이 없으면 (배 위 한가운데 등) 옮기지 않음

export function nearestLand(isLand, x, z, { maxRadius = GUIDE_LAND_RADIUS } = {}) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (isLand(x, z)) return { x, z, snapped: false };
  for (let r = 0.25; r <= maxRadius + 1e-9; r += r < 8 ? 0.25 : 1) {
    const step = r < 8 ? 0.25 : 0.8;
    const count = Math.max(8, Math.ceil(Math.PI * 2 * r / step));
    for (let i = 0; i < count; i++) {
      const a = i / count * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (isLand(px, pz)) return { x: px, z: pz, snapped: true };
    }
  }
  return null;
}

// 동글서울 지도 기준 땅 판정: 걸을 수 있고(canWalk) 그 칸이 물 · 다리가 아님
export function landChecker(world, { WATER, BRIDGE }) {
  return (x, z) => {
    const t = world.map?.tileAt?.(x, z);
    return t !== WATER && t !== BRIDGE && world.canWalk(x, z, 0.3);
  };
}
