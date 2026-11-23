// 2묶음 2-2: 따라오는 모양 (11 길 · 15 집 안 겹치지 않기 · 16 집에서 나온 뒤)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {WalkGrid,Wanderer,TARGET_SNAP_M} from '../walk.mjs';
import {Life} from '../life.mjs';
import {ConversationInteractions,FollowTrail,standPoint,FOLLOW_GAP,FOLLOW_STOP_MIN,FOLLOW_STOP_MAX,ROOM_STOP_MIN,ROOM_STOP_MAX,HOME_REJOIN_WAIT_MS} from '../interaction.mjs';
const grid=WalkGrid.load(fileURLToPath(new URL('../data/walkgrid.json',import.meta.url)));
const id='00000000-0000-4000-8000-000000000027';
const card={loginId:'followshape',nickname:'따라검증',spot:{x:6,z:4},stats:{life:50,story:50,explore:50}};

/** A walkable L: from `a` east `len` m to `b`, then north `len` m to `c` (all on walking cells, straight lines clear). */
function corner(len=14){
  for(const i of grid.cellList){
    const x=(i%grid.nx)-grid.hx+.5,z=Math.floor(i/grid.nx)-grid.hz+.5;
    const a={x,z},b={x:x+len,z},c={x:x+len,z:z+len};
    if(grid.clear(a,b) && grid.clear(b,c) && !grid.clear(a,c,grid.approachBits))return {a,b,c};
  }
  throw new Error('no L corridor');
}
function straight(len=24){
  for(const i of grid.cellList){
    const x=(i%grid.nx)-grid.hx+.5,z=Math.floor(i/grid.nx)-grid.hz+.5,a={x,z},b={x:x+len,z};
    if(grid.clear(a,b) && grid.clear({x,z:z-2},{x:x+len,z:z-2}) && grid.clear({x,z:z+2},{x:x+len,z:z+2}))return {a,b};
  }
  throw new Error('no straight corridor');
}
const lerp=(p,q,t)=>({x:p.x+(q.x-p.x)*t,z:p.z+(q.z-p.z)*t});

/** Real Wanderer + Life under a scripted user: user(t) gives the user's position at time t (ms). */
function walkTogether(start,user,{until=30_000}={}){
  let now=0;const wander=new Wanderer(grid,card,{rng:()=>.5});wander.x=start.x;wander.z=start.z;
  const state={id,status:'PROPOSED',mode:'follow',target:{...user(0),place:'world'}},samples=[];
  const api=async(method,path,body)=>{
    if(body?.action==='START')state.status='ACTIVE';
    if(body?.action==='STOP')state.stopped=true;
    if(body?.action==='FAIL'){state.status='FAILED';state.reason=body.reason;}
    if(method==='GET' && state.status==='ACTIVE'){state.target={...user(now),place:'world'};if(now>=until)state.status='CANCELLED';}
    return {ok:true,status:200,json:structuredClone({...state,self:{x:wander.x,z:wander.z}})};
  };
  const sleep=async ms=>{for(let left=ms;left>0;left-=100){now+=Math.min(100,left);wander.step(Math.min(100,left)/1000);const u=user(now);samples.push({t:now,x:wander.x,z:wander.z,u,d:Math.hypot(wander.x-u.x,wander.z-u.z),path:wander.path});}await Promise.resolve();};
  const life=new Life({wander,card,api,now:()=>now,sleep,rng:()=>.5}),client=new ConversationInteractions({api,fencingToken:()=>1});life.interactions=client;
  return {wander,state,samples,run:async()=>{life.forceInteraction(id,{conversation:true});await life.execute(life.agenda.take());}};
}

