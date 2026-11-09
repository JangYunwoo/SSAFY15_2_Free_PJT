export const STAT_KEYS = ['life', 'story', 'minigame', 'social', 'explore'];
export const LEARNED_RANGES = {
  life: [6, 56], story: [20, 70], minigame: [6, 56], social: [12, 62], explore: [22, 72],
};

export function statsOf(card = {}) {
  const source = card.stats || generatedStats(card.loginId || card.nickname || 'agent');
  return Object.fromEntries(STAT_KEYS.map((key) => [key, clamp(source[key] ?? 50)]));
}

export function generatedStats(seed) {
  const rng = seeded(seed);
  return Object.fromEntries(STAT_KEYS.map((key) => {
    const [min, max] = LEARNED_RANGES[key];
    return [key, Math.round(min + (max - min) * rng())];
  }));
}

export function withPersonality(card) {
  return { ...card, stats: statsOf(card), personalitySource: card.stats ? 'card' : 'learned-range' };
}

export function activityWeight(card, activity) {
  const stats = statsOf(card);
  const key = ({
    fishing: 'life', sell: 'life', farming: 'life', construction: 'life',
    story: 'story', minigame: 'minigame', battle: 'minigame', chat: 'social', social: 'social', together: 'social', invite: 'social', explore: 'explore',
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

function seeded(text) {
  let state = 2166136261;
  for (const ch of String(text)) { state ^= ch.codePointAt(0); state = Math.imul(state, 16777619); }
  return () => { state += 0x6D2B79F5; let x = state; x = Math.imul(x ^ x >>> 15, x | 1); x ^= x + Math.imul(x ^ x >>> 7, x | 61); return ((x ^ x >>> 14) >>> 0) / 4294967296; };
}
