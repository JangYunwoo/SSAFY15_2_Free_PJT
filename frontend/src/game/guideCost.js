// 길 안내 경로 비용 (docs/1101todo리스트.md #2): 걸을 수 있는 곳 중에서도
//  선로 녹지 띠 · 벽/울타리/난간 바로 옆 · 꽃밭 생울타리 같은 장식물 옆은 비싸게 매겨 A*가 피해 가게 한다 (막지는 않음 → 길이 끊기지 않음)
export const GUIDE_COST = Object.freeze({ rail: 6, wall: 3, decor: 2.5, clearance: 0.9 });

// canWalk(x, z, rad) · isRail(x, z) · nearDecor(x, z) 는 엔진(world)이 넘긴다
export function createGuideCost({ canWalk, isRail = () => false, nearDecor = () => false }) {
  return (x, z) => {
    let cost = 1;
    if (isRail(x, z)) cost = Math.max(cost, GUIDE_COST.rail);
    if (!canWalk(x, z, GUIDE_COST.clearance)) cost = Math.max(cost, GUIDE_COST.wall);
    if (nearDecor(x, z)) cost = Math.max(cost, GUIDE_COST.decor);
    return cost;
  };
}