test('stand spot is about 3 m beside or behind the user, turning away from walls and never on the user',()=>{
  const user={x:10,z:10};
  const behind=standPoint({x:4,z:10},user);assert.equal(Math.hypot(behind.x-user.x,behind.z-user.z).toFixed(2),FOLLOW_GAP.toFixed(2));assert.ok(behind.x<user.x,'on the side it came from');
  const onTop=standPoint({x:10,z:10},user);assert.ok(Math.hypot(onTop.x-user.x,onTop.z-user.z)>=FOLLOW_STOP_MIN);
  const turned=standPoint({x:4,z:10},user,FOLLOW_GAP,p=>p.x>=user.x);assert.ok(turned.x>=user.x,'a blocked side turns to an open one');
  assert.ok(Math.hypot(turned.x-user.x,turned.z-user.z)>=FOLLOW_STOP_MIN);
  assert.ok(FOLLOW_STOP_MIN<=FOLLOW_GAP && FOLLOW_GAP<=FOLLOW_STOP_MAX && FOLLOW_STOP_MIN>=2 && FOLLOW_STOP_MAX<=4,'keeps about 3 m back outdoors (both characters in view)');
  assert.ok(ROOM_STOP_MIN>=1 && ROOM_STOP_MAX<=2.5,'stops 1~2 cells away in a home');
});

test('trail route walks the user\'s own footsteps round the corner, not a shortcut of its own',()=>{
  const {a,b,c}=corner(),trail=new FollowTrail();
  for(let t=0;t<=1;t+=.05)trail.push(lerp(a,b,t));
  for(let t=0;t<=1;t+=.05)trail.push(lerp(b,c,t));
  const route=trail.route(a,c);
  assert.ok(route.some(p=>Math.hypot(p.x-b.x,p.z-b.z)<1),'passes the corner the user turned at');
  const end=route.at(-1);assert.ok(Math.abs(Math.hypot(end.x-c.x,end.z-c.z)-FOLLOW_GAP)<.01,'ends behind the user');
  assert.ok(end.z<c.z,'behind = on the user\'s trail side');
  assert.equal(trail.route({x:a.x-30,z:a.z-30},c),null,'off the trail: no trail route (normal route instead)');
});

test('when the user turns back past the companion it joins the way back, never the rest of the old way out',()=>{
  const {a,b}=straight(),trail=new FollowTrail(),far=lerp(a,b,.9),self=lerp(a,b,.3);
  for(let t=0;t<=.9;t+=.03)trail.push(lerp(a,b,t));
  for(let t=.9;t>=.1;t-=.03)trail.push(lerp(a,b,t));
  const user=lerp(a,b,.1),route=trail.route(self,user);
  assert.ok(!route.some(p=>p.x>self.x+4),'does not walk out to where the user turned');
  assert.ok(route.at(-1).x>user.x && route.at(-1).x<self.x,'goes straight to just behind the user');
  // Failure side: footsteps behind a wall are never joined; with none reachable there is no trail route (a normal route is used).
  const wall=trail.route(self,user,FOLLOW_GAP,undefined,p=>p.x>=self.x);
  assert.ok(wall.every((p,i)=>i===wall.length-1 || p.x<=self.x+4),'joins only a reachable footstep');
  assert.equal(trail.route(self,user,FOLLOW_GAP,undefined,()=>false),null);
});

test('a direction change drops the old path at once (no walking the old route to its end, no turning back to it)',()=>{
  const {a,b}=straight(),w=new Wanderer(grid,card,{rng:()=>.5}),client=new ConversationInteractions({api:async()=>null,fencingToken:()=>1});
  w.x=a.x;w.z=a.z;const trail=new FollowTrail();
  const ahead=lerp(a,b,.5);
  assert.equal(client.followStep(w,ahead,trail,null,id),'routed');
  const first=w.path.at(-1);assert.ok(first.x>a.x+5,'heads after the user');
  for(let k=0;k<5;k++)w.step(.1);
  // The user turns round and walks back past the start: the next check replaces the path immediately.
  const back={x:w.x-6,z:w.z};
  assert.equal(client.followStep(w,back,trail,ahead,id),'routed');
  assert.equal(w.path[0].x,w.x,'new path starts where the companion stands');
  assert.ok(w.path.at(-1).x<w.x,'and leads to the user\'s new side');
  assert.ok(!w.path.some(p=>p.x>first.x-1),'nothing of the old route is left');
  // Failure side: the same user position keeps the current path (no needless re-route each check).
  const kept=w.path;assert.equal(client.followStep(w,back,trail,back,id),'walking');assert.equal(w.path,kept);
});

