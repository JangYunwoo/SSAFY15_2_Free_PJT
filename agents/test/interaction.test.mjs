import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {WalkGrid,Wanderer} from '../walk.mjs';
import {Life} from '../life.mjs';
import {ActionTracker} from '../telemetry.mjs';
import {PRIORITY} from '../scheduler.mjs';
import {ConversationInteractions,stopInteractionTravel,REJOIN_FAR,fishingCycle,FISH_CYCLE,FOLLOW_STOP_MAX} from '../interaction.mjs';
const grid=WalkGrid.load(fileURLToPath(new URL('../data/walkgrid.json',import.meta.url)));
const id='00000000-0000-4000-8000-000000000007';
function fixture({cancelAt=7,timeoutMs=2500}={}) {
  let now=0,reads=0;
  const card={loginId:'interactiontest',nickname:'동행검증',spot:{x:6,z:4},stats:{life:50,story:50,explore:50},likes:['fishing']};
  const wander=new Wanderer(grid,card,{rng:()=>0.5}),calls=[],logs=[];
  const point=grid.nearest(wander.x+18,wander.z,24),state={id,status:'PROPOSED',state:'PROPOSED',mode:'follow',target:{...point,place:'world'},reason:null};
  let active=true,custom=null;
  const api=async(method,path,body)=>{
    calls.push({method,path,body:body?structuredClone(body):body,pathAtCall:!!wander.path});
    if(path.startsWith('/api/v1/agent/interactions/')){
      if(body?.action==='STOP')state.stopped=true;
      if(custom){const result=await custom(method,path,body);if(result!==undefined)return result;}
      if(method==='GET' && state.status==='ACTIVE' && ++reads===cancelAt){state.status='CANCELLED';state.state='CANCEL_REQUESTED';}
      if(body?.action==='START'){state.status='ACTIVE';state.state='ACTIVE';}
      if(body?.action==='DECLINE'){state.status='DECLINED';state.reason='BUSY';}
      if(body?.action==='FAIL'){state.status='FAILED';state.reason=body.reason;}
      if(body?.action==='DONE')state.status='DONE';
      return {ok:true,status:200,json:structuredClone({...state,self:{x:wander.x,z:wander.z}})};
    }
    return {ok:true,status:200,json:{}};
  };
  const sleep=async ms=>{for(let left=ms;left>0;left-=100){const dt=Math.min(left,100);now+=dt;wander.step(dt/1000);}await Promise.resolve();};
  const tracker=new ActionTracker({api,now:()=>now,fencingToken:()=>1});
  const life=new Life({wander,card,api,tracker,now:()=>now,sleep,rng:()=>0.5,log:m=>logs.push(m)});
  const client=new ConversationInteractions({api,fencingToken:()=>1,active:()=>active,timeoutMs,log:m=>logs.push(m)});life.interactions=client;
  return {life,wander,client,calls,state,logs,active:v=>active=v,custom:f=>custom=f};
}
test('movement cleanup retains coordinates and releases driving/path state',()=>{
  let ended=0;const w={x:9,z:11,path:[1],destination:'x',driving:true,keepCar:true,endTrip:()=>ended++};
  stopInteractionTravel(w);assert.equal(w.x,9);assert.equal(w.z,11);assert.equal(w.path,null);assert.equal(w.driving,false);assert.equal(w.carOff,true);assert.equal(ended,1);
});
test('invitation queues once; a noninterruptible transaction declines a trip, paused body never queues',async()=>{
  const f=fixture();assert.equal(await f.client.offer({id,interaction:true},f.life),true);
  assert.equal(await f.client.offer({id,interaction:true},f.life),false);assert.equal(f.life.agenda.size,1);
  const busy=fixture();busy.state.mode='destination';busy.life.task={kind:'sell',interruptible:false};assert.equal(await busy.client.offer({id,interaction:true},busy.life),false);
  assert.equal(busy.calls.at(-1).body.action,'DECLINE');assert.equal(busy.life.agenda.size,0);
  const paused=fixture();paused.active(false);assert.equal(await paused.client.offer({id,interaction:true},paused.life),false);assert.equal(paused.calls.length,0);
  assert.ok(paused.logs.some(x=>x.includes('보류: runner_inactive')),'an ignored call leaves its reason');
  for(const kind of ['promise','waiting','riding']){
    const committed=fixture();committed.state.mode='destination';committed.life.task={kind:kind==='promise'?'together':'story',interruptible:true};
    if(kind!=='promise')committed.wander.tripPhase=kind;
    assert.equal(await committed.client.offer({id,interaction:true},committed.life),false);assert.equal(committed.state.status,'DECLINED');assert.equal(committed.life.agenda.size,0);
  }
});
test('actual Wanderer moves under the sole Life body; cancellation clears movement before stop ACK',async()=>{
  const f=fixture(),start={x:f.wander.x,z:f.wander.z};
  f.life.forceInteraction(id);await f.life.execute(f.life.agenda.take());
  assert.ok(Math.hypot(f.wander.x-start.x,f.wander.z-start.z)>1);
  assert.equal(f.wander.path,null);assert.equal(f.life.locks.held.size,0);assert.equal(f.life.state,'free');
  assert.equal(f.calls.filter(c=>c.body?.action==='START').length,1);
  assert.equal(f.calls.find(c=>c.body?.action==='STOP').pathAtCall,false);
  assert.equal(f.life.forceInteraction(id),false);
  const actions=f.calls.filter(c=>c.path==='/api/v1/agent/actions');assert.ok(actions.length>0);
  assert.ok(actions.every(c=>c.body.correlationId===id));
});
test('failed admission and a hanging network never leave a moving body',async()=>{
  for(const hanging of [false,true]){
    const f=fixture({timeoutMs:5});
    f.custom(async(method,path,body)=>{
      if(!hanging && body?.action==='START')return {ok:false,status:409,json:{}};
      if(hanging && method==='GET' && f.state.status==='ACTIVE')return new Promise(()=>{});
    });
    const start={x:f.wander.x,z:f.wander.z};f.life.forceInteraction(id);await f.life.execute(f.life.agenda.take());
    assert.equal(f.wander.path,null);assert.equal(f.life.locks.held.size,0);assert.equal(f.wander.x,start.x);assert.equal(f.wander.z,start.z);
  }
});
test('unreachable route rejoins beside the user once (bounded), then fails only when the rejoin budget is used up',async()=>{
  const f=fixture();f.wander.walkTo=()=>false;f.wander.walkNear=()=>false;
  f.life.forceInteraction(id);await f.life.execute(f.life.agenda.take());
  assert.equal(f.state.status,'CANCELLED','the follow goes on until the user ends it');assert.equal(f.client.rejoins.length,1);
  assert.ok(f.logs.some(x=>x.includes('동행 재합류 (path)')));
  assert.ok(Math.hypot(f.wander.x-f.state.target.x,f.wander.z-f.state.target.z)<=FOLLOW_STOP_MAX+.3,'standing beside the user');
  const spent=fixture();spent.wander.walkTo=()=>false;spent.wander.walkNear=()=>false;spent.client.rejoins=[0,0,0,0];
  spent.life.forceInteraction(id);await spent.life.execute(spent.life.agenda.take());assert.equal(spent.state.reason,'PATH_FAILED');assert.equal(spent.wander.pendingWarp??null,null);
  const stale=fixture();stale.state.status='ACTIVE';stale.life.forceInteraction(id);await stale.life.execute(stale.life.agenda.take());
  assert.equal(stale.calls.some(c=>c.body?.action==='START'),false);assert.equal(stale.wander.path,null);
});
test('nearby companion waits at conversational distance rather than forcing an occupied off-grid point',async()=>{
  const f=fixture({cancelAt:4});f.state.target={x:f.wander.x+3.5,z:f.wander.z,place:'world'};
  f.wander.walkTo=()=>assert.fail('already close enough');f.wander.walkNear=()=>assert.fail('no forced approach');
  f.life.forceInteraction(id);await f.life.execute(f.life.agenda.take());assert.equal(f.state.status,'CANCELLED');assert.equal(f.wander.path,null);
});
test('actual dry off-grid target gets a last approach after a zero-length snapped road route',async()=>{
  const f=fixture({cancelAt:10});f.wander.x=-19.9;f.wander.z=-18.7;f.state.target={x:-17.9,z:-26.118,place:'world'};
  f.life.forceInteraction(id);await f.life.execute(f.life.agenda.take());
  assert.equal(f.state.status,'CANCELLED');assert.ok(Math.hypot(f.wander.x-f.state.target.x,f.wander.z-f.state.target.z)<=4);
});

