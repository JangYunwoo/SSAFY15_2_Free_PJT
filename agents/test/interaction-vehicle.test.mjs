import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {WalkGrid,Wanderer} from '../walk.mjs';
import {Life} from '../life.mjs';
import {ConversationInteractions,HOME_REJOIN_WAIT_MS} from '../interaction.mjs';
import {isWalkingObstacle} from '../ride.mjs';
import {Social} from '../social.mjs';
const grid=WalkGrid.load(fileURLToPath(new URL('../data/walkgrid.json',import.meta.url)));
const id='00000000-0000-4000-8000-000000000008';
function fixture({aiDrives=true,board=true,cancel=false,network=false,prepare=true,approach=false}={}){
  let now=0,reads=0,boarded=false,broken=false,everMoved=false,driven=false;
  const card={loginId:'vehicleinteractiontest',nickname:'차량검증',spot:{x:6,z:4},stats:{life:50,story:50,explore:50}};
  const wander=new Wanderer(grid,card,{rng:()=>.5}),start={x:wander.x,z:wander.z},destination={...grid.nearest(wander.x+18,wander.z,24),radius:3};
  const calls=[],sent=[],state={id,status:'PROPOSED',state:'PROPOSED',mode:aiDrives?'ride_agent_driver':'ride_user_driver',destination,
    target:{...(approach?grid.nearest(wander.x+10,wander.z,24):{x:wander.x+2,z:wander.z}),place:'world',publicId:'human'},vehicle:{driverPublicId:aiDrives?'ai':'human',drawnId:'verified-car',seated:false,agentSeated:false,driving:!aiDrives},reason:null};
  const api=async(method,path,body)=>{
    if(!path.includes('/agent/interactions/'))return {ok:true,status:200,json:{}};
    calls.push({method,body,path:!!wander.path,seated:state.vehicle.agentSeated});
    if(broken)return {ok:false,status:503,json:{}};
    if(body?.action==='STOP')state.stopped=true;
    if(body?.action==='START'){state.status='ACTIVE';state.state='ACTIVE';}
    if(body?.action==='FAIL' && state.status==='ACTIVE'){state.status='FAILED';state.reason=body.reason;}
    if(body?.action==='DONE')state.status='DONE';
    if(method==='GET' && state.status==='ACTIVE'){
      reads++;
      if(board && reads>=4 && !boarded && (aiDrives || sent.some(m=>m.t==='ride.ask'))){boarded=true;state.vehicle.seated=true;state.vehicle.agentSeated=!aiDrives;}
      if(aiDrives && boarded){state.vehicle.driving=wander.driving;if(!wander.driving)state.vehicle.seated=false;state.target={...state.target,x:wander.x,z:wander.z};}
      if(!aiDrives && boarded && reads<9){wander.path=null;state.self={x:start.x+reads,z:start.z,place:'world'};}
      if(!aiDrives && boarded && reads===9){state.vehicle.seated=false;state.vehicle.agentSeated=false;}
      if(cancel && reads===7){state.status='CANCELLED';state.state='CANCEL_REQUESTED';}
      if(network && reads===7){broken=true;return {ok:false,status:503,json:{}};}
    }
    return {ok:true,status:200,json:structuredClone({...state,self:state.self??{x:wander.x,z:wander.z,place:'world'}})};
  };
  const send=message=>{sent.push({...message,path:!!wander.path});if(broken)return false;if(message.t==='ride.leave'){state.vehicle.seated=false;state.vehicle.agentSeated=false;}return true;};
  const sleep=async ms=>{for(let left=ms;left>0;left-=100){const dt=Math.min(100,left);now+=dt;wander.step(dt/1000);everMoved ||= Math.hypot(wander.x-start.x,wander.z-start.z)>1;driven ||= wander.driving && !!wander.path;}await Promise.resolve();};
  const life=new Life({wander,card,api,now:()=>now,sleep,rng:()=>.5});
  const client=new ConversationInteractions({api,fencingToken:()=>1,send,prepareVehicle:()=>prepare});life.interactions=client;
  const original=wander.walkTo.bind(wander);wander.walkTo=(...args)=>{if(aiDrives)assert.ok(state.vehicle.seated,'no departure before boarding');else assert.equal(state.vehicle.agentSeated,false,'seated passenger cannot walk');return original(...args);};
  return {life,client,wander,state,calls,sent,moved:()=>everMoved,driven:()=>driven,recover:()=>{broken=false;state.vehicle.agentSeated=false;state.vehicle.seated=false;},run:async()=>{life.forceInteraction(id);await life.execute(life.agenda.take());}};
}
test('owned AI car waits for actual boarding, drives the real route and parks before completion',async()=>{
  const f=fixture();await f.run();assert.ok(f.moved());assert.ok(f.driven());assert.equal(f.state.status,'DONE');
  assert.equal(f.calls.filter(c=>c.body?.action==='DONE').length,1);assert.equal(f.wander.driving,false);assert.equal(f.wander.path,null);assert.equal(f.life.locks.held.size,0);
  assert.equal(f.wander.rest,0,'ordinary work can resume after confirmed parking');
});
test('AI passenger requests the exact driver once, never walks and finishes only after actual alighting',async()=>{
  const f=fixture({aiDrives:false});await f.run();assert.equal(f.state.status,'DONE');assert.equal(f.driven(),false);
  assert.deepEqual(f.sent.filter(m=>m.t==='ride.ask').map(m=>m.to),['human']);assert.equal(f.calls.find(c=>c.body?.action==='DONE').seated,false);
  assert.equal(f.wander.rest,0,'ordinary work can resume after confirmed alighting');
});
test('a future passenger approaches the car on foot before requesting a seat, then stops walking',async()=>{
  const f=fixture({aiDrives:false,approach:true});await f.run();assert.ok(f.moved());assert.equal(f.driven(),false);
  assert.equal(f.sent.filter(m=>m.t==='ride.ask').length,1);assert.equal(f.sent.find(m=>m.t==='ride.ask').path,false);assert.equal(f.wander.path,null);
});
test('boarding timeout and unavailable owned car never start a driving route',async()=>{
  for(const options of [{board:false},{prepare:false}]){const f=fixture(options);await f.run();assert.equal(f.driven(),false);assert.equal(f.moved(),false);assert.equal(f.state.status,'FAILED');assert.equal(f.wander.driving,false);}
});
test('vehicle cancellation cleans the official seat before STOP and releases the sole body',async()=>{
  const f=fixture({aiDrives:false,cancel:true});await f.run();assert.equal(f.state.status,'CANCELLED');
  const stop=f.calls.find(c=>c.body?.action==='STOP');assert.equal(stop.seated,false);assert.equal(stop.path,false);assert.equal(f.client.blockedInteraction,false);assert.equal(f.life.locks.held.size,0);
  assert.equal(f.wander.rest,0);
});
test('network loss holds ordinary work until the existing heartbeat reconciles actual seat cleanup',async()=>{
  const f=fixture({aiDrives:false,network:true});await f.run();assert.equal(f.client.blockedInteraction,true);assert.equal(f.wander.rest,Infinity);
  assert.equal(f.calls.some(c=>c.body?.action==='STOP'),false);
  f.recover();await f.client.reconcile(f.life);assert.equal(f.client.blockedInteraction,false);assert.equal(f.wander.rest,0);assert.ok(f.calls.some(c=>c.body?.action==='STOP'));
});
test('ride acceptance is restricted to the active exact counterpart and current server state',async()=>{
  const f=fixture();f.client.activePlan=id;f.client.vehicleMode='ride_agent_driver';f.state.status='ACTIVE';f.state.vehicle.driving=true;
  assert.equal(await f.client.answerRide({from:'stranger'}),false);assert.equal(await f.client.answerRide({from:'human'}),true);
  f.state.status='FAILED';assert.equal(await f.client.answerRide({from:'human'}),false);f.client.vehicleMode='ride_user_driver';assert.equal(await f.client.answerRide({from:'human'}),null);
});
test('a stationary driver is not pushed aside by a passenger overlap',()=>{
  const f=fixture();f.wander.driving=true;f.wander.nearBodies=[{x:f.wander.x,z:f.wander.z}];const before=[f.wander.x,f.wander.z];
  assert.equal(f.wander.separate(),false);assert.deepEqual([f.wander.x,f.wander.z],before);
});
test('rounded server passenger poses do not block their own car; alighting restores normal avoidance',async()=>{
  const s=new Social({card:{},send:()=>{}});s.onMessage({t:'welcome',you:'self-car',players:[{id:'rider',name:'사람',x:1.523,z:-14.663,pl:'world',on:'self-car'}]});
  assert.equal(isWalkingObstacle(s.others.get('rider'),s.me),false);
  s.onMessage({t:'state',ps:[{id:'rider',x:1.524}]});assert.equal(s.others.get('rider').on,'self-car');
  const probe=fixture().wander;probe.x=1.52;probe.z=-14.66;probe.path=[{x:probe.x,z:probe.z},{x:1.52,z:-20}];probe.i=1;probe.driving=true;
  probe.bodies=()=>[...s.others.values()];probe.bodyCheckIn=0;assert.equal(probe.blockStep(.1),true,'rounded same-car pose reproduced the original obstruction');
  probe.bodies=()=>[...s.others.values()].filter(p=>isWalkingObstacle(p,s.me));probe.bodyCheckIn=0;assert.equal(probe.blockStep(.1),false);
  const f=fixture();f.wander.bodies=()=>[...s.others.values()].filter(p=>isWalkingObstacle(p,s.me));await f.run();assert.equal(f.state.status,'DONE');
  s.onMessage({t:'state',ps:[{id:'rider',on:null}]});assert.equal(isWalkingObstacle(s.others.get('rider'),s.me),true);
  assert.equal(isWalkingObstacle({on:'another-car'},s.me),true);assert.equal(isWalkingObstacle({on:null},null),true);
});