test('outside: walks behind a walking user, stops 1~2 cells away without overlapping, turns with them',async()=>{
  const {a,b}=straight();
  // User walks east 0→8 s, stands 8→14 s, walks back west 14→20 s, stands to the end.
  const user=t=>t<8000?lerp(a,b,t/8000*.8):t<14000?lerp(a,b,.8):t<20000?lerp(lerp(a,b,.8),a,(t-14000)/6000*.5):lerp(lerp(a,b,.8),a,.5);
  const f=walkTogether(lerp(a,b,0),user,{until:28_000});
  await f.run();
  const stillOut=f.samples.filter(s=>s.t>11_000 && s.t<14_000),stillBack=f.samples.filter(s=>s.t>25_000);
  for(const s of [...stillOut,...stillBack]){
    assert.ok(s.d>=FOLLOW_STOP_MIN-.05,`never on the user (${s.d.toFixed(2)} m at ${s.t})`);
    assert.ok(s.d<=FOLLOW_STOP_MAX+.3,`stands close by (${s.d.toFixed(2)} m at ${s.t})`);
  }
  // After the user turns back (14 s) the companion does not keep going east on the old route.
  const turn=f.samples.find(s=>s.t===15_000),later=f.samples.find(s=>s.t===17_000);
  assert.ok(later.x<=turn.x+.5,'turned with the user instead of finishing the old path');
  assert.equal(f.state.status,'CANCELLED');assert.equal(f.wander.path,null);
});

test('outside: a user who walks onto the standing companion gets room (one step aside), never a shared spot',async()=>{
  const {a,b}=straight(),spot=lerp(a,b,.3);
  const f=walkTogether({x:spot.x-1.8,z:spot.z},t=>t<3000?spot:{x:spot.x-1.75,z:spot.z},{until:9000});
  await f.run();
  const end=f.samples.filter(s=>s.t>6500);
  for(const s of end)assert.ok(s.d>=FOLLOW_STOP_MIN-.05,`stepped aside (${s.d.toFixed(2)} m)`);
});

// ---- 운영 2026-11-16: 공원 잔디 · 광장 분수대 앞(걷기 칸에서 24m 넘게 떨어진 마른 땅)에서 부르면 0초 만에 PATH_FAILED
const cellAt=i=>({x:(i%grid.nx)-grid.hx+.5,z:Math.floor(i/grid.nx)-grid.hz+.5});
const dry=i=>(grid.approachBits[i>>3]&(1<<(i&7)))!==0;
/** A dry-ground point (not a walking cell) farther than TARGET_SNAP_M from every walking cell, reachable on dry ground from the nearest one. */
function farLawn(){
  for(let i=0;i<grid.nx*grid.nz;i+=7){
    if(grid.okIndex(i) || !dry(i))continue;
    const p=cellAt(i),n=grid.nearest(p.x,p.z,64);
    if(Math.hypot(n.x-p.x,n.z-p.z)<TARGET_SNAP_M+6)continue;
    if(grid.route(n,p,40000,grid.approachBits))return p;
  }
  throw new Error('no far lawn');
}
/** Water (neither walking nor dry ground) farther than TARGET_SNAP_M from every walking cell. */
function farWater(){
  for(let i=0;i<grid.nx*grid.nz;i+=7){
    if(grid.okIndex(i) || dry(i))continue;
    const p=cellAt(i),n=grid.nearest(p.x,p.z,64);
    if(Math.hypot(n.x-p.x,n.z-p.z)>=TARGET_SNAP_M+6)return p;
  }
  throw new Error('no far water');
}
/** A walking cell 60~200 m from p with a road route to the walking cell nearest p (the resident's usual place). */
function farStart(p){
  const n=grid.nearest(p.x,p.z,64);
  for(const i of grid.cellList){const s=cellAt(i),d=Math.hypot(s.x-p.x,s.z-p.z);if(d>=60 && d<=200 && grid.route(s,n))return s;}
  throw new Error('no far start');
}