test('a named destination completes only with the companion actually there',async()=>{
  for(const companionArrived of [true,false]){
    const f=fixture({cancelAt:20});f.state.mode='destination';
    f.state.destination={x:f.wander.x,z:f.wander.z,radius:4,name:'검증 장소'};
    f.state.target=companionArrived?{x:f.wander.x+1,z:f.wander.z,place:'world'}:{...f.state.target};
    f.life.forceInteraction(id);await f.life.execute(f.life.agenda.take());
    assert.equal(f.calls.some(c=>c.body?.action==='DONE'),companionArrived);
    assert.equal(f.wander.path,null);assert.equal(f.life.locks.held.size,0);
  }
});
test('a travel task yields safely, resumes its old destination, and clears its interruption flag',async()=>{
  const f=fixture({cancelAt:2}),spot=grid.spots.find(s=>Math.hypot(s.x-f.wander.x,s.z-f.wander.z)>8);
  f.life.agenda.submit({kind:'place',priority:PRIORITY.GOAL,args:{placeId:spot.id},interruptible:true,key:'original-place'});
  const original=f.life.agenda.take();f.life.forceInteraction(id);
  await f.life.execute(original);
  assert.ok(f.life.agenda.peek('place'));assert.equal(f.wander.path,null);
  assert.equal(f.life.agenda.peek('place').args.placeId,spot.id);
  await f.life.execute(f.life.agenda.take());const resume=f.life.agenda.take();assert.equal(resume.kind,'place');
  await f.life.execute(resume);assert.equal(resume.travelPreempted,false);assert.equal(f.life.agenda.has('place'),false);
  assert.ok(f.logs.some(x=>x.includes('잠깐 멈춤')));
});
test('restart drops conversation commands while retaining ordinary resumable work',()=>{
  const f=fixture();f.life.restore({agenda:[{kind:'interaction',args:{planId:id},priority:2},{kind:'explore',args:{},priority:6}]});
  assert.equal(f.life.agenda.has('interaction'),false);assert.equal(f.life.agenda.has('explore'),true);
});
test('a preempted station walk cannot continue the final subway leg',async()=>{
  const f=fixture(),[from,to]=grid.stations;
  assert.ok(to);f.wander.x=from.exit.x;f.wander.z=from.exit.z;f.wander.habits={...f.wander.habits,subwayChance:1,carChance:0};
  f.life.task={kind:'story',priority:4,interruptible:true};f.life.forceInteraction(id);let legs=0,phase;
  f.life.walkAndWait=async()=>{legs++;phase=f.wander.tripPhase;f.life.task.travelPreempted=true;return false;};
  f.life.tram={track:true,go:async()=>assert.fail('preempted task must not board')};
  assert.equal(await f.life.travelAndWait(to.exit,'original'),false);assert.equal(phase,'to_station');assert.equal(legs,1);assert.equal(f.wander.tripPhase,null);
});
test('noninterruptible wallet work completes once before a trip invitation can own the body',async()=>{
  const f=fixture();f.state.mode='destination';let paid=0;
  f.life.farm={session:async()=>{paid++;assert.equal(await f.client.offer({id,interaction:true},f.life),false);return {ok:true,count:1,summary:'harvest'};}};
  await f.life.execute({kind:'farming',args:{},priority:5,interruptible:false,resources:['body','wallet'],maxAttempts:1});
  assert.equal(paid,1);assert.equal(f.life.locks.held.size,0);assert.equal(f.life.agenda.has('interaction'),false);
});

