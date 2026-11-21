// Conversation admission uses existing social plans. All movement runs inside Life.execute's body lock.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPEN=new Set(['PROPOSED','ACCEPTED','MEETING','ACTIVE']);
/** Companion stands this far from the user: beside or behind them, never on the same spot (about 3 m outdoors, 1~2 cells in a home). */
/** 동행 중인 주민을 다시 더블클릭 → 그 자리에 멈춰 서는 시간(초). life.mjs 는 rest>0 동안 다음 일을 시작하지 않는다. */
export const RELEASED_HOLD_S=300;
/**
 * 시연 고정 낚시 주민(나현): 사용자가 미니게임 · 63빌딩 · 가게에 들어가며 동행 계획이 끊겨도(끝인사 FAREWELL · 더블클릭 RELEASED 가 아님)
 * 낚시 자리로 돌아가지 않고 그 자리에서 이만큼(초) 기다린다. 사용자가 나오면 대화가 다시 불러(keepalive) 그대로 따라간다.
 */
export const COMPANION_WAIT_S=600;
export const releasedHold=(outcome,fixedFisher=false)=>{
  if(outcome?.status==='CANCELLED' && outcome?.reason==='RELEASED')return RELEASED_HOLD_S;
  if(fixedFisher && outcome?.reason!=='FAREWELL')return COMPANION_WAIT_S;
  return 0;
};

/** Outdoors the companion keeps about 3 m back, so both characters (and the people around) stay in the camera view. */
export const FOLLOW_GAP=3;
/** Closer than this is crowding the user: step back to FOLLOW_GAP. */
export const FOLLOW_STOP_MIN=2.2;
/** Within FOLLOW_STOP_MIN..FOLLOW_STOP_MAX the companion just stands and faces the user. */
export const FOLLOW_STOP_MAX=3.8;
/** Inside a home the room is small: the old 1~2 cells beside the user. */
export const ROOM_FOLLOW_GAP=1.6,ROOM_STOP_MIN=1,ROOM_STOP_MAX=2.4;
/** Farther than this the companion runs to catch up. */
const FOLLOW_RUN=6;
const TRAIL_STEP=0.75,TRAIL_MAX=80,TRAIL_JOIN=4;
/** After the user walks out of a home, the companion waits this long at the door for the conversation to call it again. */
export const HOME_REJOIN_WAIT_MS=10_000;
const AROUND=[0,Math.PI/2,-Math.PI/2,Math.PI/4,-Math.PI/4,3*Math.PI/4,-3*Math.PI/4,Math.PI];
/**
 * Bounded rejoin (live demo): a companion whose way is blocked, that is stuck, or that is extremely far away
 * (the user took a taxi / a water taxi to the farm island) reappears beside the user with a normal { t:warp, why:'rejoin' }.
 * Walking stays the default; at most REJOIN_MAX rejoins per REJOIN_WINDOW_MS, REJOIN_GAP_MS apart.
 */
export const REJOIN_FAR=120,REJOIN_GAP_MS=8_000,REJOIN_MAX=4,REJOIN_WINDOW_MS=120_000,REJOIN_STUCK_MS=12_000;

/**
 * Where the companion stands: `gap` from the user on the side it comes from (behind a walking user).
 * `fits` rejects a spot (wall, water, outside the room); the side then turns until one fits.
 */
export function standPoint(from,user,gap=FOLLOW_GAP,fits=()=>true){
  let dx=from.x-user.x,dz=from.z-user.z,d=Math.hypot(dx,dz);
  if(d<1e-3){dx=0;dz=1;d=1;}
  dx/=d;dz/=d;let first=null;
  for(const turn of AROUND){
    const c=Math.cos(turn),s=Math.sin(turn),p={x:user.x+(dx*c-dz*s)*gap,z:user.z+(dx*s+dz*c)*gap};
    first??=p;if(fits(p))return p;
  }
  return first;
}

/** The user's own footsteps. The companion walks them (not a road route of its own) and drops any old path the moment the user turns. */
export class FollowTrail {
  constructor(){this.points=[];}
  push(p){
    if(!Number.isFinite(p?.x) || !Number.isFinite(p?.z))return;
    const last=this.points.at(-1);
    if(!last || Math.hypot(p.x-last.x,p.z-last.z)>=TRAIL_STEP){this.points.push({x:p.x,z:p.z});if(this.points.length>TRAIL_MAX)this.points.shift();}
  }
  clear(){this.points=[];}
  /**
   * Trail points still ahead of the companion, ending `gap` behind the user. null when the companion is not on the trail.
   * It joins the newest footstep it can reach (`reach`, within TRAIL_JOIN): when the user turns back past it,
   * that is the way back, never the rest of the old way out.
   */
  route(self,user,gap=FOLLOW_GAP,fits,reach=()=>true){
    let k=-1;
    for(let i=this.points.length-1;i>=0;i--){const p=this.points[i];if(Math.hypot(p.x-self.x,p.z-self.z)<TRAIL_JOIN && reach(p)){k=i;break;}}
    if(k<0)return null;
    const ahead=this.points.slice(k+1).filter(p=>Math.hypot(p.x-user.x,p.z-user.z)>gap);
    return [...ahead,standPoint(ahead.at(-1)??self,user,gap,fits)];
  }
}