test('walkTo offGrid reaches a lawn far from every walking cell: road to the nearest cell, then dry ground (water still fails)',()=>{
  const lawn=farLawn(),w=new Wanderer(grid,card,{rng:()=>.5}),start=farStart(lawn);w.x=start.x;w.z=start.z;
  assert.equal(w.walkTo(lawn,{why:'lawn',drive:false}),false,'a plain walk has no route there (the old failure)');
  assert.equal(w.walkTo(lawn,{why:'lawn',drive:false,offGrid:true}),true);
  const end=w.path.at(-1);assert.ok(Math.hypot(end.x-lawn.x,end.z-lawn.z)<.01,'ends on the lawn itself');
  for(let k=1;k<w.path.length;k++)assert.ok(grid.clear(w.path[k-1],w.path[k],grid.approachBits),'never crosses water');
  const water=farWater(),v=new Wanderer(grid,card,{rng:()=>.5});v.x=start.x;v.z=start.z;
  assert.equal(v.walkTo(water,{why:'water',drive:false,offGrid:true}),false,'water is never a destination');
  assert.equal(v.path,null);
});

test('a call from a lawn far from every walking cell brings the resident across the island to 1~2 cells away (no PATH_FAILED)',async()=>{
  const lawn=farLawn(),f=walkTogether(farStart(lawn),()=>lawn,{until:150_000});
  await f.run();
  assert.equal(f.state.status,'CANCELLED',`ended ${f.state.status} ${f.state.reason??''}`);
  const end=f.samples.at(-1);
  assert.ok(end.d>=FOLLOW_STOP_MIN-.05 && end.d<=FOLLOW_STOP_MAX+.3,`stands beside the user (${end.d.toFixed(2)} m)`);
});

// ---- 15 · 16: home
const space='00000000-0000-4000-8000-000000000029';
function homeVisit({userInside=t=>({x:-2,z:-1}),leave=8000,reason='USER_LEFT',recall=null}={}){
  let now=0,registered=false,insideAt=null;const wander=new Wanderer(grid,card,{rng:()=>.5}),door=grid.nearest(wander.x+8,wander.z,24);
  const state={id,status:'PROPOSED',mode:'home',home:{spaceId:space,x:door.x,z:door.z,halfX:4.6,halfZ:3.6},target:{x:door.x,z:door.z,place:'world'}},indoor=[],calls=[];
  const api=async(method,path,body)=>{
    calls.push({action:body?.action,at:now});
    if(body?.action==='START')state.status='ACTIVE';
    if(body?.action==='STOP')state.stopped=true;
    if(body?.action==='ENTER_HOME')registered=true;
    if(body?.action==='EXIT_HOME'){registered=false;state.returnPosition={x:door.x,z:door.z,ry:0};}
    if(body?.action==='FAIL' && state.status==='ACTIVE'){state.status='FAILED';state.reason=body.reason;}
    if(state.status==='ACTIVE' && method==='GET'){
      if(Math.hypot(wander.x-door.x,wander.z-door.z)<=3 || registered)state.target={...(insideAt===null?{x:-2,z:-1}:userInside(now-insideAt)),place:`space:${space}`};
      if(wander.place!=='world' && insideAt===null)insideAt=now;
      if(insideAt!==null && now-insideAt>leave){state.status=reason==='USER_LEFT'?'CANCELLED':'FAILED';state.reason=reason;}
    }
    return {ok:true,status:200,json:structuredClone({...state,self:{x:wander.x,z:wander.z,place:wander.place},homeState:{userInside:state.target.place!=='world',agentRegistered:registered,agentHasPresence:registered,agentWorld:wander.place==='world',inside:registered&&wander.place!=='world'}})};
  };
  const life={};
  const sleep=async ms=>{for(let left=ms;left>0;left-=100){now+=Math.min(100,left);wander.step(Math.min(100,left)/1000);
    if(wander.place!=='world' && state.target.place!=='world' && state.status==='ACTIVE')indoor.push({t:now-(insideAt??now),d:Math.hypot(wander.x-state.target.x,wander.z-state.target.z),x:wander.x,z:wander.z});
    if(recall && state.stopped && !life.recalled){life.recalled=now;recall(client);}}
    await Promise.resolve();};
  const real=new Life({wander,card,api,now:()=>now,sleep,rng:()=>.5}),client=new ConversationInteractions({api,fencingToken:()=>1});real.interactions=client;
  return {wander,state,indoor,calls,life:real,client,marks:life,now:()=>now,run:async()=>{real.forceInteraction(id);await real.execute(real.agenda.take());}};
}

