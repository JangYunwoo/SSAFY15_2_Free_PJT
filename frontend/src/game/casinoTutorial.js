import { i18n } from '../i18n.js';

const STORAGE_PREFIX = 'seoulisland.casinoTutorial.v2';

// 제목 · 문장은 고를 때마다 지금 언어로 읽는다 (getter).
const tutorial = (id, prefix, icon, count) => Object.freeze({
  id, icon,
  get title() { return i18n.t(`${prefix}Title`); },
  get lines() { return Object.freeze(Array.from({ length: count }, (_, index) => i18n.t(`${prefix}Line${index + 1}`))); },
});

export const CASINO_TUTORIAL_STEPS = Object.freeze([
  tutorial('slot', 'casinoTutorialSlot', '🎰', 3),
  tutorial('roulette', 'casinoTutorialRoulette', '🎡', 4),
  tutorial('roulette-floor', 'casinoTutorialFloor', '🎡', 4),
]);

export function casinoTutorialKey(player, game) {
  return `${STORAGE_PREFIX}:${player?.member && player.id ? `member:${player.id}` : 'guest'}:${game === 'slot' ? 'slot-chips-v1' : game}`;
}

export function hasSeenCasinoTutorial(player, game, storage = globalThis) {
  try { return (storage.localStorage ?? storage).getItem(casinoTutorialKey(player, game)) === 'done'; }
  catch { return false; }
}

export function markCasinoTutorialSeen(player, game, storage = globalThis) {
  try { (storage.localStorage ?? storage).setItem(casinoTutorialKey(player, game), 'done'); }
  catch { /* 저장소를 못 써도 현재 플레이는 계속한다. */ }
}
