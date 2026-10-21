export const WALK_SPEED = 4.2;
export const SPRINT_MULTIPLIER = 4;
export const CAR_TURBO_MULTIPLIER = 2.5;
export const EXPRESS_ROAD_MULTIPLIER = 1.5;
export const MAX_MOVEMENT_STEP = 0.25;

export function isShiftHeld(keys) {
  return keys.has('ShiftLeft') || keys.has('ShiftRight');
}

export function walkSpeed(keys) {
  return WALK_SPEED * (isShiftHeld(keys) ? SPRINT_MULTIPLIER : 1);
}

export function carSpeedLimit(physics, { turbo = false, express = false, road = true } = {}) {
  const base = turbo ? physics.boostSpeed * CAR_TURBO_MULTIPLIER : physics.maxSpeed;
  return base * (express ? EXPRESS_ROAD_MULTIPLIER : road ? 1 : physics.offroad);
}

export function movementSteps(distance) {
  return Math.max(1, Math.ceil(Math.abs(distance) / MAX_MOVEMENT_STEP));
}