test('inside a home the companion stops 1~2 cells from the user, not on the user\'s exact spot',async()=>{
  const f=homeVisit();await f.run();
  const settled=f.indoor.filter(s=>s.t>3000);
  assert.ok(settled.length>5);
  for(const s of settled){assert.ok(s.d>=ROOM_STOP_MIN-.05,`not overlapping (${s.d.toFixed(2)} m)`);assert.ok(s.d<=ROOM_STOP_MAX+.3,`close by (${s.d.toFixed(2)} m)`);}
});

test('inside a home a user who moves gets a new spot at once; the old path is dropped',async()=>{
  // User stands at (-2,-1), then walks to the far corner (3,2) after 3 s.
  const f=homeVisit({userInside:t=>t<3000?{x:-2,z:-1}:{x:3,z:2},leave:9000});await f.run();
  const after=f.indoor.filter(s=>s.t>7000);
  assert.ok(after.length>3);
  for(const s of after){assert.ok(s.d>=FOLLOW_STOP_MIN-.05 && s.d<=FOLLOW_STOP_MAX+.3,`moved with the user (${s.d.toFixed(2)} m)`);}
});

test('after the user walks out of the home the companion comes out and takes the next call at once (keeps following)',async()=>{
  const next='00000000-0000-4000-8000-000000000030';let offered=null;
  const f=homeVisit({recall:client=>{client.deferred={id:next,interaction:true};}});
  f.client.offer=async(plan)=>{offered={plan,at:f.now()};return true;};
  await f.run();
  assert.equal(f.state.reason,'USER_LEFT');assert.equal(f.wander.place,'world');
  assert.ok(offered,'the conversation\'s new call is taken');assert.equal(offered.plan.id,next);
  assert.ok(offered.at-f.marks.recalled<1000,'right away, no detour back to old work first');
});

test('without a new call the companion waits at the door only a bounded moment; a failed visit does not wait',async()=>{
  const f=homeVisit();await f.run();
  const stop=f.calls.find(c=>c.action==='STOP').at;
  assert.ok(f.now()-stop>=HOME_REJOIN_WAIT_MS-100,'waits for the conversation to call it again');
  assert.ok(f.now()-stop<HOME_REJOIN_WAIT_MS+1000,'but not forever');assert.equal(f.wander.rest,0);assert.equal(f.life.state,'free');
  const failed=homeVisit({reason:'PERMISSION_CHANGED'});await failed.run();
  const stopped=failed.calls.find(c=>c.action==='STOP').at;
  assert.ok(failed.now()-stopped<1000,'a failed visit goes straight back to its work');
});
