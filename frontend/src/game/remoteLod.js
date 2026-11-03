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

// Network snapshots keep arriving at their normal cadence. Only applying the
// interpolated pose to render transforms is reduced outside the near tier.
export const remoteTransformInterval = remoteAnimationInterval;

export function remoteCrowdPlan(entries, fps = 60) {
  const measured = Number.isFinite(fps) && fps > 0 ? fps : 60;
  const detailBudget = measured < 35 ? 3 : measured < 45 ? 4 : 6;
  const sorted = entries
    .filter((entry) => entry && entry.id != null && Number.isFinite(entry.distance))
    .sort((a, b) => a.distance - b.distance || String(a.id).localeCompare(String(b.id)));
  const crowded = sorted.length > detailBudget;
  return new Map(sorted.map((entry, index) => [entry.id, {
    detailed: !crowded || index < detailBudget || (entry.distance <= 3 && index < detailBudget + 2),
    detailBudget,
  }]));
}
