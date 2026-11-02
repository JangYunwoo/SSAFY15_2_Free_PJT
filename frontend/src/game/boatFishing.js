// 배낚시 (7번 작업 4장): 출항권이 있고 수상택시를 멈춘 채 선착장에서 떨어진 물 위면 배 위에서 낚시를 시작한다.
// 화면은 안내 · 시작만 정하고, 탑승 · 정박 속도 · 구역 · 출항권은 서버가 다시 검증한다 (FishingBoatService).

/** 화면에서 정박으로 보는 속도 (서버 기준 0.3 월드 단위/초보다 조금 낮게) */
export const BOAT_ANCHOR_SPEED = 0.25;

export const BOAT_LABEL = { SMALL_BOAT: '소형 보트', FISHING_BOAT: '낚싯배', OFFSHORE_BOAT: '먼바다 낚싯배' };

/** 출항권으로 낚시하는 물: 한강 구역 출항권은 한강, 나머지(남해 · 동해 · 제주 …)는 바다 (서버 FishingBoatService.boatSpot 과 같게) */
export const boatTripWater = (trip) => (trip?.zone === 'HAN_RIVER' ? 'han' : 'sea');

/** 바다가 있는 곳: 강서 선착장 서쪽 한강 하구 · 강동 선착장 동쪽 바다 */
export const BOAT_SEA_HINT = '강서 선착장 서쪽 한강 하구나 강동 선착장 동쪽 바다로 나가 주세요';

/** 낚시 안 되는 이유별 안내 (프롬프트 · E 를 눌렀을 때 토스트) */
export function boatFishingBlockedText(blocked, trip) {
  const boat = BOAT_LABEL[trip?.boatType] || '배';
  if (blocked === 'moving') return { label: '배를 멈추면 낚시할 수 있어요', message: '배를 완전히 멈춘 뒤 낚시해 주세요' };
  if (blocked === 'needSea') return { label: `🎣 ${boat}는 바다에서 낚시해요`, message: `${boat} 출항권은 바다에서 낚시해요. ${BOAT_SEA_HINT}.` };
  if (blocked === 'needHan') return { label: `🎣 ${boat}는 한강에서 낚시해요`, message: `${boat} 출항권은 한강에서만 낚시할 수 있어요. 한강으로 돌아가 주세요.` };
  return { label: '여기서는 낚시할 수 없어요', message: boatTripWater(trip) === 'han'
    ? '작은 하천 · 다리 밑에서는 낚시할 수 없어요. 한강 넓은 물로 나가 주세요.'
    : `작은 하천 · 다리 밑에서는 낚시할 수 없어요. ${BOAT_SEA_HINT}.` };
}

/**
 * 배 위 낚시 자리. 출항권 · 탑승이 없거나 선착장 앞이거나 맞지 않는 물을 지나는 중이면 null, 안 되면 { blocked: 이유 }.
 *  이유: 'moving'(배가 움직임) · 'needSea'/'needHan'(출항권과 물이 다름) · 'noWater'(하천 · 다리 밑처럼 낚시 안 되는 물)
 * @param {{ trip, riding, v, heading, nearPier, water }} s  water: fishingWaterAt 결과 ('sea' · 'han' · null)
 */
export function boatFishingSpot({ trip, riding, v, heading, nearPier, water }) {
  if (!riding || !trip) return null;
  if (nearPier) return null;
  const need = boatTripWater(trip), moving = Math.abs(v || 0) > BOAT_ANCHOR_SPEED;
  // 맞지 않는 물: 지나가는 동안은 조용히, 멈추면 어디로 가야 하는지 알려 준다
  if (water !== need) return moving ? null : { blocked: !water ? 'noWater' : need === 'sea' ? 'needSea' : 'needHan' };
  if (moving) return { blocked: 'moving' };
  return { dx: Math.sin(heading), dz: Math.cos(heading), water };
}
