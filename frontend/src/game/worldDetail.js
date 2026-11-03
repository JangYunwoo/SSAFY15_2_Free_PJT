export const TREE_DETAIL_DISTANCE = 36;
export const FLOWER_DETAIL_DISTANCE = 24;

export function selectWorldDetailGeometry(levels, edgeDistance, detailDistance = TREE_DETAIL_DISTANCE) {
  return levels[edgeDistance < detailDistance ? 0 : 1];
}
