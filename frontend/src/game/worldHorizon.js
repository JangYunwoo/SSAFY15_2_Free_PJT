// 월드에서 플레이어를 중심으로 그릴 최대 수평 거리 (게임 단위).
export const WORLD_RENDER_DISTANCE = 80;

// The first tutorial moves the camera away from the player. Player-centred
// horizon culling would remove the very location the cutscene is showing.
export function usesWorldHorizon(mode, firstTutorialPhase) {
  return mode === 'world' && firstTutorialPhase !== 'cutscene';
}

// Keep a whole model when any part of its bounding sphere reaches the limit.
export function beyondDistance(x, z, radius, originX, originZ, limit) {
  const reach = limit + radius;
  return (x - originX) ** 2 + (z - originZ) ** 2 > reach ** 2;
}
