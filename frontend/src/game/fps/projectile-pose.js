import { getWeapon } from './weapons.js';

export function createProjectilePoseClock() {
  let previous = null;
  return {
    reset() { previous = null; },
    sample(rifle, dt, active = true) {
      const spec = getWeapon(rifle.weaponId)?.projectile;
      const charging = rifle.phase === 'charging' && spec?.chargeSeconds;
      const holding = rifle.phase === 'preparing' && spec?.throw?.holdToAim;
      const throwing = rifle.phase === 'throwing' && spec?.throw;
      if (!charging && !holding && !throwing) { previous = null; return rifle; }
      const field = charging ? 'chargeProgress' : 'throwProgress';
      const source = rifle[field] || 0;
      const timing = spec.throw;
      const rate = charging ? 1 / spec.chargeSeconds : holding ? .4 / timing.windupSeconds
        : rifle.throwReleased ? .6 / timing.followThroughSeconds : timing.holdToAim ? (.4 - timing.holdProgress) / timing.releaseSeconds : .4 / timing.windupSeconds;
      const limit = charging ? 1 : holding ? timing.holdProgress : rifle.throwReleased ? 1 : .399999;
      const identity = `${rifle.weaponId}:${rifle.gestureId}:${rifle.phase}:${Boolean(rifle.throwReleased)}`;
      const delta = active && Number.isFinite(dt) ? Math.max(0, Math.min(.05, dt)) : 0;
      const progress = previous?.identity === identity && source >= previous.source
        ? Math.max(source, Math.min(previous.progress + delta * rate, source + .05 * rate, limit)) : source;
      previous = { identity, source, progress };
      return { ...rifle, [field]: progress, authoritativeProgress: source };
    },
  };
}
