import {BATTLE_OBSTACLES,obstaclesAlong,obstacleHit} from './battleObstacles.js';
import {battleHeight,battleGroundHit} from './battleTerrain.js';
/** Labels need both server visibility and an unobstructed camera-to-body segment. */
export function battleLabelVisible(camera,p,covers=BATTLE_OBSTACLES){
 if(!p?.visible||!p.alive)return false;
 const end={x:p.x,y:battleHeight(p.x,p.z)+(p.lift||0)+(p.crouched?.65:1.05),z:p.z};
 if(Number.isFinite(battleGroundHit(camera,end)))return false;
 for(const cover of covers===BATTLE_OBSTACLES?obstaclesAlong(camera,end):covers)if(Number.isFinite(obstacleHit(camera,end,cover)))return false;
 return true;
}
