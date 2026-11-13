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
  constructor({api,fencingToken,active=()=>true,log=()=>{},timeoutMs=2500}) {Object.assign(this,{api,fencingToken,active,log,timeoutMs});}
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
  async offer(plan,life) {
    if(!plan?.interaction || !UUID.test(plan.id??'') || !this.active())return false;
    if(life.task?.kind==='interaction' || life.agenda.has('interaction'))return false;
    // Existing promises and a train wait/ride have no resumable handoff contract; honor them first.
    if(life.task?.kind==='together' || ['waiting','riding'].includes(life.wander.tripPhase) || life.task && !life.task.interruptible){await this.request(plan.id,'DECLINE','BUSY');return false;}
    return life.forceInteraction(plan.id);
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
      let last={x:w.x,z:w.z},progressAt=life.now(),lastTarget=null;
      while(this.active() && !life.shouldYield()) {
        const state=await this.request(id);
        if(!state){await finish('FAIL','NETWORK');break;}
        if(!OPEN.has(state.status)){outcome=state;break;}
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
      // Stop acknowledgement follows actual movement cleanup, never just a chat cancellation.
      await this.request(id,'STOP');
      this.activePlan=null;life.state='free';
    }
  }
}
