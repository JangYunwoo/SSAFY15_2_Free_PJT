export const TREE_DETAIL_DISTANCE = 36;
export const FLOWER_DETAIL_DISTANCE = 24;
export const WORLD_DETAIL_HYSTERESIS = 4;
export const WORLD_TRANSITION_BUDGET = 16;
export const WORLD_IMMEDIATE_DISTANCE = 8;

export function selectWorldDetailGeometry(levels, edgeDistance, detailDistance = TREE_DETAIL_DISTANCE, current = null, hysteresis = WORLD_DETAIL_HYSTERESIS) {
  if (current === levels[0]) return levels[edgeDistance < detailDistance + hysteresis ? 0 : 1];
  if (current === levels[1]) return levels[edgeDistance < detailDistance - hysteresis ? 0 : 1];
  return levels[edgeDistance < detailDistance ? 0 : 1];
}

export function selectWorldCellVisibility(current, edgeDistance, farDistance, hysteresis = WORLD_DETAIL_HYSTERESIS) {
  return current
    ? edgeDistance < farDistance + hysteresis
    : edgeDistance < Math.max(0, farDistance - hysteresis);
}

export class WorldTransitionBudget {
  constructor(limit = WORLD_TRANSITION_BUDGET, immediateDistance = WORLD_IMMEDIATE_DISTANCE) {
    this.limit = limit;
    this.immediateDistance = immediateDistance;
    this.beginFrame();
  }

  beginFrame() { this.used = 0; }

  apply(object, property, value, edgeDistance = Infinity) {
    if (object[property] === value) return true;
    const immediate = edgeDistance <= this.immediateDistance;
    if (!immediate && this.used >= this.limit) return false;
    object[property] = value;
    if (!immediate) this.used++;
    return true;
  }
}
