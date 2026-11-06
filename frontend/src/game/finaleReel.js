// 🎬 피날레 5초 애니메이션 (1101 #22): 지금까지 한 일 몽타주 → 성공한 지금 모습 (내 캐릭터 · 집 · 차 · 꽃가루)
//  - 기록은 서버 값만 쓴다 (GET /finale/recap 또는 본편 완료 때 얼린 스냅샷). 기록이 없는 칸은 빼고, 0 · 빈 값은 보여 주지 않는다.
//  - 순수 함수만 (화면은 FinaleReel.jsx). 시간표도 여기서 정해 테스트한다.
import ko from '../i18n/locales/ko.js';

export const REEL_MS = 5_000;
export const REEL_MAX_CHIPS = 6;
/** 몽타주 칩이 하나씩 튀어나오는 구간 · 그 뒤 주인공 장면 */
export const REEL_MONTAGE_MS = 2_400;
export const REEL_HERO_AT_MS = 2_600;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const defaultT = (key, values = {}) => String(ko[key] ?? key).replace(/\{([\w.-]+)\}/g, (match, key) => (
  Object.hasOwn(values, key) ? String(values[key]) : match
));
const defaultNumber = (v) => num(v).toLocaleString('ko-KR');

// 우선순위 순서: 이야기 → 탐험 → 돈 → 탈것 → 놀이 → 생활. 앞에서부터 REEL_MAX_CHIPS 개만 쓴다.
const CHIPS = [
  ['chapters', '📖', (s, t, fmt) => num(s.chaptersCleared) && t('finaleChipChapters', { count: fmt(s.chaptersCleared) })],
  ['places', '🗺️', (s, t, fmt) => num(s.placesVisited) && t('finaleChipPlaces', { count: fmt(s.placesVisited) })],
  ['money', '💰', (s, t, fmt) => num(s.totalEarned) && t('finaleChipMoney', { count: fmt(s.totalEarned) })],
  ['cars', '🚗', (s, t, fmt) => (num(s.vehicles) || num(s.drawnRides)) && [num(s.vehicles) && t('finaleChipCars', { count: fmt(s.vehicles) }), num(s.drawnRides) && t('finaleChipDrawnRides', { count: fmt(s.drawnRides) })].filter(Boolean).join(' · ')],
  ['races', '🏁', (s, t, fmt) => num(s.racesFinished) && t('finaleChipRaces', { count: fmt(s.racesFinished), first: num(s.bestRaceRank) === 1 ? t('finaleChipFirstPlace') : '' })],
  ['fish', '🎣', (s, t, fmt) => (num(s.fishCaught) || num(s.fishSold)) && (num(s.fishCaught) ? t('finaleChipFishCaught', { count: fmt(s.fishCaught) }) : t('finaleChipFishSold', { count: fmt(s.fishSold) }))],
  ['business', '🏢', (s, t, fmt) => s.businessName && (num(s.businessSettlements) ? t('finaleChipBusinessSettled', { name: s.businessName, count: fmt(s.businessSettlements) }) : t('finaleChipBusinessRun', { name: s.businessName }))],
  ['homes', '🏠', (s, t, fmt) => (s.premiumApartment ? t('finaleChipPremiumHome') : num(s.homes) && t('finaleChipHomes', { count: fmt(s.homes) }))],
  ['deliveries', '🛵', (s, t, fmt) => num(s.deliveries) && t('finaleChipDeliveries', { count: fmt(s.deliveries) })],
  ['crops', '🥕', (s, t, fmt) => num(s.cropsSold) && t('finaleChipCrops', { count: fmt(s.cropsSold) })],
  ['battle', '🎯', (s, t, fmt) => num(s.battleMatches) && t('finaleChipBattle', { count: fmt(s.battleMatches) })],
  ['days', '📅', (s, t, fmt) => num(s.activeDays) && t('finaleChipDays', { count: fmt(s.activeDays) })],
];

/**
 * 서버 기록 → 애니메이션 내용.
 * @return {{ name, chips: {id, icon, text}[], home: '🏙️'|'🏠'|null, car: string|null, title, subtitle }}
 */
export function buildFinaleRecap(stats = {}, { nickname, t = defaultT, formatNumber = defaultNumber } = {}) {
  const s = stats || {};
  const name = s.nickname || nickname || t('finaleMe');
  const chips = [];
  for (const [id, icon, text] of CHIPS) {
    if (chips.length >= REEL_MAX_CHIPS) break;
    const value = text(s, t, formatNumber);
    if (value) chips.push({ id, icon, text: value });
  }
  // 기록이 하나도 없을 때도 빈 화면 대신 "서울에 도착" 한 칸
  if (!chips.length) chips.push({ id: 'arrival', icon: '🏙️', text: t('finaleChipArrival') });
  const home = s.premiumApartment ? '🏙️' : num(s.homes) ? '🏠' : null;
  const car = num(s.vehicles) || s.firstCar ? '🚗' : num(s.drawnRides) ? '🎨' : null;
  const subtitle = s.premiumApartment || s.businessName ? t('finaleSubtitleRich', { name })
    : home || car ? t('finaleSubtitlePlace', { name }) : t('finaleSubtitleResident', { name });
  return { name, chips, home, car, title: t('finaleTitle'), subtitle };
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