test('conversation approaches then transfers the same body plan to follow without a second START',async()=>{
  const f=fixture({cancelAt:9});f.state.mode='conversation';const start={x:f.wander.x,z:f.wander.z};let reads=0;
  f.custom(async(method,path,body)=>{
    if(method==='GET' && f.state.status==='ACTIVE'){
      if(++reads===3)assert.ok(Math.hypot(f.wander.x-start.x,f.wander.z-start.z)>0);
      if(reads===4)f.state.mode='follow';
    }
  });
  f.life.forceInteraction(id);await f.life.execute(f.life.agenda.take());
  assert.ok(Math.hypot(f.wander.x-start.x,f.wander.z-start.z)>1);
  assert.equal(f.calls.filter(c=>c.body?.action==='START').length,1);
  assert.equal(f.calls.filter(c=>c.body?.action==='STOP').length,1);
  assert.equal(f.life.locks.held.size,0);assert.equal(f.client.blockedInteraction,undefined);
});

test('lost STOP acknowledgment holds normal life until cleanup is confirmed',async()=>{
  const f=fixture({cancelAt:3});f.state.mode='conversation';let failed=true;
  f.custom(async(method,path,body)=>{if(body?.action==='STOP' && failed)return {ok:false,status:503,json:{}};});
  f.life.forceInteraction(id);await f.life.execute(f.life.agenda.take());
  assert.equal(f.client.blockedInteraction,true);assert.equal(f.wander.rest,Infinity);assert.equal(f.life.state,'cleanup_required');
  failed=false;await f.client.reconcile(f.life);
  assert.equal(f.client.blockedInteraction,false);assert.equal(f.wander.rest,0);assert.equal(f.life.state,'free');
});


