export const VILLAGER_DETAIL_ENTER = 12;
export const VILLAGER_DETAIL_EXIT = 14;

export function villagerUsesDetail(distance, detailed = true) {
  if (!Number.isFinite(distance)) return false;
  return distance <= (detailed ? VILLAGER_DETAIL_EXIT : VILLAGER_DETAIL_ENTER);
}
