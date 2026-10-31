// 배낚시 (7번 작업 4장): 출항권이 있고 수상택시를 멈춘 채 선착장에서 떨어진 물 위면 배 위에서 낚시를 시작한다.
// 화면은 안내 · 시작만 정하고, 탑승 · 정박 속도 · 구역 · 출항권은 서버가 다시 검증한다 (FishingBoatService).

/** 화면에서 정박으로 보는 속도 (서버 기준 0.3 월드 단위/초보다 조금 낮게) */
export const BOAT_ANCHOR_SPEED = 0.25;

/**
 * 배 위 낚시 자리. 안 되면 { blocked: 이유 } 또는 null.
 * @param {{ trip, riding, v, heading, x, z, nearPier, water }} s
 */
export function boatFishingSpot({ trip, riding, v, heading, nearPier, water }) {
  if (!riding || !trip) return null;
  if (nearPier) return null;
  if (!water) return null;
  if (Math.abs(v || 0) > BOAT_ANCHOR_SPEED) return { blocked: 'moving' };
  return { dx: Math.sin(heading), dz: Math.cos(heading), water };
}

export const BOAT_LABEL = { SMALL_BOAT: '소형 보트', FISHING_BOAT: '낚싯배', OFFSHORE_BOAT: '먼바다 낚싯배' };
