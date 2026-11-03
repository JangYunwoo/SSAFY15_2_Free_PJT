export const WORLD_TARGET_FPS = 55;
export const WORLD_SLOW_SAMPLES = 2;
export const WORLD_MIN_PIXEL_RATIO = 1;
export const WORLD_PIXEL_RATIO_STEP = 0.25;

export function sampleWorldResolution({ fps, span, pixelRatio, slowSamples, active }) {
  if (!active || span > 1500) return { pixelRatio, slowSamples: 0, changed: false };

  const nextSlowSamples = fps < WORLD_TARGET_FPS ? slowSamples + 1 : 0;
  if (nextSlowSamples < WORLD_SLOW_SAMPLES || pixelRatio <= WORLD_MIN_PIXEL_RATIO) {
    return { pixelRatio, slowSamples: nextSlowSamples, changed: false };
  }

  return {
    pixelRatio: Math.max(WORLD_MIN_PIXEL_RATIO, pixelRatio - WORLD_PIXEL_RATIO_STEP),
    slowSamples: 0,
    changed: true,
  };
}
