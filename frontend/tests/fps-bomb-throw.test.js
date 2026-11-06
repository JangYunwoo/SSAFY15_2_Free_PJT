import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseGlb, accessorBytes} from '../../tools/fps/verify_blueprint_assets.mjs';
import {buildBomb} from '../../tools/fps/build_bomb_throw.mjs';
import {createFpsWorld, FIXED_DT} from '../src/game/fps/core.js';
import {WEAPONS} from '../src/game/fps/weapons.js';

const oldPath = new URL('../public/fps-assets/dongle-lob_bomb-design-v1.glb', import.meta.url);
const newPath = new URL('../public/fps-assets/dongle-lob_bomb-v4.glb', import.meta.url);
const values = (glb, index) => { const b=accessorBytes(glb,index); return Array.from({length:b.length/4},(_,i)=>b.readFloatLE(i*4)); };
function sample(glb, progress) {
 const clip=glb.json.animations.find(a=>a.name==='Throw');
 const result={};
 for(const c of clip.channels) {
  const s=clip.samplers[c.sampler], times=values(glb,s.input), data=values(glb,s.output), width=c.target.path==='rotation'?4:3;
  let i=times.findIndex(t=>t>=progress); if(i<0)i=times.length-1;
  const previous=Math.max(0,i-1), mix=i===previous?0:(progress-times[previous])/(times[i]-times[previous]);
  result[c.target.path]=Array.from({length:width},(_,n)=>data[previous*width+n]*(1-mix)+data[i*width+n]*mix);
 }
 return result;
}
test('derived bomb preserves the archived resources and samples a continuous overhand throw',async()=>{
 const source=await readFile(oldPath), actual=await readFile(newPath), before=parseGlb(source), after=parseGlb(actual);
 assert.deepEqual(actual,buildBomb(source));
 assert.deepEqual(after.bin.subarray(0,before.bin.length),before.bin);
 assert.deepEqual(after.json.nodes,before.json.nodes); assert.deepEqual(after.json.meshes,before.json.meshes);
 for(const animation of before.json.animations.filter(a=>a.name!=='Throw')) assert.deepEqual(after.json.animations.find(a=>a.name===animation.name),animation);
 const rest=sample(after,0), anticipation=sample(after,.25), release=sample(after,.4), recovery=sample(after,.72), end=sample(after,1);
 assert.ok(anticipation.translation[1]>.1 && anticipation.translation[2]>.1);
 assert.ok(release.translation[2]<-.2 && release.translation[2]<anticipation.translation[2]);
 assert.ok(recovery.translation[1]<-.2 && recovery.translation[0]>.1);
 assert.deepEqual(end,rest);
 let prev=sample(after,0);
 for(let i=1;i<=1000;i++){const next=sample(after,i/1000); assert.ok(Math.hypot(...next.translation.map((v,n)=>v-prev.translation[n]))<.01); assert.ok(Math.hypot(...next.rotation.map((v,n)=>v-prev.rotation[n]))<.01); prev=next;}
});

test('bomb release consumes ammo at progress .4 and cancellation consumes nothing',async t=>{
 const world=await createFpsWorld({spawn:{x:0,y:0,z:0,yaw:0},solids:[{id:'floor',x:0,y:-.3,z:0,width:400,height:.6,depth:400}],targets:[]}); t.after(()=>world.dispose());
 world.addPlayer('a'); world.resetPlayer('a',undefined,'lob_bomb');
 const initial=world.player('a').rifle.reserve;
 world.step({a:{fireHeld:true}});
 const windup=Math.ceil(WEAPONS.lob_bomb.projectile.throw.releaseSeconds/FIXED_DT);
 for(let i=0;i<360;i++){ world.step({a:{fireHeld:true}}); assert.equal(world.player('a').rifle.reserve,initial); assert.equal(world.player('a').rifle.throwReleased,false); }
 assert.equal(world.player('a').rifle.phase,'preparing'); assert.equal(world.player('a').rifle.throwProgress,.28);
 for(let i=1;i<windup;i++) world.step({a:{fireHeld:false}});
 const release=world.step({a:{fireHeld:false}}); assert.equal(release.events.filter(e=>e.type==='shot').length,1);
 assert.equal(world.player('a').rifle.throwProgress,.4); assert.equal(world.player('a').rifle.throwReleased,true); assert.equal(world.player('a').rifle.reserve,initial-1);
 world.resetPlayer('a',undefined,'lob_bomb'); world.step({a:{fireHeld:true}}); world.step({a:{fireCancelled:true}});
 for(let i=0;i<windup+2;i++) assert.equal(world.step({a:{}}).events.some(e=>e.type==='shot'),false);
 assert.equal(world.player('a').rifle.reserve,initial); assert.equal(world.player('a').rifle.phase,'ready');
});
