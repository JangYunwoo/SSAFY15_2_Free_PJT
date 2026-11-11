// ============================================================
//  섬에 "보이는" 장소 (docs/1101todo리스트.md #13)
//  - 서버는 move 의 pl(장소)을 모두에게 그대로 나눠 준다 → 모든 화면이 같은 기준으로 숨긴다.
//  - world · tour · boat 만 섬 위에 그린다. 레이싱(mini:racing) · 미니게임 · 가게 · 집은 섬에서 빠진다:
//    다른 사람 화면에 안 그려지고, 동승 · 근처 주민 수 · 미니맵 점에서도 빠진다 (서버 동승도 world 만).
//  - 돌아오면 다시 world 로 보내니 들어가기 전 자리(입구 ret)에 다시 나타난다.
// ============================================================
export const SEEN_ON_ISLAND = new Set(['world', 'tour', 'boat']);
export const RACING_PLACE = 'mini:racing';

/** 섬 위에 그려지는 장소인지 */
export const seenOnIsland = (place) => SEEN_ON_ISLAND.has(place);

/** 섬 화면이 아닌 전체 화면 모드의 장소 (없으면 null → 섬 · 건물 안 규칙으로). */
export function modePlace(mode, miniGame) {
  if (mode === 'construction' || mode === 'constructionSolo' || mode === 'constructionTeam') return 'mini:construction';
  if (mode === 'racing') return RACING_PLACE; // 레이싱 센터 (트레일러 · 메뉴 · 레이스 · 동네 주민과 한 판 모두)
  if (mode === 'mini') return `mini:${miniGame || 'game'}`;
  return null;
}
