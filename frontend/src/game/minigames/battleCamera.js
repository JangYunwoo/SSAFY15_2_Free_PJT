import {battleHeight,battleGroundHit} from './battleTerrain.js';
import {obstacleHit,obstaclesAlong,BATTLE_OBSTACLES} from './battleObstacles.js';
import {battleEyeHeight} from './battleLocomotion.js';
import {traceBattleBody} from './battleHitboxes.js';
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
const bounds = (c, padding = 0) => [{ x: c.x-c.width/2-padding, y: battleHeight(c.x,c.z)-padding, z: c.z-c.depth/2-padding }, { x: c.x+c.width/2+padding, y: battleHeight(c.x,c.z)+c.height+padding, z: c.z+c.depth/2+padding }];

/** Presentation only: both views aim along the same canonical server ray. */
export function battleCameraFrame(player, yaw, pitch, covers, players = [], observerId, range = 85, shoulder = 1) {
  const eye = { x: player.x, y: battleHeight(player.x,player.z)+(player.lift||0)+battleEyeHeight(player), z: player.z };
  const forward = { x: Math.sin(yaw)*Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw)*Math.cos(pitch) };
  const end = { x: eye.x+forward.x*range, y: eye.y+forward.y*range, z: eye.z+forward.z*range };
  let aimHit = 1;
  for (const cover of covers===BATTLE_OBSTACLES?obstaclesAlong(eye,end):covers) aimHit = Math.min(aimHit, obstacleHit(eye,end,cover));
  for (const p of players) if (p.id !== observerId && p.alive && p.visible) {
    const hit=traceBattleBody(eye,end,p);if(hit)aimHit=Math.min(aimHit,hit.t);
  }
  aimHit = Math.min(aimHit,battleGroundHit(eye,end));
  const target = mix(eye, end, aimHit);
  const desired = {
    x: eye.x-forward.x*3.8+Math.cos(yaw)*.65*shoulder-Math.sin(yaw)*Math.sin(pitch)*.4,
    y: Math.max(.25, eye.y-forward.y*3.8+Math.cos(pitch)*.4),
    z: eye.z-forward.z*3.8+Math.sin(yaw)*.65*shoulder+Math.cos(yaw)*Math.sin(pitch)*.4
  };
  desired.x = Math.max(-109.65, Math.min(109.65, desired.x)); desired.z = Math.max(-109.65, Math.min(109.65, desired.z));
  let cameraHit = 1;
  for (const cover of covers===BATTLE_OBSTACLES?obstaclesAlong(eye,desired):covers) cameraHit = Math.min(cameraHit, obstacleHit(eye,desired,cover,.18));
  cameraHit=Math.min(cameraHit,battleGroundHit({...eye,y:eye.y-.20},{...desired,y:desired.y-.20}));
  const length = Math.hypot(desired.x-eye.x, desired.y-eye.y, desired.z-eye.z);
  const position = mix(eye, desired, Math.max(0, cameraHit-(cameraHit < 1 ? .08/length : 0)));
  position.y=Math.max(position.y,battleHeight(position.x,position.z)+.25);
  return { eye, position, target, distance: Math.hypot(position.x-eye.x, position.y-eye.y, position.z-eye.z) };
}
/** Contract on obstruction immediately; recover along the collision-checked ray. */
export function easeBattleCamera(frame,previous,dt){
  if(!Number.isFinite(previous)||previous>=frame.distance)return frame;
  const distance=previous+(frame.distance-previous)*(1-Math.exp(-9*Math.max(0,dt)));
  return {...frame,distance,position:mix(frame.eye,frame.position,distance/Math.max(.001,frame.distance))};
}
export function cameraBodyOpacity(distance){const t=Math.max(0,Math.min(1,(distance-1.15)/1.5));return t*t*(3-2*t);}
