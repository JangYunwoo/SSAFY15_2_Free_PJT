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

/**
 * 일반 대화는 섬에서 서버가 자연스럽게 갱신한다. 반면 시연용 조용한 동행은
 * 63빌딩 같은 게임을 마친 뒤 섬으로 복귀한 순간에도 한 번 더 확인해야
 * 기존 따라가기 계획을 다시 열 수 있다.
 */
export function shouldKeepCompanionSession({ enabled, session, mode, online }) {
  if (!enabled || !session?.sessionId || !online) return false;
  return session.silent === true || !['world', 'interior'].includes(mode);
}