test('conversation queues behind committed wallet work without cancelling or paying twice',async()=>{
  const f=fixture();f.state.mode='conversation';let paid=0;
  f.life.farm={session:async()=>{paid++;assert.equal(await f.client.offer({id,interaction:true},f.life),true);return {ok:true,count:1,summary:'harvest'};}};
  await f.life.execute({kind:'farming',args:{},priority:5,interruptible:false,resources:['body','wallet'],maxAttempts:1});
  assert.equal(paid,1);assert.equal(f.life.agenda.has('interaction'),true);assert.equal(f.life.locks.held.size,0);
  await f.life.execute(f.life.agenda.take());assert.equal(paid,1);assert.equal(f.wander.path,null);assert.equal(f.life.state,'free');
});

test('a call pauses an existing together promise; the promise is queued again and resumed after the conversation',async()=>{
  const f=fixture();f.state.mode='conversation';
  f.life.task={kind:'together',priority:PRIORITY.PROMISE,interruptible:true};
  assert.equal(await f.client.offer({id,interaction:true},f.life),true);
  assert.equal(f.life.shouldYield(),true,'the call is more urgent than the promise');
  f.life.task=null;await f.life.execute(f.life.agenda.take());
  assert.equal(f.state.status,'CANCELLED');assert.equal(f.life.state,'free');
});
test('a call stops work that is not normally interruptible and resumes it after the goodbye; truly uncuttable moments wait',async()=>{
  for(const mode of ['conversation','follow']){
    const f=fixture();f.state.mode=mode;
    f.life.task={kind:'sell',priority:PRIORITY.DAILY,interruptible:false};
    assert.equal(f.life.shouldYield(),false);
    assert.equal(await f.client.offer({id,interaction:true},f.life),true,mode);
    assert.equal(f.life.shouldYield(),true,`${mode}: sell stops at its next check`);assert.equal(f.life.preemptNow(),true);
    for(const [field,value] of [['tripPhase','riding'],['tripPhase','waiting'],['place','shop:boutique'],['place','space:00000000-0000-4000-8000-000000000001']]){
      const before=f.wander[field];f.wander[field]=value;
      assert.equal(f.life.shouldYield(),false,`${field}=${value} is waited out`);assert.equal(f.life.hardToStop(),true);
      f.wander[field]=before;
    }
    f.life.stairs={running:true};assert.equal(f.life.shouldYield(),false,'a stairs game in play is finished first');f.life.stairs=null;
    assert.equal(f.life.shouldYield(),true,'comes as soon as the moment ends');
    f.life.task=null;
  }
});
test('a walk stopped by a call never leaves an endless rest (2026-11-14 진우/신일 froze for hours)',async()=>{
  const f=fixture({cancelAt:2}),spot=grid.spots.find(s=>Math.hypot(s.x-f.wander.x,s.z-f.wander.z)>20);
  f.state.mode='conversation';
  // A resumed explore walks with walkTo (rest=Infinity until arrival); the call arrives mid-walk.
  const explore={kind:'explore',priority:PRIORITY.FREE,interruptible:true,args:{resume:{target:{x:spot.x,z:spot.z},why:spot.id}},resources:['body'],maxAttempts:1};
  let offered=false;const realSleep=f.life.sleep;
  f.life.sleep=async ms=>{if(!offered && f.wander.path){offered=true;assert.equal(await f.client.offer({id,interaction:true},f.life),true);}return realSleep(ms);};
  await f.life.execute(explore);f.life.sleep=realSleep;
  assert.equal(offered,true);assert.equal(f.wander.path,null);
  assert.notEqual(f.wander.rest,Infinity,'the body loop must be able to take the call');
  assert.equal(f.life.agenda.peek('interaction')?.args?.planId,id);
  const resumed=f.life.agenda.queue.find(t=>t.kind==='explore');assert.ok(resumed?.args?.resume,'the stopped walk keeps its resume point');
  // Even an endless rest left by older code is skipped once a call is waiting.
  f.wander.rest=Infinity;let took=0;f.life.available=()=>true;
  f.life.next=async()=>{took++;f.life.stopped=true;};await f.life.loop();assert.equal(took,1);
});
test('a newer call replaces one that never started, and a call during another conversation is taken right after it',async()=>{
  const older='00000000-0000-4000-8000-000000000011',newer='00000000-0000-4000-8000-000000000012';
  const f=fixture();f.state.mode='conversation';
  assert.equal(f.life.forceInteraction(older,{conversation:true}),true);
  assert.equal(f.life.forceInteraction(newer,{conversation:true}),true);
  assert.deepEqual(f.life.agenda.queue.filter(t=>t.kind==='interaction').map(t=>t.args.planId),[newer]);
  assert.equal(f.life.forceInteraction(older),false,'a trip does not replace a call');assert.equal(f.life.interactionRefusal,'other_queued');
  const g=fixture();g.state.mode='conversation';g.life.task={kind:'interaction',args:{planId:older}};
  assert.equal(await g.client.offer({id:newer,interaction:true},g.life),false);assert.equal(g.life.agenda.has('interaction'),false);
  g.life.task=null;await g.client.afterInteraction(g.life);
  assert.equal(g.life.agenda.peek('interaction')?.args?.planId,newer);
});

