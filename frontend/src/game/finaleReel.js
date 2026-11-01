// 🎬 피날레 5초 애니메이션 (1101 #22): 지금까지 한 일 몽타주 → 성공한 지금 모습 (내 캐릭터 · 집 · 차 · 꽃가루)
//  - 기록은 서버 값만 쓴다 (GET /finale/recap 또는 본편 완료 때 얼린 스냅샷). 기록이 없는 칸은 빼고, 0 · 빈 값은 보여 주지 않는다.
//  - 순수 함수만 (화면은 FinaleReel.jsx). 시간표도 여기서 정해 테스트한다.

export const REEL_MS = 5_000;
export const REEL_MAX_CHIPS = 6;
/** 몽타주 칩이 하나씩 튀어나오는 구간 · 그 뒤 주인공 장면 */
export const REEL_MONTAGE_MS = 2_400;
export const REEL_HERO_AT_MS = 2_600;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const fmt = (v) => num(v).toLocaleString('ko-KR');

// 우선순위 순서: 이야기 → 탐험 → 돈 → 탈것 → 놀이 → 생활. 앞에서부터 REEL_MAX_CHIPS 개만 쓴다.
const CHIPS = [
  ['chapters', '📖', (s) => num(s.chaptersCleared) && `메인 스토리 ${fmt(s.chaptersCleared)}장 완주`],
  ['places', '🗺️', (s) => num(s.placesVisited) && `서울 ${fmt(s.placesVisited)}곳 발견`],
  ['money', '💰', (s) => num(s.totalEarned) && `${fmt(s.totalEarned)}냥 벌기`],
  ['cars', '🚗', (s) => (num(s.vehicles) || num(s.drawnRides)) && [num(s.vehicles) && `차 ${fmt(s.vehicles)}대`, num(s.drawnRides) && `그린 탈것 ${fmt(s.drawnRides)}대`].filter(Boolean).join(' · ')],
  ['races', '🏁', (s) => num(s.racesFinished) && `레이스 ${fmt(s.racesFinished)}번 완주${num(s.bestRaceRank) === 1 ? ' · 1위!' : ''}`],
  ['fish', '🎣', (s) => (num(s.fishCaught) || num(s.fishSold)) && (num(s.fishCaught) ? `물고기 ${fmt(s.fishCaught)}마리` : `물고기 ${fmt(s.fishSold)}번 판매`)],
  ['business', '🏢', (s) => s.businessName && (num(s.businessSettlements) ? `「${s.businessName}」 정산 ${fmt(s.businessSettlements)}번` : `「${s.businessName}」 운영`)],
  ['homes', '🏠', (s) => (s.premiumApartment ? '프리미엄 아파트 입주' : num(s.homes) && `내 집 ${fmt(s.homes)}채`)],
  ['deliveries', '🛵', (s) => num(s.deliveries) && `배달 ${fmt(s.deliveries)}번`],
  ['crops', '🥕', (s) => num(s.cropsSold) && `작물 ${fmt(s.cropsSold)}번 판매`],
  ['battle', '🎯', (s) => num(s.battleMatches) && `배틀로얄 ${fmt(s.battleMatches)}판`],
  ['days', '📅', (s) => num(s.activeDays) && `${fmt(s.activeDays)}일의 서울살이`],
];

/**
 * 서버 기록 → 애니메이션 내용.
 * @return {{ name, chips: {id, icon, text}[], home: '🏙️'|'🏠'|null, car: string|null, title, subtitle }}
 */
export function buildFinaleRecap(stats = {}, { nickname } = {}) {
  const s = stats || {};
  const name = s.nickname || nickname || '나';
  const chips = [];
  for (const [id, icon, text] of CHIPS) {
    if (chips.length >= REEL_MAX_CHIPS) break;
    const t = text(s);
    if (t) chips.push({ id, icon, text: t });
  }
  // 기록이 하나도 없을 때도 빈 화면 대신 "서울에 도착" 한 칸
  if (!chips.length) chips.push({ id: 'arrival', icon: '🏙️', text: '서울섬에 도착' });
  const home = s.premiumApartment ? '🏙️' : num(s.homes) ? '🏠' : null;
  const car = num(s.vehicles) || s.firstCar ? '🚗' : num(s.drawnRides) ? '🎨' : null;
  const subtitle = s.premiumApartment || s.businessName ? `${name}, 서울의 부자가 되다`
    : home || car ? `${name}, 서울섬에 내 자리를 만들다` : `${name}, 서울섬의 주민이 되다`;
  return { name, chips, home, car, title: '서울에서 살아낸 나의 이야기', subtitle };
}

/** 칩이 튀어나오는 시각 (ms). 줄인 움직임이면 모두 0 (처음부터 다 보임). */
export function reelChipDelays(count, reducedMotion = false) {
  if (reducedMotion || count <= 0) return Array.from({ length: Math.max(0, count) }, () => 0);
  const step = Math.min(400, Math.floor(REEL_MONTAGE_MS / count));
  return Array.from({ length: count }, (_, i) => 150 + i * step);
}

/** 6장 확인(폰 보고 "보상 받고 다음 단계 시작")을 누른 뒤 피날레를 자동으로 트는가 — 마지막 장만. */
export const FINAL_CHAPTER = 6;
export const playsFinaleAfter = (chapter) => Number(chapter) === FINAL_CHAPTER;
