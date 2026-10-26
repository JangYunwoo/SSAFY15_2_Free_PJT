/**
 * Human touches for the computer drivers (1025 #4, docs/racing/ai-natural-driving.md):
 * the path tracker and the speed controller are exact but twitchy — the steering
 * re-aimed every step (a wheel flick every 9 m in a kart) and the pedals switched
 * between brake and coast several times a second (86-100% of brake applications under 0.3 s).
 * These helpers smooth what the driver does and give each driver a little character:
 * where it brakes and the odd mistake.
 *
 * Randomness is seeded per driver (no Math.random): the same grid drives the same
 * race, and in multiplayer only the host runs the AI (the others get its cars as
 * remote snapshots), so nothing has to agree across machines.
 */

/** Small fast seeded PRNG (mulberry32), uniform in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Steering feedback lag (s) for a car with this top speed (m/s). */
export function steerLag(topSpeed: number): number {
  return topSpeed <= STEER_LAG.slowCarTopSpeed ? STEER_LAG.slowCar : STEER_LAG.fast;
}

/** Moves `cur` toward `target`, at most `up`/s away from zero and `down`/s back toward it. */
export function slew(cur: number, target: number, up: number, down: number, dt: number): number {
  const d = target - cur;
  const away = Math.abs(target) > Math.abs(cur) && Math.sign(target) !== -Math.sign(cur);
  const max = (away ? up : down) * dt;
  return cur + Math.max(-max, Math.min(max, d));
}

/**
 * Steering: first-order lag (s; longer for karts, top speed <= 35 m/s, whose wheel shimmered
 * most — more lag on faster cars ran them wide out of 100-200 km/h corners) on the feedback part (heading + distance off the path; the
 * curvature feedforward passes straight, so turn-in is not late), then a rate limit
 * (full lock per second, back toward centre 1.5x as fast).
 */
export const STEER_LAG = { slowCar: 0.12, fast: 0.06, slowCarTopSpeed: 35 };
export const STEER_RATE = 5;
/** Pedals: how fast each goes on / off (per second), as a foot does. */
export const PEDAL = { brakeOn: 12, brakeOff: 4, throttleOn: 3.5, throttleOff: 9 };
/**
 * Speed error (target - speed, m/s): start braking when this much too fast (as before),
 * let go only once back at or above target. The old controller also let go at -1 m/s, so
 * it flipped brake / coast at one threshold several times a second.
 */
export const BRAKE_START = -1;
export const BRAKE_RELEASE = 0.2;
/**
 * Lane changes: the planned offset heads for its target at LANE_RATE x the gap (1/s, as
 * before) up to LANE_SPEED (m/s), but its lateral speed changes at most LANE_ACCEL (m/s²),
 * or LANE_ACCEL_URGENT when making room alongside or dodging debris.
 */
export const LANE_RATE = 1.5;
export const LANE_SPEED = 6;
export const LANE_ACCEL = 6;
export const LANE_ACCEL_URGENT = 14;

/** Mistakes per braking zone (big stops only), and what each kind does. */
export const MISTAKE = {
  /** Chance per braking zone, at aggression 0 and 1. */
  chance: [0.01, 0.03] as const,
  /** Late brake: braking grip share used for this zone (normal 0.875-0.925). */
  lateBrakeShare: 0.98,
  /** Wide line: extra offset to the outside of the corner (m); half on street circuits. */
  wideOffset: 1.4,
  /** Seconds a mistake lasts (the braking zone and the corner after it). */
  duration: 3.5,
  /** A braking zone counts when the target is at least this share below the current speed. */
  minDrop: 0.2,
};

export interface DriverTraits {
  /** Share of the braking grip planned with — where this driver brakes (higher = later). */
  brakeShare: number;
  /** Chance of a mistake per braking zone. */
  mistakeChance: number;
}

/** A driver's character, from its seed and aggression. Mean brake share stays at the old fixed 0.9. */
export function traitsFor(rand: () => number, aggression: number): DriverTraits {
  const a = Math.min(Math.max(aggression, 0), 1);
  return {
    brakeShare: 0.9 + (rand() - 0.5) * 0.04 + (a - 0.5) * 0.01,
    mistakeChance: MISTAKE.chance[0] + (MISTAKE.chance[1] - MISTAKE.chance[0]) * a,
  };
}

export type MistakeKind = 'lateBrake' | 'wide';

/** Rolls the dice for a new braking zone: null (most of the time) or the mistake to make. */
export function rollMistake(rand: () => number, chance: number): MistakeKind | null {
  if (rand() >= chance) return null;
  return rand() < 0.5 ? 'lateBrake' : 'wide';
}
