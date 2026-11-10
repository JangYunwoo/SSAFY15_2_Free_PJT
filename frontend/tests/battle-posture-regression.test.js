import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Vector3} from 'three';
import {createFpsWorld} from '../src/game/fps/core.js';
import {compactQueuedInputs} from '../src/game/fps/duel.js';
import {animateFpsAvatar} from '../src/game/fps/avatar-pose.js';

const frames=(count,weaponId='rifle')=>Array.from({length:count},(_,seq)=>({seq,weaponId,weaponSlot:0,crouchHeld:false,fireHeld:false}));

test('queued posture toggles keep parity, chronology and equipment boundaries',()=>{
  for(const toggles of [[0],[0,1],[0,18]]){
    const queue=frames(50);for(const seq of toggles)queue[seq].pronePressed=true;
    queue[20].weaponSlot=1;for(let i=21;i<50;i++)queue[i].weaponSlot=1;
    compactQueuedInputs(queue,'rifle',false);
    assert.deepEqual(queue.filter(f=>f.pronePressed).map(f=>f.seq),toggles);
    assert.ok(queue.some(f=>f.seq===20&&f.weaponSlot===1));
    assert.ok(queue.every((f,i)=>!i||queue[i-1].seq<f.seq));
  }
});

test('fixed slots retain bow and bomb hold-release taps and normal one-frame actions',()=>{
  for(const weapon of ['bow','lob_bomb']){
    const queue=frames(60,weapon);queue[0].fireHeld=true;queue[30].pronePressed=true;
    compactQueuedInputs(queue,weapon,false);
    assert.ok(queue.some(f=>f.seq===0&&f.fireHeld),weapon+' press');
    assert.ok(queue.some(f=>f.seq===1&&!f.fireHeld),weapon+' release');
    assert.ok(queue.some(f=>f.pronePressed));
  }
  const queue=frames(60);Object.assign(queue[0],{jumpPressed:true,reloadPressed:true,fireHeld:true});
  compactQueuedInputs(queue,'rifle',false);
  for(const key of ['jumpPressed','reloadPressed','fireHeld'])assert.ok(queue.some(f=>f[key]),key);
  const separate=frames(40);Object.assign(separate[0],{fireHeld:true,reloadPressed:true});
  for(let i=1;i<40;i++)separate[i].weaponSlot=1;
  compactQueuedInputs(separate,'rifle',false);
  assert.ok(separate.some(f=>f.weaponSlot===0&&f.fireHeld&&f.reloadPressed));
  assert.equal(separate.some(f=>f.weaponSlot===1&&(f.fireHeld||f.reloadPressed)),false);
});

test('prone collider stays horizontal after physics propagation and checkpoint restoration',async t=>{
  const arena={solids:[{id:'floor',kind:'ground',x:0,y:-.5,z:0,width:20,height:1,depth:20},{id:'roof',kind:'ceiling',x:0,y:.9,z:-2,width:6,height:.2,depth:4}],spawn:{x:0,y:0,z:2,yaw:0}};
  const world=await createFpsWorld(arena);t.after(()=>world.dispose());world.addPlayer('a');
  for(let i=0;i<15;i++)world.step();world.step({a:{pronePressed:true}});
  for(let i=0;i<280;i++)world.step({a:{moveZ:1}});
  assert.ok(world.player('a').player.z < -1,'horizontal capsule passes below the roof');
  assert.equal(world.player('a').player.stance,'prone');
  world.restore('a',world.checkpoint('a'));for(let i=0;i<20;i++)world.step({a:{moveZ:1}});
  assert.ok(world.player('a').player.z < -1.2);world.step({a:{pronePressed:true}});
  assert.equal(world.player('a').player.stance,'prone','ceiling still blocks standing');
});

test('posture moves the independent leg chains with the torso and restores standing',()=>{
  const scale=1.8/21.15,hipHeight=4.4*scale,thigh=2.15*scale,shin=2.25*scale;
  const root=new Group(),torso=new Group(),head=new Group(),hip=new Group(),joints={head},shadow=new Group();shadow.userData.blobShadow=true;root.add(torso,shadow);torso.add(head,hip);head.position.y=1.8;hip.position.y=hipHeight;
  for(const side of ['L','R']){const leg=new Group(),knee=new Group(),foot=new Group();leg.position.set(side==='L'?-.15:.15,hipHeight,0);knee.position.y=-thigh;foot.position.y=-shin;root.add(leg);leg.add(knee);knee.add(foot);joints['leg'+side]=leg;joints['knee'+side]=knee;joints['foot'+side]=foot;}
  const avatar={root,torso,joints,animate(){for(const side of ['L','R'])joints['leg'+side].rotation.x=0;}};
  const position=node=>{root.updateMatrixWorld(true);return node.getWorldPosition(new Vector3());};
  const apply=stance=>animateFpsAvatar(avatar,{stance,yaw:0,pitch:0,vx:0,vz:0},1/60,0,false);
  apply('prone');assert.equal(shadow.parent,root);assert.equal(shadow.rotation.x,0);assert.equal(position(shadow).y,0);assert.ok(position(head).y<.5);assert.ok(position(joints.legL).y<.5);assert.ok(position(joints.footL).y<.5);
  assert.ok(position(hip).distanceTo(position(joints.legL).setX(0))<1e-6);
  apply('crouched');assert.ok(position(head).y<1.2);assert.ok(Math.abs(position(joints.footL).y)<.02);
  assert.ok(Math.abs(position(hip).y-position(joints.legL).y)<1e-6);
  apply('standing');assert.ok(Math.abs(position(head).y-1.8)<1e-6);assert.ok(Math.abs(position(joints.footL).y)<1e-6);
});