test('after getting out of the user\'s car the resident takes the conversation\'s next call at once and follows again',async()=>{
  const next='00000000-0000-4000-8000-000000000031';let offered=null,stopAt=null;
  const f=fixture({aiDrives:false});
  const request=f.client.request.bind(f.client);
  f.client.request=async(planId,action,reason)=>{const r=await request(planId,action,reason);if(action==='STOP'){stopAt=f.life.now();f.client.deferred={id:next,interaction:true};}return r;};
  f.client.offer=async(plan)=>{offered={plan,at:f.life.now()};return true;};
  await f.run();
  assert.equal(f.state.status,'DONE');assert.ok(offered,'the new call after the ride is taken');assert.equal(offered.plan.id,next);
  assert.ok(offered.at-stopAt<1000,'right away, no walk back to old work first');
});
test('without a new call after the ride the resident waits beside the car only a bounded moment; a failed ride does not wait',async()=>{
  const f=fixture({aiDrives:false});let stopAt=null;
  const request=f.client.request.bind(f.client);
  f.client.request=async(planId,action,reason)=>{const r=await request(planId,action,reason);if(action==='STOP')stopAt=f.life.now();return r;};
  await f.run();
  assert.ok(f.life.now()-stopAt>=HOME_REJOIN_WAIT_MS-100,'waits for the conversation to call it again');
  assert.ok(f.life.now()-stopAt<HOME_REJOIN_WAIT_MS+1000,'but not forever');assert.equal(f.wander.rest,0);
  const failed=fixture({aiDrives:false,board:false});let failedStop=null;
  const r2=failed.client.request.bind(failed.client);
  failed.client.request=async(planId,action,reason)=>{const r=await r2(planId,action,reason);if(action==='STOP')failedStop=failed.life.now();return r;};
  await failed.run();assert.equal(failed.state.status,'FAILED');assert.ok(failed.life.now()-failedStop<1000,'a failed ride goes straight back to its work');
});
