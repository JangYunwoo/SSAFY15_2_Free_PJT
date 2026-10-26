const hitBox = (a, b, lo, hi) => {
  let near = 0, far = 1;
  for (const axis of ['x', 'y', 'z']) {
    const delta = b[axis] - a[axis];
    if (Math.abs(delta) < 1e-9) { if (a[axis] < lo[axis] || a[axis] > hi[axis]) return Infinity; continue; }
    const t1 = (lo[axis] - a[axis]) / delta, t2 = (hi[axis] - a[axis]) / delta;
    near = Math.max(near, Math.min(t1, t2)); far = Math.min(far, Math.max(t1, t2));
    if (near > far) return Infinity;
  }
  return near;
};
const mix = (a, b, t) => Object.fromEntries(['x', 'y', 'z'].map(k => [k, a[k] + (b[k] - a[k]) * t]));
const bounds = (c, padding = 0) => [{ x: c.x-c.width/2-padding, y: -padding, z: c.z-c.depth/2-padding }, { x: c.x+c.width/2+padding, y: c.height+padding, z: c.z+c.depth/2+padding }];

/** Presentation only: both views aim along the same canonical server ray. */
export function battleCameraFrame(player, yaw, pitch, covers, players = [], observerId, range = 85) {
  const eye = { x: player.x, y: 1.25, z: player.z };
  const forward = { x: Math.sin(yaw)*Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw)*Math.cos(pitch) };
  const end = { x: eye.x+forward.x*range, y: eye.y+forward.y*range, z: eye.z+forward.z*range };
  let aimHit = 1;
  for (const cover of covers) aimHit = Math.min(aimHit, hitBox(eye, end, ...bounds(cover)));
  for (const p of players) if (p.id !== observerId && p.alive && p.visible) {
    aimHit = Math.min(aimHit, hitBox(eye, end, { x:p.x-.4,y:0,z:p.z-.4 }, { x:p.x+.4,y:1.7,z:p.z+.4 }));
  }
  if (end.y < 0) aimHit = Math.min(aimHit, eye.y/(eye.y-end.y));
  const target = mix(eye, end, aimHit);
  const desired = {
    x: eye.x-forward.x*3.8+Math.cos(yaw)*.65-Math.sin(yaw)*Math.sin(pitch)*.4,
    y: Math.max(.25, eye.y-forward.y*3.8+Math.cos(pitch)*.4),
    z: eye.z-forward.z*3.8+Math.sin(yaw)*.65+Math.cos(yaw)*Math.sin(pitch)*.4
  };
  desired.x = Math.max(-109.65, Math.min(109.65, desired.x)); desired.z = Math.max(-109.65, Math.min(109.65, desired.z));
  let cameraHit = 1;
  for (const cover of covers) cameraHit = Math.min(cameraHit, hitBox(eye, desired, ...bounds(cover, .18)));
  const length = Math.hypot(desired.x-eye.x, desired.y-eye.y, desired.z-eye.z);
  const position = mix(eye, desired, Math.max(0, cameraHit-(cameraHit < 1 ? .08/length : 0)));
  return { eye, position, target, distance: Math.hypot(position.x-eye.x, position.y-eye.y, position.z-eye.z) };
}
