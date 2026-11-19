// 월드에서 플레이어를 중심으로 그릴 최대 수평 거리 (게임 단위).
export const WORLD_RENDER_DISTANCE = 80;

// 하늘의 구름은 지형 거리 숨김 밖에 있어도 그려야 한다.
export function isWorldSkyObject(object) {
  return object.userData?.skyLayer === true;
}

// The first tutorial moves the camera away from the player. Player-centred
// horizon culling would remove the very location the cutscene is showing.
// 남산서울타워 전망대(tour.js)도 카메라가 주인공에서 멀리 떨어진 곳을 보므로 끈다
//  (2026-11-05: 롯데월드타워 둘레 잠실 빌딩이 80단위 밖이라 통째로 비어 보였음 · 전망 중엔 타이틀처럼 섬 전체를 그림)
export function usesWorldHorizon(mode, firstTutorialPhase, touring = false, distanceLimitEnabled = true) {
  return distanceLimitEnabled && mode === 'world' && firstTutorialPhase !== 'cutscene' && !touring;
}

// Keep a whole model when any part of its bounding sphere reaches the limit.
export function beyondDistance(x, z, radius, originX, originZ, limit) {
  const reach = limit + radius;
  return (x - originX) ** 2 + (z - originZ) ** 2 > reach ** 2;
}
