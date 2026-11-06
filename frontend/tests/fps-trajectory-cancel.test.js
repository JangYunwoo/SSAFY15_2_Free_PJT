import test from 'node:test';
import assert from 'node:assert/strict';
import {createFpsWorld,FIXED_DT} from '../src/game/fps/core.js';
import {WEAPONS} from '../src/game/fps/weapons.js';
const map={spawn:{x:0,y:0,z:0,yaw:0},solids:[{id:'floor',x:0,y:-.3,z:0,width:40,height:.6,depth:40}],targets:[]};
const step=(w,n,input)=>{for(let i=0;i<n;i++)w.step({a:input})};
async function ready(t){const w=await createFpsWorld(map);t.after(()=>w.dispose());w.addPlayer('a');w.resetPlayer('a',undefined,'lob_bomb');step(w,30,{});return w}

test('cancelling an unthrown bomb permits the next press immediately without imposing shot cooldown',async t=>{
 for(const action of ['cancel','pause']){
  const w=await ready(t);step(w,1,{fireHeld:true});
  if(action==='pause')w.cancelPreparedAttacks();else step(w,1,action==='cancel'?{fireCancelled:true}:{reloadPressed:true});
  step(w,1,{fireHeld:false});step(w,120,{fireHeld:true});
  assert.equal(w.player('a').rifle.phase,'preparing',action);
  assert.equal(w.player('a').stats.shots,0);assert.equal(w.player('a').rifle.reserve,15);
 }
});

test('a real bomb launch starts cadence after a long hold and cancellation cannot clear a previous launch cooldown',async t=>{
 const w=await ready(t);step(w,240,{fireHeld:true});
 assert.equal(w.checkpoint('a').arsenal.cooldown,0);
 const releaseTicks=Math.ceil(WEAPONS.lob_bomb.projectile.throw.releaseSeconds/FIXED_DT);
 step(w,releaseTicks,{fireHeld:false});assert.equal(w.player('a').stats.shots,1);
 assert.equal(w.checkpoint('a').arsenal.cooldown,WEAPONS.lob_bomb.shotInterval);
 step(w,1,{fireCancelled:true});assert.ok(w.checkpoint('a').arsenal.cooldown>0);
 step(w,30,{fireHeld:true});assert.equal(w.player('a').stats.shots,1);assert.equal(w.player('a').rifle.phase,'ready');
 step(w,100,{fireHeld:false});step(w,1,{fireHeld:true});assert.equal(w.player('a').rifle.phase,'preparing');
});


test('every pre-launch swing cancellation permits the next fresh grenade hold immediately',async t=>{
 const releaseTicks=Math.ceil(WEAPONS.lob_bomb.projectile.throw.releaseSeconds/FIXED_DT);
 for(let tick=1;tick<releaseTicks;tick++)for(const action of ['cancel','pause']){
  const w=await ready(t);step(w,20,{fireHeld:true});step(w,tick,{fireHeld:false});
  assert.equal(w.player('a').stats.shots,0);assert.equal(w.checkpoint('a').arsenal.cooldown,0);
  if(action==='pause')w.cancelPreparedAttacks();else step(w,1,action==='cancel'?{fireCancelled:true}:{reloadPressed:true});
  step(w,1,{fireHeld:false});step(w,1,{fireHeld:true});
  assert.equal(w.player('a').rifle.phase,'preparing',`${tick}/${action}`);
  assert.equal(w.player('a').stats.shots,0);assert.equal(w.player('a').rifle.reserve,15);
 }
});

test('all fifteen bombs throw from the reserve without reload and an empty pool rejects another throw', async t => {
 const w = await ready(t);
 const releaseTicks = Math.ceil(WEAPONS.lob_bomb.projectile.throw.releaseSeconds / FIXED_DT);
 for (let count = 0; count < 15; count++) {
  step(w, 1, { fireHeld: true, reloadPressed: true });
  assert.equal(w.player('a').rifle.phase, 'preparing');
  step(w, releaseTicks, { fireHeld: false, reloadPressed: true });
  assert.equal(w.player('a').rifle.reserve, 14 - count);
  assert.equal(w.player('a').rifle.magazine, null);
  assert.equal(w.player('a').stats.shots, count + 1);
  step(w, 150, {});
 }
 const empty = w.step({ a: { fireHeld: true, reloadPressed: true } });
 assert.equal(w.player('a').rifle.reserve, 0);
 assert.equal(w.player('a').rifle.phase, 'ready');
 assert.equal(w.player('a').stats.shots, 15);
 assert.equal(empty.events.filter(event => event.type === 'empty').length, 1);
 assert.equal(empty.events.some(event => event.type.startsWith('reload-')), false);
});
