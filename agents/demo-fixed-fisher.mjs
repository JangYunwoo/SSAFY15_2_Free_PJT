/**
 * 발표 시연: 정해진 AI 주민이 한강 한 자리에서만 낚시한다 (관리자 페이지에서 만든 '나현').
 * 자리: 동작구 한강대교 남단 서쪽 물가 ("한강 낚시하기"가 뜨는 칸), 물은 북쪽.
 * 서버 자리 예약(activity_spots)을 쓰지 않는다: 사람이 옆(2m 안)에 서도 자리를 내주지 않게.
 */
export const DEMO_FIXED_FISHERS = Object.freeze({
  나현: Object.freeze({ x: -15.5, z: 88.5, dx: 0, dz: -1, water: 'han' }),
});

/** 그 카드의 고정 낚시 자리 (없으면 null). 닉네임이 정확히 같아야 한다. */
export function fixedFishSpotFor(card, table = DEMO_FIXED_FISHERS) {
  const name = typeof card?.nickname === 'string' ? card.nickname.trim() : '';
  const spot = Object.hasOwn(table, name) ? table[name] : null;
  return spot ? { ...spot } : null;
}