/** A home visit starts by coming to the user: within this distance (m) the resident walks to the home with them. */
export const HOME_JOIN_NEAR=6;
/** Has the resident reached the user (or is the user already in / on the way into the home)? Then it heads for the door. */
export function homeJoined(self,user,homeState,door){
  if(homeState?.userInside || !user || user.place!=='world' || !Number.isFinite(user.x) || !Number.isFinite(user.z))return true;
  // The user already waits at the door: walking to the door is walking to them.
  if(door && Math.hypot(user.x-door.x,user.z-door.z)<=HOME_JOIN_NEAR*2)return true;
  return Math.hypot(self.x-user.x,self.z-user.z)<=HOME_JOIN_NEAR;
}

/**
 * 같이 낚시 한 바퀴 (시연): 단계 이름은 브라우저 낚시와 같다 (remoteFishingMotion.js 가 그대로 그림).
 * 기다리는 시간만 매번 조금씩 다르다. 상태는 owner.fishCycle 하나 → 다시 불러도 낚싯대가 둘이 되지 않는다.
 */
export const FISH_CYCLE=[['charge',1200],['fly',600],['wait',null],['bite',900],['reel',2400],['claim',1400],['retrieve',450]];
export function fishingCycle(owner,now,rng=Math.random){
  let c=owner.fishCycle;
  if(!c){c=owner.fishCycle={i:0,at:now,wait:7000+rng()*7000};}
  for(let guard=0;guard<FISH_CYCLE.length;guard++){
    const [,ms]=FISH_CYCLE[c.i],len=ms??c.wait;
    if(now-c.at<len)break;
    c.at+=len;c.i=(c.i+1)%FISH_CYCLE.length;
    if(c.i===0)c.wait=7000+rng()*7000;
  }
  return FISH_CYCLE[c.i][0];
}

export function stopInteractionTravel(w) {
  w.path=null;w.destination=null;w.arrived=null;w.running=false;w.rest=0;
  if(w.driving){w.driving=false;w.carOff=true;}
  w.keepCar=false;w.courseStops=null;w.endTrip?.();
}

