// The fishing phase is sent only when it changes (and occasionally refreshed).
// Reconstruct the short arm/bobber motion locally instead of streaming each frame.
const CAST_DISTANCE = 10;
const clamp01 = (value) => Math.max(0, Math.min(1, value));

export function remoteFishingPose(phase, elapsed, t) {
  const age = Math.max(0, elapsed);
  switch (phase) {
    case 'charge': return { arm: -1.4 - 1.3 * clamp01(age / 1.2), distance: 0, lift: 0 };
    case 'fly': {
      const k = clamp01(age / 0.6);
      return { arm: -0.5 - 0.5 * k, distance: CAST_DISTANCE * k, lift: Math.sin(k * Math.PI) * 1.2 };
    }
    case 'wait': return { arm: -1, distance: CAST_DISTANCE, lift: 0 };
    case 'bite': return { arm: -1, distance: CAST_DISTANCE, lift: -0.12 + Math.sin(t * 30) * 0.04 };
    case 'reel': return { arm: -1.2 + Math.sin(t * 20) * 0.08, distance: CAST_DISTANCE, lift: 0 };
    case 'claim': return { arm: -1.2, distance: CAST_DISTANCE, lift: 0 };
    case 'retrieve': return { arm: -0.9, distance: CAST_DISTANCE * (1 - clamp01(age / 0.45)), lift: Math.sin(clamp01(age / 0.45) * Math.PI) * 0.6 };
    default: return { arm: -0.9, distance: 0, lift: 0 }; // ready/caught/off
  }
}
