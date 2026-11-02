export const ROULETTE_DEMO_MS = 5200;

export function rouletteDemoAngle(elapsed, from) {
  const progress = Math.max(0, Math.min(1, elapsed / ROULETTE_DEMO_MS));
  return from + (Math.PI * 12 + Math.PI * 2 * 7 / 30) * (1 - (1 - progress) ** 3);
}

export function createRouletteMotionPreview(model) {
  const wheel = model.getObjectByName('RouletteWheel');
  if (!wheel) throw new Error('RouletteWheel node is required for the rotation preview');
  let started = null, from = 0;
  return {
    start(now) { if (started !== null) return; from = wheel.rotation.z; started = now; },
    update(now) {
      if (started === null) return false;
      wheel.rotation.z = rouletteDemoAngle(now - started, from);
      if (now - started >= ROULETTE_DEMO_MS) { started = null; return false; }
      return true;
    },
  };
}
