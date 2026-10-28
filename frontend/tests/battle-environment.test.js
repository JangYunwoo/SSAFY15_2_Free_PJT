import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {battleHeight,setBattleTerrain} from '../src/game/minigames/battleTerrain.js';
import {BATTLE_RULES as RULES,battleWalkable} from '../src/game/minigames/battleModel.js';
import {obstacleHit,obstaclesAlong} from '../src/game/minigames/battleObstacles.js';
const field=JSON.parse(fs.readFileSync(new URL('../../shared/battle-terrain.json',import.meta.url)));setBattleTerrain(field);
const env=RULES.map.environment;
function point(p,x,z,y=1.25){const c=Math.cos(p.rotationY),s=Math.sin(p.rotationY),px=p.x+x*c+z*s,pz=p.z-x*s+z*c;return {x:px,y:battleHeight(px,pz)+y,z:pz};}
function hit(a,b){return Math.min(Infinity,...[...obstaclesAlong(a,b)].map(c=>obstacleHit(a,b,c)));}
test('all authored buildings have open doors, blocking walls, and shooting windows',()=>{for(const p of env.pois){const d=p.localDepth,w=p.localWidth;assert.equal(hit(point(p,0,d/2+2),point(p,0,-d/2-2)),Infinity,p.id);for(let z=-d/2-2;z<=d/2+2;z+=.2)assert.ok(battleWalkable(point(p,0,z).x,point(p,0,z).z),p.id);assert.ok(Number.isFinite(hit(point(p,3,d/2+2),point(p,3,d/2-2))));assert.equal(hit(point(p,w/2+1,d/4,1.5),point(p,w/2-1,d/4,1.5)),Infinity);assert.equal(battleWalkable(point(p,w/2,d/4).x,point(p,w/2,d/4).z),false);}});
test('all 4 to 8 player spawn and first-gun routes remain open',()=>{for(let n=4;n<=8;n++)for(let i=0;i<n;i++){const a=i*2*Math.PI/n,r=n===4?60:80;for(let distance=0;distance<=5;distance+=.25)assert.ok(battleWalkable(Math.cos(a)*r-Math.sin(a)*distance,Math.sin(a)*r+Math.cos(a)*distance),`n=${n} spawn=${i}`);}});
test('rock convex hull rejects an empty bounding-box corner and trunk blocks but canopy does not',()=>{const rock=RULES.map.blockers.find(c=>c.kind==='rock'),x=rock.x+rock.width*.49,z=rock.z+rock.depth*.49;assert.equal(obstacleHit({x,y:rock.baseY-1,z},{x,y:rock.baseY+rock.height+1,z},rock),Infinity);const tree=RULES.map.blockers.find(c=>c.kind==='tree');assert.ok(Number.isFinite(obstacleHit({x:tree.x-2,y:tree.baseY+1.25,z:tree.z},{x:tree.x+2,y:tree.baseY+1.25,z:tree.z},tree)));assert.equal(obstacleHit({x:tree.x-2,y:tree.baseY+7,z:tree.z},{x:tree.x+2,y:tree.baseY+7,z:tree.z},tree),Infinity);});
