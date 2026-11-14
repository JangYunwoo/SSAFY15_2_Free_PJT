import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {WalkGrid,Wanderer} from '../walk.mjs';
import {Life} from '../life.mjs';
import {ConversationInteractions} from '../interaction.mjs';
const grid=WalkGrid.load(fileURLToPath(new URL('../data/walkgrid.json',import.meta.url)));
const id='00000000-0000-4000-8000-000000000009',space='00000000-0000-4000-8000-000000000019';
function fixture({failure=null,apartment=false,farUser=false}={}){
  let now=0,registered=false,insideAt=null,broken=false,worldDistance=0,indoorDistance=0;
  const card={loginId:'homeinteractiontest',nickname:'집검증',spot:apartment?{x:124.5,z:124}:{x:6,z:4},stats:{life:50,story:50,explore:50}};
  const wander=new Wanderer(grid,card,{rng:()=>.5}),door=apartment?{x:124.5,z:119.7}:grid.nearest(wander.x+12,wander.z,24);
  const calls=[],frames=[],state={id,status:'PROPOSED',mode:'home',home:{spaceId:space,x:door.x,z:door.z,halfX:4.6,halfZ:3.6},target:{x:door.x,z:door.z,place:'world'}};
  const user=farUser?grid.nearest(wander.x-14,wander.z,24):null;if(user)state.target={x:user.x,z:user.z,place:'world'};
  const track=[];
  const api=async(method,path,body)=>{
    calls.push({action:body?.action,place:wander.place,registered,path:!!wander.path,at:now});
    if(broken)return {ok:false,status:503,json:{}};
    if(body?.action==='STOP')state.stopped=true;
    if(body?.action==='START')state.status='ACTIVE';
    if(body?.action==='ENTER_HOME'){
      assert.equal(wander.place,'world');assert.ok(Math.hypot(wander.x-door.x,wander.z-door.z)<=2);registered=true;
      if(failure==='lost-entry-ack')return {ok:false,status:503,json:{}};
    }
    if(body?.action==='EXIT_HOME'){registered=false;state.returnPosition={x:door.x,z:door.z,ry:0};}
    if(body?.action==='FAIL' && state.status==='ACTIVE'){state.status='FAILED';state.reason=body.reason;}
    if(body?.action==='STOP'){assert.equal(registered,false);assert.equal(wander.place,'world');}
    if(state.status==='ACTIVE' && method==='GET'){
      const near=Math.hypot(wander.x-door.x,wander.z-door.z)<=3;
      if(near || registered){state.target={x:-2,z:-1,place:`space:${space}`};}
      if(wander.place!== 'world' && insideAt===null)insideAt=now;
      if(insideAt!==null && now-insideAt>4000){
        if(failure==='network' && !state.recovered){broken=true;return {ok:false,status:503,json:{}};}
        state.status=failure==='permission'?'FAILED':'CANCELLED';state.reason=failure==='permission'?'PERMISSION_CHANGED':'USER_LEFT';
      }
    }
    return {ok:true,status:200,json:structuredClone({...state,self:{x:wander.x,z:wander.z,place:wander.place},homeState:{userInside:state.target.place!== 'world',agentRegistered:registered,agentHasPresence:registered,agentWorld:wander.place==='world',inside:registered&&wander.place!== 'world'}})};
  };
  const sleep=async ms=>{for(let left=ms;left>0;left-=100){const dt=Math.min(100,left),x=wander.x,z=wander.z;now+=dt;wander.step(dt/1000);if(wander.place==='world')track.push({x:wander.x,z:wander.z});const d=Math.hypot(wander.x-x,wander.z-z);if(wander.place==='world')worldDistance+=d;else indoorDistance+=d;}await Promise.resolve();};
  const life=new Life({wander,card,api,now:()=>now,sleep,rng:()=>.5}),client=new ConversationInteractions({api,fencingToken:()=>1});life.interactions=client;
  const teleport=wander.teleportRaw.bind(wander);wander.teleportRaw=(...args)=>{frames.push({place:wander.place,registered});if(wander.place!== 'world')assert.ok(registered,'entry frame changes only after server registration');else assert.equal(registered,false,'exit frame follows confirmed presence cleanup');return teleport(...args);};
  return {life,client,wander,state,calls,frames,track,door,user,movement:()=>({worldDistance,indoorDistance}),recover:()=>{broken=false;state.recovered=true;},run:async()=>{life.forceInteraction(id);await life.execute(life.agenda.take());}};
}
test('home visit walks real world route, enters only registered room, follows indoors and exits before resume',async()=>{
  const f=fixture();await f.run();assert.ok(f.movement().worldDistance>2);assert.ok(f.movement().indoorDistance>1);
  assert.equal(f.state.status,'CANCELLED');assert.equal(f.frames.length,2);assert.equal(f.frames[0].place,`space:${space}`);assert.equal(f.frames[1].place,'world');
  assert.equal(f.calls.filter(c=>c.action==='ENTER_HOME').length,1);assert.ok(f.calls.find(c=>c.action==='EXIT_HOME'));assert.ok(f.calls.find(c=>c.action==='STOP'));
  assert.equal(f.wander.place,'world');assert.equal(f.wander.path,null);assert.equal(f.wander.rest,0);assert.equal(f.life.locks.held.size,0);
});
test('lost entry ACK recovers exact server registration without repeating entry',async()=>{
  const f=fixture({failure:'lost-entry-ack'});await f.run();assert.equal(f.frames.length,2);assert.equal(f.calls.filter(c=>c.action==='ENTER_HOME').length,1);assert.equal(f.wander.rest,0);
});
test('canonical Songpa apartment beyond the main road is reached by a dry detour, never a world warp',async()=>{
  const f=fixture({apartment:true});await f.run();assert.equal(f.state.status,'CANCELLED');assert.ok(f.movement().worldDistance>30);assert.equal(f.frames.length,2);assert.equal(f.frames[0].place,`space:${space}`);
});
test('permission failure still uses official exit and never reports a completed visit',async()=>{
  const f=fixture({failure:'permission'});await f.run();assert.equal(f.state.status,'FAILED');assert.equal(f.calls.some(c=>c.action==='DONE'),false);assert.equal(f.wander.place,'world');assert.equal(f.wander.rest,0);
});
test('network failure blocks ordinary body until fenced exit and world publication are reconciled',async()=>{
  const f=fixture({failure:'network'});await f.run();assert.equal(f.client.blockedInteraction,true);assert.equal(f.wander.rest,Infinity);assert.notEqual(f.wander.place,'world');assert.equal(f.calls.some(c=>c.action==='STOP'),false);
  f.recover();await f.client.reconcile(f.life);assert.equal(f.client.blockedInteraction,false);assert.equal(f.wander.place,'world');assert.equal(f.wander.rest,0);
});

test('home visit asked from far away: the resident first walks to the user, then to the home together (no TOO_FAR)',async()=>{
  const f=fixture({farUser:true});
  const start={x:f.wander.x,z:f.wander.z};
  assert.ok(Math.hypot(start.x-f.user.x,start.z-f.user.z)>8,'starts far from the user');
  await f.run();
  assert.equal(f.state.status,'CANCELLED');assert.equal(f.frames[0].place,`space:${space}`,'still enters after the user');
  const nearDoor=f.track.findIndex(p=>Math.hypot(p.x-f.door.x,p.z-f.door.z)<=3);
  const metUser=f.track.findIndex(p=>Math.hypot(p.x-f.user.x,p.z-f.user.z)<=6);
  assert.ok(metUser>=0,'reached the user');assert.ok(nearDoor>metUser,'went to the door only after reaching the user');
  assert.equal(f.calls.some(c=>c.action==='FAIL'),false);
});
