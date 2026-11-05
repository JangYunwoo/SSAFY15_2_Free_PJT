// 🎬 피날레 5초 애니메이션 (1101 #22): 지금까지 한 일 몽타주 → 성공한 지금 모습 (내 캐릭터 · 집 · 차 · 꽃가루)
//  - 기록은 서버 값만 쓴다 (GET /finale/recap 또는 본편 완료 때 얼린 스냅샷). 기록이 없는 칸은 빼고, 0 · 빈 값은 보여 주지 않는다.
//  - 순수 함수만 (화면은 FinaleReel.jsx). 시간표도 여기서 정해 테스트한다.

import { i18n } from '../i18n.js';
import { localizeBusinessName } from '../i18n/storyContent.js';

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

// 우선순위 순서: 이야기 → 탐험 → 돈 → 탈것 → 놀이 → 생활. 앞에서부터 REEL_MAX_CHIPS 개만 쓴다. 글은 finale* 번역 키.
const count = (key, value, values = {}) => i18n.tn(key, num(value), { n: fmt(value), ...values });
const CHIPS = [
  ['chapters', '📖', (s) => num(s.chaptersCleared) && count('finaleChipChapters', s.chaptersCleared)],
  ['places', '🗺️', (s) => num(s.placesVisited) && count('finaleChipPlaces', s.placesVisited)],
  ['money', '💰', (s) => num(s.totalEarned) && i18n.t('finaleChipMoney', { n: fmt(s.totalEarned) })],
  ['cars', '🚗', (s) => (num(s.vehicles) || num(s.drawnRides)) && [num(s.vehicles) && count('finaleVehicles', s.vehicles), num(s.drawnRides) && count('finaleChipDrawn', s.drawnRides)].filter(Boolean).join(' · ')],
  ['races', '🏁', (s) => num(s.racesFinished) && count('finaleRaces', s.racesFinished, { best: num(s.bestRaceRank) === 1 ? i18n.t('finaleChipFirst') : '' })],
  ['fish', '🎣', (s) => (num(s.fishCaught) || num(s.fishSold)) && (num(s.fishCaught) ? i18n.t('finaleChipFish', { n: fmt(s.fishCaught) }) : count('finaleFishSold', s.fishSold))],
  ['business', '🏢', (s) => s.businessName && (num(s.businessSettlements)
    ? count('finaleChipBusinessSettled', s.businessSettlements, { name: localizeBusinessName(s.businessName, i18n.get()) })
    : i18n.t('finaleBusinessRun', { name: localizeBusinessName(s.businessName, i18n.get()) }))],
  ['homes', '🏠', (s) => (s.premiumApartment ? i18n.t('finaleChipPenthouse') : num(s.homes) && count('finaleChipHomes', s.homes))],
  ['deliveries', '🛵', (s) => num(s.deliveries) && count('finaleDeliveries', s.deliveries)],
  ['crops', '🥕', (s) => num(s.cropsSold) && count('finaleCropsSold', s.cropsSold)],
  ['battle', '🎯', (s) => num(s.battleMatches) && count('finaleBattles', s.battleMatches, { best: '' })],
  ['days', '📅', (s) => num(s.activeDays) && count('finaleActiveDays', s.activeDays)],
];

/**
 * 서버 기록 → 애니메이션 내용.
 * @return {{ name, chips: {id, icon, text}[], home: '🏙️'|'🏠'|null, car: string|null, title, subtitle }}
 */
export function buildFinaleRecap(stats = {}, { nickname } = {}) {
  const s = stats || {};
  const name = s.nickname || nickname || i18n.t('finaleMe');
  const chips = [];
  for (const [id, icon, text] of CHIPS) {
    if (chips.length >= REEL_MAX_CHIPS) break;
    const t = text(s);
    if (t) chips.push({ id, icon, text: t });
  }
  // 기록이 하나도 없을 때도 빈 화면 대신 "서울에 도착" 한 칸
  if (!chips.length) chips.push({ id: 'arrival', icon: '🏙️', text: i18n.t('finaleChipArrival') });
  const home = s.premiumApartment ? '🏙️' : num(s.homes) ? '🏠' : null;
  const car = num(s.vehicles) || s.firstCar ? '🚗' : num(s.drawnRides) ? '🎨' : null;
  const subtitle = i18n.t(s.premiumApartment || s.businessName ? 'finaleSubtitleRich' : home || car ? 'finaleSubtitleHome' : 'finaleSubtitleResident', { name });
  return { name, chips, home, car, title: i18n.t('finaleTitle'), subtitle };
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