export class ConversationInteractions {
  constructor({api,fencingToken,active=()=>true,send=()=>false,prepareVehicle=()=>false,log=()=>{},timeoutMs=2500}) {Object.assign(this,{api,fencingToken,active,send,prepareVehicle,log,timeoutMs});this.rejoins=[];}
  /**
   * The user is fishing and the companion stands beside them: it fishes too (the normal fishing pose broadcast,
   * no catch and no reward), facing the way the user last walked (toward the water). Otherwise its rod is put away.
   */
  fishBeside(life,w,on,trail){
    if(on){
      if(!this.fishing){
        this.fishing=true;this.fishCycle=null;
        const p=trail?.points??[],a=p.at(-2),b=p.at(-1);
        this.fishYaw=a && b && Math.hypot(b.x-a.x,b.z-a.z)>1e-3?Math.atan2(b.x-a.x,b.z-a.z):w.yaw;
      }
      // 시연: 던지기 → 기다리기 → 입질 → 감기 → 낚아 올림 → 거두기를 되풀이 (보여 주기만, 잡은 물고기 · 보상 · 기록 없음)
      life.phase=fishingCycle(this,life.now(),life.rng??Math.random);
      if(Number.isFinite(this.fishYaw))w.yaw=this.fishYaw;
      w.rest=Infinity;
    }else if(this.fishing){this.fishing=false;this.fishCycle=null;life.phase='off';}
  }
  /** One bounded rejoin beside the user (see REJOIN_*). false when the budget is used up. */
  rejoinBeside(life,w,user,why){
    const now=life.now();
    this.rejoins=this.rejoins.filter(t=>now-t<REJOIN_WINDOW_MS);
    if(!Number.isFinite(user?.x) || !Number.isFinite(user?.z) || this.rejoins.length>=REJOIN_MAX || now-(this.rejoins.at(-1)??-Infinity)<REJOIN_GAP_MS)return false;
    const onGrid=p=>w.grid.canWalk(p.x,p.z);
    const spot=standPoint(w,user,FOLLOW_GAP,onGrid);
    stopInteractionTravel(w);
    if(onGrid(spot))w.teleport(spot,'rejoin');else w.teleportRaw(spot.x,spot.z,'rejoin');
    w.rest=Infinity;w.yaw=Math.atan2(user.x-w.x,user.z-w.z);
    this.rejoins.push(now);this.log(`동행 재합류 (${why}): 부른 사람 곁으로`);
    return true;
  }
  async request(id,action=null,reason=null) {
    const fence=this.fencingToken();
    if(!UUID.test(id??'') || !Number.isSafeInteger(fence) || fence<=0)return null;
    const url=`/api/v1/agent/interactions/${id}`;
    let timer;
    const operation=Promise.resolve().then(()=>this.api(action?'POST':'GET',action?url:`${url}?fencingToken=${fence}`,
      action?{fencingToken:fence,action,reason}:undefined)).catch(()=>null);
    const r=await Promise.race([operation,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),this.timeoutMs);})]).finally(()=>clearTimeout(timer));
    return r?.ok?r.json:null;
  }
  /** Every ignored or refused call leaves its reason in the log (once per plan and reason). */
  skip(plan,why){
    const key=`${plan?.id}:${why}`;
    if(this.skipped===key)return false;
    this.skipped=key;this.log(`동행 요청 ${plan?.id??'?'} 보류: ${why}`);return false;
  }
  async offer(plan,life) {
    if(!plan?.interaction || !UUID.test(plan.id??''))return false;
    if(!this.active())return this.skip(plan,'runner_inactive');
    if(life.task?.kind==='interaction' && life.task.args?.planId===plan.id || life.agenda.peek('interaction')?.args?.planId===plan.id)return false;
    const state=await this.request(plan.id);
    if(!state)return this.skip(plan,'state_unreadable');
    if(state.status!=='PROPOSED')return false;
    // A call (and "같이 가자" after it) comes now: the body drops what it is doing except a moment that cannot be cut.
    if(['conversation','follow'].includes(state.mode)){
      if(life.task?.kind==='interaction'){this.deferred=plan;return this.skip(plan,'after_current_interaction');}
      const queued=life.forceInteraction(plan.id,{conversation:true});
      if(!queued)return this.skip(plan,life.interactionRefusal??'not_queued');
      if(life.hardToStop?.())this.log(`동행 요청 ${plan.id}: 지금은 바로 못 끊는 중 (${life.wander.tripPhase??life.wander.place}) — 끝나는 대로 감`);
      return true;
    }
    // A plan handed over from the running one (follow → home / ride) is taken right after it, like a call.
    if(life.task?.kind==='interaction'){this.deferred=plan;return this.skip(plan,'after_current_interaction');}
    if(life.agenda.has('interaction'))return this.skip(plan,'interaction_busy');
    // Existing promises and a train wait/ride have no resumable handoff contract; honor them first.
    if(life.task?.kind==='together' || ['waiting','riding'].includes(life.wander.tripPhase) || life.task && !life.task.interruptible){this.skip(plan,'declined_busy');await this.request(plan.id,'DECLINE','BUSY');return false;}
    return life.forceInteraction(plan.id) || this.skip(plan,life.interactionRefusal??'not_queued');
  }
  async answerRide(message){
    if(!this.activePlan || this.vehicleMode!=='ride_agent_driver')return null;
    const current=await this.request(this.activePlan);
    return this.active() && current?.status==='ACTIVE' && current.mode==='ride_agent_driver'
      && current.target?.publicId===message.from && current.vehicle?.driving===true && !current.vehicle.seated;
  }
  /** Life calls this once the body is free again: a call that arrived while the previous one was finishing (switching residents) is taken at once. */
  async afterInteraction(life){
    const next=this.deferred;this.deferred=null;
    if(next)await this.offer(next,life).catch(()=>false);
  }
  onMessage(message){if(message.t==='ride.denied' && this.vehicleMode==='ride_user_driver')this.rideError='BOARDING_FAILED';}
  async stopVehicle(life,id,mode){
    this.send({t:'ride.cancel'});this.send({t:'ride.leave'});stopInteractionTravel(life.wander);life.wander.rest=Infinity;
    const until=life.now()+5000;
    do{
      const current=await this.request(id),v=current?.vehicle;
      if(v && !v.agentSeated && (mode!=='ride_agent_driver' || !v.driving)){
        if(mode==='ride_user_driver' && Number.isFinite(current.self?.x) && Number.isFinite(current.self?.z)){
          // Official server disembark position, not a route correction or teleport command.
          life.wander.x=current.self.x;life.wander.z=current.self.z;
        }
        this.cleanupId=null;this.blockedInteraction=false;return true;
      }
      await life.sleep(250);
    }while(life.now()<until);
    this.cleanupId=id;this.cleanupMode=mode;this.blockedInteraction=true;return false;
  }
  async reconcile(life){
    if(!this.blockedInteraction || !this.cleanupId)return;
    const id=this.cleanupId;
    if(this.cleanupMode==='home'){
      if(!await this.stopHome(life,id)){return;}
      const ack=await this.request(id,'STOP');if(ack?.stopped){life.wander.rest=0;life.state='free';}else{this.cleanupId=id;this.cleanupMode='home';this.blockedInteraction=true;life.wander.rest=Infinity;}return;
    }else if(!['ride_agent_driver','ride_user_driver'].includes(this.cleanupMode)){
      stopInteractionTravel(life.wander);
      const ack=await this.request(id,'STOP');
      if(ack?.stopped){this.cleanupId=null;this.blockedInteraction=false;life.wander.rest=0;life.state='free';}return;
    }
    const current=await this.request(this.cleanupId),v=current?.vehicle;
    if(v && !v.agentSeated && (this.cleanupMode!=='ride_agent_driver' || !v.driving)){
      if(this.cleanupMode==='ride_user_driver' && Number.isFinite(current.self?.x) && Number.isFinite(current.self?.z)){
        life.wander.x=current.self.x;life.wander.z=current.self.z;
      }
      const ack=await this.request(id,'STOP');if(ack?.stopped){this.cleanupId=null;this.blockedInteraction=false;life.wander.rest=0;life.state='free';}else{this.cleanupId=id;this.blockedInteraction=true;}
    }
  }
  async stopHome(life,id){
    const w=life.wander;stopInteractionTravel(w);w.rest=Infinity;
    let state=await this.request(id);
    if(w.place==='world' && state?.homeState?.agentHasPresence===false && state.homeState.agentWorld){this.cleanupId=null;this.blockedInteraction=false;return true;}
    const result=await this.request(id,'EXIT_HOME');
    const position=result?.returnPosition??state?.returnPosition;
    if(position && Number.isFinite(position.x) && Number.isFinite(position.z)){
      // A completed normal space exit changes coordinate frames; this never repairs a failed world route.
      w.place='world';w.teleportRaw(position.x,position.z,null);w.yaw=Number(position.ry)||0;await life.syncPlace?.();
    }
    const until=life.now()+5000;
    do{
      state=await this.request(id);
      if(state?.homeState?.agentHasPresence===false && state.homeState.agentWorld && w.place==='world'){
        this.cleanupId=null;this.blockedInteraction=false;return true;
      }
      await life.sleep(250);
    }while(life.now()<until);
    this.cleanupId=id;this.cleanupMode='home';this.blockedInteraction=true;return false;
  }
  async performHome(life,id,initial,finish){
    const w=life.wander,h=initial.home,place=`space:${h?.spaceId}`;
    if(!UUID.test(h?.spaceId??'') || ![h.x,h.z,h.halfX,h.halfZ].every(Number.isFinite)){
      await finish('FAIL','INVALID_TARGET');return {ok:false,failure:'INVALID_TARGET',count:0};
    }
    let entered=false,joined=false,last={x:w.x,z:w.z},progressAt=life.now(),aim=null,routedFor=null;
    const trail=new FollowTrail();
    while(this.active() && !life.shouldYield()){
      const state=await this.request(id);
      if(!state){await finish('FAIL','NETWORK');break;}
      if(state.status!=='ACTIVE'){
        // The user walked out of the home: the conversation goes on, so the companion comes out and waits at the door to follow again.
        this.rejoin=state.reason==='USER_LEFT' && entered;
        return {ok:state.status==='CANCELLED',failure:state.status==='CANCELLED'?null:state.reason??'STOPPED',count:0,summary:'집 방문 종료',interactionId:id};
      }
      life.step?.();const inside=state.homeState;
      if(!inside){await finish('FAIL','ENTRY_FAILED');break;}
      if(!entered && inside.agentRegistered){
        entered=true;stopInteractionTravel(w);w.place=place;w.teleportRaw(0,h.halfZ-1.2,null);w.yaw=Math.PI;await life.syncPlace?.();
      }
      if(entered){
        if(inside.inside && state.target?.place===place){
          // Indoors: 1~2 cells beside/behind the user, never on their spot; a new user position replaces the old path.
          const user=state.target,room=p=>Math.abs(p.x)<=h.halfX-.8 && Math.abs(p.z)<=h.halfZ-.8;
          const distance=Math.hypot(w.x-user.x,w.z-user.z);
          if(distance>=ROOM_STOP_MIN && distance<=ROOM_STOP_MAX){stopInteractionTravel(w);w.rest=Infinity;w.yaw=Math.atan2(user.x-w.x,user.z-w.z);aim=null;}
          else{
            const raw=standPoint(w,user,ROOM_FOLLOW_GAP,room),spot={x:Math.max(-h.halfX+.8,Math.min(h.halfX-.8,raw.x)),z:Math.max(-h.halfZ+.8,Math.min(h.halfZ-.8,raw.z))};
            if(!w.path || !aim || Math.hypot(aim.x-spot.x,aim.z-spot.z)>.5){w.walkInside([spot.x,spot.z]);aim=spot;}
          }
        }
      }else if(!joined && !(joined=homeJoined(w,state.target,inside,h))){
        // Far away when asked: first walk to the user (their footsteps, like following), then go to the home together.
        const step=this.followStep(w,state.target,trail,routedFor,id);
        if(step==='stand'){routedFor=null;progressAt=life.now();last={x:w.x,z:w.z};}
        else{
          if(Math.hypot(w.x-last.x,w.z-last.z)>.5){last={x:w.x,z:w.z};progressAt=life.now();}
          // No way to the user (or stuck): go to the door instead; the visit itself never fails for this.
          if(step==='failed' || life.now()-progressAt>20_000){joined=true;progressAt=life.now();stopInteractionTravel(w);}
          else if(step==='routed')routedFor={x:state.target.x,z:state.target.z};
        }
      }else{
        if(routedFor){stopInteractionTravel(w);routedFor=null;}
        const distance=Math.hypot(w.x-h.x,w.z-h.z);
        if(distance<=1.5){
          stopInteractionTravel(w);w.rest=Infinity;progressAt=life.now();
          if(inside.userInside && state.self && Math.hypot(state.self.x-h.x,state.self.z-h.z)<=2){
            // Server revalidates connection/fence/door and invokes the existing entry service atomically with cancellation.
            await this.request(id,'ENTER_HOME');
          }
        }else{
          if(Math.hypot(w.x-last.x,w.z-last.z)>.5){last={x:w.x,z:w.z};progressAt=life.now();}
          if(life.now()-progressAt>20_000){await finish('FAIL','PATH_FAILED');break;}
          if(!w.path){
            const why=`interaction-home:${id}`,roadReached=w.arrived===why;
            if(roadReached || !w.walkTo(h,{why,drive:false,run:true}) || w.length<=.05){
              // Songpa residential entrances sit ~34m beyond the baked main road component.
              // Reuse the bounded dry-ground route; never snap/warp across that gap.
              if(!w.walkNear([h.x,h.z],48,{why,drive:false})){await finish('FAIL','PATH_FAILED');break;}
            }
          }
        }
      }
      await life.sleep(500);
    }
    const ended=await finish('FAIL',this.active()?'PREEMPTED':'STOPPED');return {ok:false,failure:ended?.reason??'STOPPED',count:0,summary:'집 방문 중단',interactionId:id};
  }
  async performVehicle(life,id,initial,finish){
    const w=life.wander,aiDrives=initial.mode==='ride_agent_driver';
    let boarded=false,departed=false,parking=false,asked=false,progressAt=life.now(),last={x:w.x,z:w.z},approach=null;
    this.rideError=null;
    if(aiDrives){
      if(!this.prepareVehicle(initial)){await finish('FAIL','VEHICLE_CHANGED');return {ok:false,failure:'VEHICLE_CHANGED',count:0};}
      w.chooseVehicle(true);w.keepCar=true;w.rest=Infinity;
    }else if(!initial.vehicle?.driverPublicId){
      await finish('FAIL','NETWORK');return {ok:false,failure:'NETWORK',count:0};
    }
    const boardingUntil=life.now()+45_000;
    while(this.active() && !life.shouldYield()){
      const state=await this.request(id);
      if(!state){await finish('FAIL','NETWORK');break;}
      if(state.status!=='ACTIVE')return {ok:state.status==='CANCELLED',failure:state.status==='CANCELLED'?null:state.reason??'STOPPED',count:0,summary:'차량 동행 종료',interactionId:id};
      life.step?.();const v=state.vehicle;
      if(!v || this.rideError){await finish('FAIL',this.rideError??'VEHICLE_CHANGED');break;}
      if(v.seated)boarded=true;
      if(!boarded && life.now()>boardingUntil){await finish('FAIL','BOARDING_FAILED');break;}
      if(!aiDrives){
        if(!boarded && !asked){
          const target=state.target,distance=Math.hypot(w.x-target.x,w.z-target.z);
          if(distance>4.5){
            if(!approach || !w.path){
              const why=`interaction-board:${id}`,roadReached=w.arrived===why;
              if(roadReached || !w.walkTo(target,{why,drive:false,run:true,offGrid:true}) || w.length<=.05){
                if(!w.walkNear([target.x,target.z],24,{why,drive:false})){await finish('FAIL','PATH_FAILED');break;}
              }
              approach={x:target.x,z:target.z};
            }
          }else{
            stopInteractionTravel(w);w.rest=Infinity;
            if(!this.send({t:'ride.ask',to:v.driverPublicId})){await finish('FAIL','NETWORK');break;}asked=true;
          }
        }
        if(boarded){
          stopInteractionTravel(w);w.rest=Infinity;
          if(Number.isFinite(state.self?.x) && Number.isFinite(state.self?.z)){w.x=state.self.x;w.z=state.self.z;}
        }
        if(boarded && !v.agentSeated){
          const done=await finish('DONE');
          // Out of the user's car: the conversation goes on, so the resident waits beside the car to follow again.
          this.rejoin=done?.status==='DONE';
          return {ok:done?.status==='DONE',count:0,summary:'동승 후 하차',interactionId:id};
        }
      }else if(boarded){
        const target=state.destination,radius=Math.max(.5,(Number(target?.radius)||3)-2.5); // Leave room for the normal passenger exit spot.
        if(!Number.isFinite(target?.x) || !Number.isFinite(target?.z)){await finish('FAIL','INVALID_TARGET');break;}
        const selfNear=state.self && Math.hypot(state.self.x-target.x,state.self.z-target.z)<=radius;
        const userNear=state.target && Math.hypot(state.target.x-target.x,state.target.z-target.z)<=radius;
        if(selfNear && userNear && !parking){stopInteractionTravel(w);w.rest=Infinity;parking=true;}
        if(parking){if(!v.seated && !v.driving){const done=await finish('DONE');this.rejoin=done?.status==='DONE';return {ok:done?.status==='DONE',count:0,summary:'차량 목적지 도착·하차',interactionId:id};}}
        else if(!v.seated){await finish('FAIL','STOPPED');break;}
        else{
          if(Math.hypot(w.x-last.x,w.z-last.z)>.5){last={x:w.x,z:w.z};progressAt=life.now();}
          if(life.now()-progressAt>15_000){await finish('FAIL','PATH_FAILED');break;}
          if(!departed){
            if(!w.walkTo(target,{why:`interaction-ride:${id}`,drive:true,run:false})){await finish('FAIL','PATH_FAILED');break;}
            w.keepCar=true;departed=true;
          }else if(!w.path && !selfNear){await finish('FAIL','PATH_FAILED');break;}
        }
      }
      await life.sleep(500);
    }
    const ended=await finish('FAIL',this.active()?'PREEMPTED':'STOPPED');
    return {ok:false,failure:ended?.reason??'STOPPED',count:0,summary:'차량 동행 중단',interactionId:id};
  }
  /**
   * One check of following on the island: stand about 3 m beside/behind a still user, walk the user's own trail when they move.
   * A new user position replaces the old path at once (no walking an old route to its end, no turning back to it).
   * Returns 'stand' | 'walking' (keep the current path) | 'routed' (a new path) | 'failed'.
   */
  followStep(w,user,trail,routedFor,id){
    trail.push(user);
    const distance=Math.hypot(w.x-user.x,w.z-user.z),why=`interaction:${id}`;
    const fits=p=>w.grid.clear(p,p,w.grid.approachBits);
    if(distance>=FOLLOW_STOP_MIN && distance<=FOLLOW_STOP_MAX){
      stopInteractionTravel(w);w.rest=Infinity;w.yaw=Math.atan2(user.x-w.x,user.z-w.z);return 'stand';
    }
    // Both beyond the walk map (farm island and other off-grid ground): straight steps beside the user, no road routing.
    if(!w.grid.canWalk(user.x,user.z) && !w.grid.canWalk(w.x,w.z) && distance<=40){
      const spot=standPoint(w,user,FOLLOW_GAP);
      const changed=!routedFor || Math.hypot(routedFor.x-user.x,routedFor.z-user.z)>0.5;
      if(!changed && w.path)return 'walking';
      return w.straightOffGrid?.(spot.x,spot.z,why,{run:distance>FOLLOW_RUN})?'routed':'failed';
    }
    // Near: any step of the user re-routes. Far (crossing the island): a real road route, refreshed per 1.5 m.
    const changed=!routedFor || Math.hypot(routedFor.x-user.x,routedFor.z-user.z)>(distance>12?1.5:0.5);
    if(!changed && w.path)return 'walking';
    if(distance<FOLLOW_STOP_MIN){
      // On top of the user (they walked into the companion): one step aside, never sharing the spot.
      const spot=standPoint(w,user,FOLLOW_GAP,fits);
      if(w.walkPath([spot],why))return 'routed';
      stopInteractionTravel(w);w.rest=Infinity;return 'stand';
    }
    const run=distance>FOLLOW_RUN,route=trail.route(w,user,FOLLOW_GAP,fits,p=>w.grid.clear(w,p,w.grid.approachBits));
    if(route && w.walkPath(route,why,{run}))return 'routed';
    const spot=standPoint(w,user,FOLLOW_GAP,fits);
    if(distance<=8 && w.walkPath([spot],why,{run}))return 'routed';
    // Far away (the first approach across the island): a real route to the spot beside the user.
    // The user may stand far from any walking cell (park lawn, plaza fountain): road to the nearest cell, then dry ground.
    const roadReached=!changed && w.arrived===why,far={why,drive:false,run:true,offGrid:true};
    const routed=roadReached?false:w.walkTo(spot,far) || w.walkTo(user,far);
    if(roadReached || !routed || (!w.path || w.length<=0.05)){
      if(!w.walkNear([spot.x,spot.z],24,{why,drive:false}) && !w.walkNear([user.x,user.z],24,{why,drive:false}))return 'failed';
    }
    return 'routed';
  }
  /**
   * Out of the home with the user, the companion stands at the door until the still-open conversation calls it again
   * (that call is deferred and taken right after this task), instead of walking back to its old work in between.
   * Bounded: without a call it returns to its work after HOME_REJOIN_WAIT_MS.
   */
  async awaitRecall(life){
    const w=life.wander,until=life.now()+HOME_REJOIN_WAIT_MS;
    w.rest=Infinity;
    while(!this.deferred && this.active() && life.now()<until){life.step?.();await life.sleep(250);}
    w.rest=0;
  }
  async perform(life,id) {
    const w=life.wander;
    let outcome=null;
    const finish=async(action,reason=null)=>{const result=await this.request(id,action,reason);if(result)outcome=result;return result;};
    try {
      if(!this.active())return {ok:false,failure:'STOPPED',count:0,summary:'동행 실행기 정지'};
      const first=await this.request(id);
      // A restarted/requeued task cannot adopt an already active interaction.
      if(!first || first.status!=='PROPOSED')return {ok:false,failure:'INTERACTION_CLOSED',count:0,summary:'새 동행 요청이 아님'};
      const accepted=await finish('START');
      if(!accepted || accepted.status!=='ACTIVE'){
        // START may have committed even if its HTTP reply was lost. Only this same attempt can recover that ACK.
        const check=await this.request(id);
        if(check?.status!=='ACTIVE')return {ok:false,failure:'INTERACTION_CLOSED',count:0,summary:'동행 수락을 확인하지 못함'};
      }
      this.activePlan=id;life.state='interaction';stopInteractionTravel(w);w.rest=Infinity;w.anim=null;
      if(first.mode==='home'){this.homeMode=true;return await this.performHome(life,id,first,finish);}
      if(['ride_agent_driver','ride_user_driver'].includes(first.mode)){
        this.vehicleMode=first.mode;return await this.performVehicle(life,id,first,finish);
      }
      let last={x:w.x,z:w.z},progressAt=life.now(),lastTarget=null;
      const trail=new FollowTrail();
      while(this.active() && !life.shouldYield()) {
        const state=await this.request(id);
        if(!state){await finish('FAIL','NETWORK');break;}
        if(!OPEN.has(state.status)){outcome=state;break;}
        if(state.mode==='home'){this.homeMode=true;return await this.performHome(life,id,state,finish);}
        if(['ride_agent_driver','ride_user_driver'].includes(state.mode)){
          this.vehicleMode=state.mode;return await this.performVehicle(life,id,state,finish);
        }
        // 시연: 부른 사람이 게임 · 가게 · 집 안에 있는 동안 섬 그 자리에서 기다린다. 나오면 그대로 다시 따라간다 (멀면 제한된 재합류).
        if(state.status==='ACTIVE' && state.apart===true && w.place==='world'){
          stopInteractionTravel(w);this.fishBeside(life,w,false);w.rest=Infinity;life.step?.();
          trail.clear();lastTarget=null;progressAt=life.now();last={x:w.x,z:w.z};
          await life.sleep(750);continue;
        }
        if(state.status!=='ACTIVE' || !state.target || state.target.place!=='world' || w.place!=='world'){
          await finish('FAIL','SPACE_CHANGED');break;
        }
        life.step?.();
        // A player can borrow only the resident already following them. This is pose-only: it never creates a second catch or reward.
        const shared=state.mode==='follow'&&state.followAction?.kind==='fishing'?state.followAction:null;
        if(shared){
          stopInteractionTravel(w);w.rest=Infinity;w.anim='fish';life.phase=shared.phase||'wait';
          await life.sleep(500);continue;
        }
        if(w.anim==='fish'){w.anim=null;life.phase='off';}
        const target=state.mode==='destination'?state.destination:state.target;
        if(!Number.isFinite(target?.x) || !Number.isFinite(target?.z)){await finish('FAIL','INVALID_TARGET');break;}
        const distance=Math.hypot(w.x-target.x,w.z-target.z);
        if(state.mode==='destination') {
          const radius=Number(target.radius)||3;
          const userNear=Math.hypot(state.target.x-target.x,state.target.z-target.z)<=radius;
          const selfNear=state.self && Math.hypot(state.self.x-target.x,state.self.z-target.z)<=radius;
          if(userNear && selfNear){stopInteractionTravel(w);if(await finish('DONE'))break;}
          if(distance>radius) {
            const moved=Math.hypot(w.x-last.x,w.z-last.z)>0.5;
            if(moved){last={x:w.x,z:w.z};progressAt=life.now();}
            if(life.now()-progressAt>15_000){await finish('FAIL','PATH_FAILED');break;}
            const changed=!lastTarget || Math.hypot(lastTarget.x-target.x,lastTarget.z-target.z)>1.5;
            if(changed || !w.path){
              const why=`interaction:${id}`;
              const roadReached=!changed && w.arrived===why;
              const routed=roadReached?false:w.walkTo(target,{why,drive:false,run:true,offGrid:true});
              // A snapped road target may yield two identical points. Finish on the existing dry-ground approach route.
              if(roadReached || !routed || ((!w.path || w.length<=0.05) && distance>radius)){
                if(!w.walkNear([target.x,target.z],24,{why,drive:false})){await finish('FAIL','PATH_FAILED');break;}
              }
              lastTarget={x:target.x,z:target.z};
            }
          }
        } else {
          // Extremely far (taxi, water taxi): rejoin at once instead of a walk across the whole island.
          const rejoined=distance>REJOIN_FAR && this.rejoinBeside(life,w,target,'far');
          if(rejoined)trail.clear();
          const step=rejoined?'stand':this.followStep(w,target,trail,lastTarget,id);
          this.fishBeside(life,w,step==='stand' && target.fishing===true,trail);
          if(step==='stand'){lastTarget=null;progressAt=life.now();last={x:w.x,z:w.z};}
          else{
            if(Math.hypot(w.x-last.x,w.z-last.z)>0.5){last={x:w.x,z:w.z};progressAt=life.now();}
            const stuck=life.now()-progressAt>REJOIN_STUCK_MS;
            if(step==='failed' || stuck){
              // No way (water, walls) or stuck: a bounded rejoin beside the user; only when that budget is used up does the follow fail.
              if(this.rejoinBeside(life,w,target,step==='failed'?'path':'stuck')){lastTarget=null;trail.clear();progressAt=life.now();last={x:w.x,z:w.z};}
              else if(distance<=8){stopInteractionTravel(w);w.rest=Infinity;progressAt=life.now();}
              else if(life.now()-progressAt>15_000 || step==='failed'){await finish('FAIL','PATH_FAILED');break;}
            }
            else if(step==='routed')lastTarget={x:target.x,z:target.z};
          }
        }
        await life.sleep(750);
      }
      if(!outcome || OPEN.has(outcome.status))await finish('FAIL',this.active()?'PREEMPTED':'STOPPED');
      return outcome?.status==='DONE' || outcome?.status==='CANCELLED'
        ? {ok:true,count:0,summary:'동행 종료',interactionId:id}
        : {ok:false,failure:outcome?.reason??'STOPPED',count:0,summary:'동행 중단',interactionId:id};
    } finally {
      this.fishBeside(life,w,false);
      stopInteractionTravel(w);
      const clean=this.homeMode?await this.stopHome(life,id):!this.vehicleMode || await this.stopVehicle(life,id,this.vehicleMode);
      // Stop acknowledgement follows actual movement cleanup, never just a chat cancellation.
      const ack=clean?await this.request(id,'STOP'):null;
      // 시연: 동행 중에 다시 더블클릭(RELEASED)이면 하던 일로 돌아가지 않고 그 자리에 잠깐 멈춰 선다 (다음 대화가 오면 바로 풀림).
      if(clean && ack?.stopped){w.rest=releasedHold(outcome,!!life.fixedFishSpot);life.state='free';}
      else{this.cleanupId=id;this.cleanupMode=this.homeMode?'home':this.vehicleMode??'conversation';this.blockedInteraction=true;w.rest=Infinity;life.state='cleanup_required';}
      const rejoin=this.rejoin && clean && ack?.stopped;
      this.activePlan=null;this.vehicleMode=null;this.homeMode=false;this.rejoin=false;
      if(rejoin)await this.awaitRecall(life);
    }
  }
}
