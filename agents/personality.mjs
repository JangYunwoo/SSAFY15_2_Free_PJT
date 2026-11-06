export const STAT_KEYS = ['life', 'story', 'minigame', 'social', 'explore'];

export function statsOf(card = {}) {
  const source = card.stats || {};
  return Object.fromEntries(STAT_KEYS.map((key) => [key, clamp(source[key] ?? 50)]));
}

export function activityWeight(card, activity) {
  const stats = statsOf(card);
  const key = ({
    fishing: 'life', sell: 'life', farming: 'life',
    story: 'story', minigame: 'minigame', chat: 'social', social: 'social', explore: 'explore',
  })[activity] || 'explore';
  return Math.max(1, stats[key]);
}

export function weightedPick(items, weight, rng = Math.random) {
  if (!items.length) return null;
  const weights = items.map((item) => Math.max(0, Number(weight(item)) || 0));
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return items[0];
  let cursor = rng() * total;
  for (let i = 0; i < items.length; i++) {
    cursor -= weights[i];
    if (cursor < 0) return items[i];
  }
  return items.at(-1);
}

function clamp(value) { return Math.max(0, Math.min(100, Math.round(Number(value) || 0))); }