test('a user extremely far away (taxi / water taxi) is rejoined at once with a rejoin warp, not a walk across the island',async()=>{
  const f=fixture();const far=grid.spots.find(p=>Math.hypot(p.x-f.wander.x,p.z-f.wander.z)>REJOIN_FAR+20);assert.ok(far,'a far spot on the map');
  f.state.target={x:far.x,z:far.z,place:'world'};let warp=null;
  const teleport=f.wander.teleport.bind(f.wander);f.wander.teleport=(p,why)=>{warp=why;teleport(p,why);};
  f.life.forceInteraction(id);await f.life.execute(f.life.agenda.take());
  assert.equal(warp??f.wander.pendingWarp,'rejoin');assert.ok(f.logs.some(x=>x.includes('동행 재합류 (far)')),f.logs.join(' / '));assert.ok(Math.hypot(f.wander.x-far.x,f.wander.z-far.z)<=FOLLOW_STOP_MAX+.3);assert.equal(f.state.status,'CANCELLED');
});
test('a rejoin is spaced out and capped per window',()=>{
  const f=fixture();let now=0;const life={now:()=>now};const user={x:f.wander.x+30,z:f.wander.z};
  assert.equal(f.client.rejoinBeside(life,f.wander,user,'path'),true);
  assert.equal(f.client.rejoinBeside(life,f.wander,user,'path'),false,'too soon');
  for(let i=0;i<3;i++){now+=8_000;assert.equal(f.client.rejoinBeside(life,f.wander,user,'path'),true);}
  now+=8_000;assert.equal(f.client.rejoinBeside(life,f.wander,user,'path'),false,'budget used up');
  now+=120_000;assert.equal(f.client.rejoinBeside(life,f.wander,user,'path'),true,'a new window');
});
test('on the farm island (beyond the walk map) the companion walks straight beside the user instead of failing',async()=>{
  const f=fixture({cancelAt:12});f.wander.x=263;f.wander.z=50;f.state.target={x:255,z:50,place:'world'};
  assert.equal(grid.canWalk(255,50),false,'the farm island is off the walk map');
  f.life.forceInteraction(id);await f.life.execute(f.life.agenda.take());
  assert.equal(f.state.status,'CANCELLED');assert.notEqual(f.state.reason,'PATH_FAILED');assert.equal(f.client.rejoins.length,0,'walked, no rejoin');
  assert.ok(Math.hypot(f.wander.x-255,f.wander.z-50)<=FOLLOW_STOP_MAX+.3,`beside the user: ${f.wander.x},${f.wander.z}`);
});
test('when the user fishes, the companion beside them fishes too and puts the rod away when the user stops or moves',async()=>{
  const f=fixture({cancelAt:9});f.state.target={x:f.wander.x+3,z:f.wander.z,place:'world',fishing:true};
  const phases=[];let reads=0;
  f.custom(async(method)=>{if(method==='GET' && f.state.status==='ACTIVE'){reads++;phases.push(f.life.phase);if(reads===5)f.state.target={...f.state.target,fishing:false};}});
  f.life.forceInteraction(id);await f.life.execute(f.life.agenda.take());
  assert.ok(phases.includes('wait'),`fished beside the user: ${phases}`);
  assert.equal(phases.at(-1),'off','rod put away after the user stopped');
  assert.equal(f.life.phase,'off');
});
test('demo: while the caller is inside a game the companion waits on the island instead of failing, then follows again',async()=>{
  const f=fixture({cancelAt:14});let reads=0;
  f.custom((method,path,body)=>{
    if(method!=='GET' || f.state.status!=='ACTIVE')return undefined;
    reads++;
    // reads 1..6: the caller is in a minigame (place mini:fruit) and the server marks the plan apart
    if(reads<=6){f.state.apart=true;f.state.target={...f.state.target,place:'mini:fruit'};}
    else{delete f.state.apart;f.state.target={...f.state.target,place:'world'};}
    return undefined;
  });
  const start={x:f.wander.x,z:f.wander.z};
  f.life.forceInteraction(id);await f.life.execute(f.life.agenda.take());
  assert.equal(f.calls.filter(c=>c.body?.action==='FAIL').length,0,'waiting apart never fails the follow');
  assert.ok(reads>6,'it kept reading the plan while apart');
  assert.ok(Math.hypot(f.wander.x-start.x,f.wander.z-start.z)>1,'it follows again once the caller is back');
});
test('without the apart mark a caller in another place still ends the follow (SPACE_CHANGED)',async()=>{
  const f=fixture();
  f.custom((method)=>{if(method==='GET' && f.state.status==='ACTIVE')f.state.target={...f.state.target,place:'mini:fruit'};return undefined;});
  f.life.forceInteraction(id);await f.life.execute(f.life.agenda.take());
  assert.equal(f.calls.find(c=>c.body?.action==='FAIL')?.body.reason,'SPACE_CHANGED');
});
test('demo fishing beside the user: cast, wait, bite, reel, land and retrieve in a loop on one rod',()=>{
  const owner={},seen=[];
  for(let t=0;t<60_000;t+=100){const p=fishingCycle(owner,t,()=>0.5);if(seen.at(-1)!==p)seen.push(p);}
  const names=FISH_CYCLE.map(([n])=>n);
  for(const n of names)assert.ok(seen.includes(n),`shows ${n}: ${seen}`);
  assert.deepEqual(seen.slice(0,names.length),names,'in order');
  assert.ok(seen.filter(p=>p==='charge').length>=3,'casts again and again');
  const other={};assert.equal(fishingCycle(other,0),'charge');assert.equal(fishingCycle(other,1300),'fly','one cycle state per companion, no second rod');
});
