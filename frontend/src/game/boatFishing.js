// 배낚시: 출항권 없이, 수상택시를 멈춘 채 선착장에서 떨어진 물 위면 누구나 배 위에서 낚시를 시작한다.
// 화면은 안내 · 시작만 정하고, 탑승 · 정박 속도 · 구역은 서버가 다시 검증한다 (FishingBoatService).

/** 화면에서 정박으로 보는 속도 (서버 기준 0.3 월드 단위/초보다 조금 낮게) */
export const BOAT_ANCHOR_SPEED = 0.25;

/** 낚시 안 되는 이유별 안내 (프롬프트 · E 를 눌렀을 때 토스트) */
export function boatFishingBlockedText(blocked) {
  if (blocked === 'moving') return { label: '배를 멈추면 낚시할 수 있어요', message: '배를 완전히 멈춘 뒤 낚시해 주세요' };
  return { label: '여기서는 낚시할 수 없어요', message: '작은 하천 · 다리 밑에서는 낚시할 수 없어요. 한강이나 바다 넓은 물로 나가 주세요.' };
}

/**
 * 배 위 낚시 자리. 타고 있지 않거나 선착장 앞이면 null, 안 되면 { blocked: 이유 }.
 *  이유: 'moving'(배가 움직임) · 'noWater'(하천 · 다리 밑처럼 낚시 안 되는 물)
 * @param {{ riding, v, heading, nearPier, water }} s  water: fishingWaterAt 결과 ('sea' · 'han' · null)
 */
export function boatFishingSpot({ riding, v, heading, nearPier, water }) {
  if (!riding || nearPier) return null;
  const moving = Math.abs(v || 0) > BOAT_ANCHOR_SPEED;
  // 낚시 안 되는 물: 지나가는 동안은 조용히, 멈추면 알려 준다
  if (!water) return moving ? null : { blocked: 'noWater' };
  if (moving) return { blocked: 'moving' };
  return { dx: Math.sin(heading), dz: Math.cos(heading), water };
}

// 배낚시 자리: 수상택시 앞갑판 (선실은 배 가운데보다 뒤 z -0.75~0.25, 뱃머리 쪽 z 0.3~1.15 는 지붕이 없다).
//  b = taxi.update 결과 { x, z, y(선실 안 앉은 높이 = 배 - 0.3), heading }. 갑판 윗면은 배 + 0.24
export const BOAT_DECK_FORWARD = 0.72;
export const BOAT_DECK_RISE = 0.3 + 0.24;
export function boatFishingDeck(b) {
  return { x: b.x + Math.sin(b.heading) * BOAT_DECK_FORWARD, y: b.y + BOAT_DECK_RISE, z: b.z + Math.cos(b.heading) * BOAT_DECK_FORWARD };
}
