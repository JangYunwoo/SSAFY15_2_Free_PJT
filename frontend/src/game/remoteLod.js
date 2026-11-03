export const REMOTE_LOD = Object.freeze({ NEAR: 'near', MID: 'mid', FAR: 'far' });

// Distance stays primary. Low measured FPS tightens expensive ranges in crowds.
export function remoteLodAt(distance, fps = 60) {
  const measured = Number.isFinite(fps) && fps > 0 ? fps : 60;
  const near = measured < 35 ? 12 : measured < 45 ? 18 : 28;
  const far = measured < 35 ? 28 : measured < 45 ? 38 : 55;
  if (distance <= near) return REMOTE_LOD.NEAR;
  if (distance <= far) return REMOTE_LOD.MID;
  return REMOTE_LOD.FAR;
}

export function remoteAnimationInterval(lod) {
  if (lod === REMOTE_LOD.FAR) return 1 / 8;
  if (lod === REMOTE_LOD.MID) return 1 / 20;
  return 0;
}
