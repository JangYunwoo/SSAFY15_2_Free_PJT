// 고정 주민(NPC) LOD — 원래 모습을 30m 까지 유지하고, 그 너머(안개 시작 75m 전)는 2등신 실루엣 하나로 그림
//  near (~30m): 원래 모습 · 매 프레임 애니메이션 · 그림자
//  mid (30~55m): 원래 모습 그대로 · 그림자 끔 · 애니메이션 초당 15번 (멀어서 차이가 안 보임)
//  far (55m~): 실루엣 메시 1개 (avatarLodProxy.js) · 애니메이션 없음
//  경계마다 2m 여유를 둬서 경계에 선 채 깜빡이지 않게 함
export const VILLAGER_LOD = Object.freeze({ NEAR: 'near', MID: 'mid', FAR: 'far' });
export const VILLAGER_NEAR = 30;
export const VILLAGER_DETAIL = 55;
export const VILLAGER_LOD_MARGIN = 2;
export const VILLAGER_MID_ANIM_INTERVAL = 1 / 15;

export function villagerLodAt(distance, current = VILLAGER_LOD.NEAR) {
  if (!Number.isFinite(distance)) return VILLAGER_LOD.FAR;
  const m = VILLAGER_LOD_MARGIN;
  const near = current === VILLAGER_LOD.NEAR ? VILLAGER_NEAR + m : VILLAGER_NEAR;
  const detail = current === VILLAGER_LOD.FAR ? VILLAGER_DETAIL : VILLAGER_DETAIL + m;
  if (distance <= near) return VILLAGER_LOD.NEAR;
  if (distance <= detail) return VILLAGER_LOD.MID;
  return VILLAGER_LOD.FAR;
}

// 원래 모습(near · mid)을 보여 줄지
export function villagerUsesDetail(distance, detailed = true) {
  return villagerLodAt(distance, detailed ? VILLAGER_LOD.MID : VILLAGER_LOD.FAR) !== VILLAGER_LOD.FAR;
}
