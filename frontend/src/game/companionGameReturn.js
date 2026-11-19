const OFFSETS = [
  [1.55, 1.1], [-1.55, 1.1], [1.65, -1.05], [-1.65, -1.05],
];

/** 게임을 마치고 나온 동행 NPC가 플레이어와 겹치지 않고 입구 앞에 설 자리. */
export function companionGameReturnSpot(player, snap) {
  if (!Number.isFinite(player?.x) || !Number.isFinite(player?.z) || typeof snap !== 'function') return null;
  for (const [dx, dz] of OFFSETS) {
    const spot = snap({ x: player.x + dx, z: player.z + dz });
    if (Number.isFinite(spot?.x) && Number.isFinite(spot?.z) && Math.hypot(spot.x - player.x, spot.z - player.z) >= 0.8) return spot;
  }
  return null;
}
