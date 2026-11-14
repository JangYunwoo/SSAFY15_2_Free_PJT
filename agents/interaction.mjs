// Conversation admission uses existing social plans. All movement runs inside Life.execute's body lock.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPEN=new Set(['PROPOSED','ACCEPTED','MEETING','ACTIVE']);
const FOLLOW_DISTANCE=4; // Keep conversational distance without forcing the exact occupied/off-grid human point.

export function stopInteractionTravel(w) {
  w.path=null;w.destination=null;w.arrived=null;w.running=false;w.rest=0;
  if(w.driving){w.driving=false;w.carOff=true;}
  w.keepCar=false;w.courseStops=null;w.endTrip?.();
}

export class ConversationInteractions {
  constructor({api,fencingToken,active=()=>true,send=()=>false,prepareVehicle=()=>false,log=()=>{},timeoutMs=2500}) {Object.assign(this,{api,fencingToken,active,send,prepareVehicle,log,timeoutMs});}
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
    if(life.task?.kind==='interaction' || life.agenda.has('interaction'))return this.skip(plan,'interaction_busy');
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
    let entered=false,last={x:w.x,z:w.z},progressAt=life.now();
    while(this.active() && !life.shouldYield()){
      const state=await this.request(id);
      if(!state){await finish('FAIL','NETWORK');break;}
      if(state.status!=='ACTIVE')return {ok:state.status==='CANCELLED',failure:state.status==='CANCELLED'?null:state.reason??'STOPPED',count:0,summary:'집 방문 종료',interactionId:id};
      life.step?.();const inside=state.homeState;
      if(!inside){await finish('FAIL','ENTRY_FAILED');break;}
      if(!entered && inside.agentRegistered){
        entered=true;stopInteractionTravel(w);w.place=place;w.teleportRaw(0,h.halfZ-1.2,null);w.yaw=Math.PI;await life.syncPlace?.();
      }
      if(entered){
        if(inside.inside && state.target?.place===place){
          const target=state.target,x=Math.max(-h.halfX+.8,Math.min(h.halfX-.8,target.x)),z=Math.max(-h.halfZ+.8,Math.min(h.halfZ-.8,target.z));
          if(Math.hypot(w.x-x,w.z-z)>1.3){if(!w.path)w.walkInside([x,z]);}
          else{w.path=null;w.destination=null;w.rest=Infinity;}
        }
      }else{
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
              if(roadReached || !w.walkTo(target,{why,drive:false,run:true}) || w.length<=.05){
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
        if(boarded && !v.agentSeated){const done=await finish('DONE');return {ok:done?.status==='DONE',count:0,summary:'동승 후 하차',interactionId:id};}
      }else if(boarded){
        const target=state.destination,radius=Math.max(.5,(Number(target?.radius)||3)-2.5); // Leave room for the normal passenger exit spot.
        if(!Number.isFinite(target?.x) || !Number.isFinite(target?.z)){await finish('FAIL','INVALID_TARGET');break;}
        const selfNear=state.self && Math.hypot(state.self.x-target.x,state.self.z-target.z)<=radius;
        const userNear=state.target && Math.hypot(state.target.x-target.x,state.target.z-target.z)<=radius;
        if(selfNear && userNear && !parking){stopInteractionTravel(w);w.rest=Infinity;parking=true;}
        if(parking){if(!v.seated && !v.driving){const done=await finish('DONE');return {ok:done?.status==='DONE',count:0,summary:'차량 목적지 도착·하차',interactionId:id};}}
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
      while(this.active() && !life.shouldYield()) {
        const state=await this.request(id);
        if(!state){await finish('FAIL','NETWORK');break;}
        if(!OPEN.has(state.status)){outcome=state;break;}
        if(state.mode==='home'){this.homeMode=true;return await this.performHome(life,id,state,finish);}
        if(['ride_agent_driver','ride_user_driver'].includes(state.mode)){
          this.vehicleMode=state.mode;return await this.performVehicle(life,id,state,finish);
        }
        if(state.status!=='ACTIVE' || !state.target || state.target.place!=='world' || w.place!=='world'){
          await finish('FAIL','SPACE_CHANGED');break;
        }
        life.step?.();
        const target=state.mode==='destination'?state.destination:state.target;
        if(!Number.isFinite(target?.x) || !Number.isFinite(target?.z)){await finish('FAIL','INVALID_TARGET');break;}
        const distance=Math.hypot(w.x-target.x,w.z-target.z);
        if(state.mode==='destination') {
          const radius=Number(target.radius)||3;
          const userNear=Math.hypot(state.target.x-target.x,state.target.z-target.z)<=radius;
          const selfNear=state.self && Math.hypot(state.self.x-target.x,state.self.z-target.z)<=radius;
          if(userNear && selfNear){stopInteractionTravel(w);if(await finish('DONE'))break;}
        } else if(distance<=FOLLOW_DISTANCE) {
          stopInteractionTravel(w);w.rest=Infinity;lastTarget=null;progressAt=life.now();
        }
        if(distance>(state.mode==='destination'?(Number(target.radius)||3):FOLLOW_DISTANCE)) {
          const moved=Math.hypot(w.x-last.x,w.z-last.z)>0.5;
          if(moved){last={x:w.x,z:w.z};progressAt=life.now();}
          if(life.now()-progressAt>15_000){await finish('FAIL','PATH_FAILED');break;}
          const changed=!lastTarget || Math.hypot(lastTarget.x-target.x,lastTarget.z-target.z)>1.5;
          if(changed || !w.path){
            const why=`interaction:${id}`;
            const roadReached=!changed && w.arrived===why;
            const routed=roadReached?false:w.walkTo(target,{why,drive:false,run:true});
            // A snapped road target may yield two identical points. Finish on the existing dry-ground approach route.
            if(roadReached || !routed || ((!w.path || w.length<=0.05) && distance>FOLLOW_DISTANCE)){
              if(!w.walkNear([target.x,target.z],24,{why,drive:false})){await finish('FAIL','PATH_FAILED');break;}
            }
            lastTarget={x:target.x,z:target.z};
          }
        }
        await life.sleep(750);
      }
      if(!outcome || OPEN.has(outcome.status))await finish('FAIL',this.active()?'PREEMPTED':'STOPPED');
      return outcome?.status==='DONE' || outcome?.status==='CANCELLED'
        ? {ok:true,count:0,summary:'동행 종료',interactionId:id}
        : {ok:false,failure:outcome?.reason??'STOPPED',count:0,summary:'동행 중단',interactionId:id};
    } finally {
      stopInteractionTravel(w);
      const clean=this.homeMode?await this.stopHome(life,id):!this.vehicleMode || await this.stopVehicle(life,id,this.vehicleMode);
      // Stop acknowledgement follows actual movement cleanup, never just a chat cancellation.
      const ack=clean?await this.request(id,'STOP'):null;
      if(clean && ack?.stopped){w.rest=0;life.state='free';}
      else{this.cleanupId=id;this.cleanupMode=this.homeMode?'home':this.vehicleMode??'conversation';this.blockedInteraction=true;w.rest=Infinity;life.state='cleanup_required';}
      this.activePlan=null;this.vehicleMode=null;this.homeMode=false;
    }
  }
}
