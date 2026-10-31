export const SLOT_MOTION = Object.freeze({
  A: Object.freeze({ minimumMs: 600, staggerMs: 180, settleMs: 800, speed: .78 }),
  B: Object.freeze({ minimumMs: 950, staggerMs: 240, settleMs: 950, speed: .72 }),
  C: Object.freeze({ minimumMs: 320, staggerMs: 100, settleMs: 560, speed: .9 }),
});

export function slotReelFrame({ elapsed, receivedElapsed, index, digit, from = -252, variant = 'A', reducedMotion = false }) {
  if (reducedMotion) return { angle: digit == null ? from : -digit * 36, settled: digit != null };
  const motion = SLOT_MOTION[variant];
  const stopAt = Math.max(motion.minimumMs, receivedElapsed ?? Infinity) + index * motion.staggerMs;
  if (digit == null || elapsed < stopAt) return { angle: from - Math.max(0, elapsed) * motion.speed, settled: false };
  const startAngle = from - stopAt * motion.speed;
  const desired = -digit * 36;
  const delta = ((startAngle - desired) % 360 + 360) % 360;
  const endAngle = startAngle - 720 - delta;
  const progress = Math.max(0, Math.min(1, (elapsed - stopAt) / motion.settleMs));
  return { angle: startAngle + (endAngle - startAngle) * (1 - (1 - progress) ** 3), settled: progress === 1 };
}

export function slotNetPayout(result) {
  return result.payout - result.wager;
}
