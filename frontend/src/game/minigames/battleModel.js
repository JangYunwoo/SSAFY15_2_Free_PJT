import RULES from '../../../../shared/battle-rules.json' with { type: 'json' };
import {battlePositionBlocked,obstaclesAlong,obstacleHit} from './battleObstacles.js';
import {battleHeight,battleGroundHit} from './battleTerrain.js';
import {moveBattleMotion,battleEyeHeight} from './battleLocomotion.js';
export { RULES as BATTLE_RULES };
export const battleCategory = (id) => RULES.categories[id] || null;
export function battleWalkable(x, z) {
  return Math.abs(x) <= 109.5 && Math.abs(z) <= 109.5 && !battlePositionBlocked(x,z);
}
export function moveBattle(position, input, dt = .05) {
  return moveBattleMotion(position,input,dt);
}
export function reconcileBattle(authoritative, pending) {
  return pending.filter((p) => p.seq > authoritative.ack).reduce((pos, cmd) => moveBattle(pos, cmd.input, cmd.dt), { ...authoritative });
}
export function nearestBattleLoot(room, me) {
  return nearbyBattleLoot(room,me)[0]||null;
}
export function battleSight(a,b) {
  const from={x:a.x,y:battleHeight(a.x,a.z)+(a.lift||0)+battleEyeHeight(a),z:a.z},to={x:b.x,y:battleHeight(b.x,b.z)+.18,z:b.z};
  return !Number.isFinite(battleGroundHit(from,to))&&![...obstaclesAlong(from,to)].some(c=>Number.isFinite(obstacleHit(from,to,c)));
}
export function nearbyBattleLoot(room,me) {
  if(!me?.alive)return [];
  return (room?.loot||[]).filter(item=>Math.hypot(item.x-me.x,item.z-me.z)<=2.6&&battleSight(me,item))
    .sort((a,b)=>Math.hypot(a.x-me.x,a.z-me.z)-Math.hypot(b.x-me.x,b.z-me.z)||a.id-b.id);
}
export function battleUpgradeLabel(kind, gun) {
  const level = gun?.mods?.[kind] || 0;
  const name = { power: '위력', reload: '장전', stable: '안정' }[kind] || kind;
  return name + ' ' + level + ' → ' + (level + 1) + ' · ' + ({ power: '피해 +', reload: '장전 시간 -', stable: '최대 퍼짐 -' }[kind] || '') + ((level + 1) * 10) + '%';
}
