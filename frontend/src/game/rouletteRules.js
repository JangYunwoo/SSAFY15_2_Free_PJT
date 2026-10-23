// Thirty equal-sized visible sectors. The server selects a weighted outcome,
// then maps it to a sector of that outcome for the animation.
export const ROULETTE_MULTIPLIERS = Object.freeze(Array.from({ length: 30 }, (_, index) => ({
  0: 20, 4: 1, 7: 5, 10: 1, 13: 3, 15: 10,
  18: 1, 20: 1, 22: 3, 25: 1, 27: 1, 29: 1,
})[index] ?? 0));

// Integer weights out of 1000. Expected return = 0.82 wager units.
export const ROULETTE_ODDS = Object.freeze([
  { multiplier: 0, weight: 625 },
  { multiplier: 1, weight: 260 },
  { multiplier: 3, weight: 70 },
  { multiplier: 5, weight: 30 },
  { multiplier: 10, weight: 10 },
  { multiplier: 20, weight: 5 },
].map((entry) => Object.freeze(entry)));
export const ROULETTE_TOTAL_WEIGHT = ROULETTE_ODDS.reduce((total, entry) => total + entry.weight, 0);
export const ROULETTE_EXPECTED_RETURN = ROULETTE_ODDS.reduce(
  (total, entry) => total + entry.multiplier * entry.weight, 0,
) / ROULETTE_TOTAL_WEIGHT;
