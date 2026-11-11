import {createLab} from './constructionLabRules.js';
import {createRoofAssembly} from './constructionRoofAssembly.js';
import teamSpec from '../../../shared/construction-team.json' with {type:'json'};

export const TEAM_CONSTRUCTION_STAGES = teamSpec.stages;
export const CONSTRUCTION_KEYS = ['KeyW','KeyA','KeyS','KeyD','KeyE','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyR','KeyF'];
export const constructionKeyMask = keys => CONSTRUCTION_KEYS.reduce((mask,key,i)=>mask|(keys.has(key)?2**i:0),0);

// 서버 스냅샷을 싱글과 같은 그리기 형식으로 바꾼다. 공정 판정은 클라이언트에서 진행하지 않는다.
export function projectConstructionTeam(session, myId, previous) {
  const lab=session?.lab, me=lab?.workers?.find(w=>w.id===myId);
  if(!lab||!me)return null;
  const state={...createLab(),...lab,team:true,workerId:myId,player:{x:me.x,z:me.z},carry:[...me.carry],
    onFoundation:me.foundation,onFacade:me.facade,operating:lab.operator===myId,
    manual:lab.manualBy===myId?lab.manual:null,message:lab.done?'서울아레나 완공! 수고했어요.':me.message,masteryAwarded:previous?.masteryAwarded||false};
  if(lab.roof.started){
    // 드래그 중인 패널은 유지하고 고정 결과만 서버에 따른다.
    const old=previous?.roofAssembly;
    const roof=old?.patternIndex===lab.roof.pattern?old:createRoofAssembly(3,{patternIndex:lab.roof.pattern});
    roof.active=lab.roofBy===myId&&!lab.roof.ready;roof.ready=lab.roof.ready;
    lab.roof.pieces.forEach((p,i)=>{if(p.locked)Object.assign(roof.pieces[i],p,{grade:'GOOD'});});
    if(roof.pieces[roof.selected]?.locked)roof.selected=Math.max(0,roof.pieces.findIndex(p=>!p.locked));
    roof.message=roof.ready?'지붕 조립 완료! 크레인으로 한 번만 올려 주세요.':`${roof.pieces.filter(p=>p.locked).length}/3 고정 · 다음 패널을 맞춰 주세요.`;
    state.roofAssembly=roof;
  }
  return state;
}

export class ConstructionTeamClient {
  constructor({myId,getSession,send,isOnline=()=>true,now=()=>performance.now()}){
    Object.assign(this,{myId,getSession,send,isOnline,now});
    this.seq=0;this.lastSent=-Infinity;this.mask=0;this.state=null;this.session=null;this.disposed=false;
  }
  update(keys,active,dt){
    const session=this.getSession();
    if(session?.lab){
      const me=session.lab.workers.find(w=>w.id===this.myId);this.seq=Math.max(this.seq,me?.seq||0);
      if(session!==this.session){
        const previous=this.state, projected=projectConstructionTeam(session,this.myId,previous);
        this.session=session;this.receivedAt=this.now();
        this.target=projected?.player;
        if(previous&&projected&&!projected.done)projected.player={...previous.player};
        this.state=projected;
      }
    }
    if(!this.state||!session?.lab)return this.state;
    const mask=active&&this.isOnline()&&session.status==='PLAYING'?constructionKeyMask(keys):0;
    if(mask!==this.mask||this.now()-this.lastSent>=100){this.mask=mask;this.publish();}
    if(this.target){const blend=1-Math.exp(-Math.max(0,dt||0)*18);this.state.player.x+=(this.target.x-this.state.player.x)*blend;this.state.player.z+=(this.target.z-this.state.player.z)*blend;}
    if(this.isOnline()&&session.status==='PLAYING')this.state.elapsed=session.lab.elapsed+Math.min(.12,Math.max(0,(this.now()-this.receivedAt)/1000));
    return this.state;
  }
  publish(action,extra={}){
    if(this.disposed||!this.isOnline()||this.session?.status!=='PLAYING')return;
    this.lastSent=this.now();
    this.send({t:'coop.labInput',sessionId:this.session.sessionId,seq:++this.seq,keys:this.mask,task:this.session.lab.task,...(action?{action}:{}),...extra});
  }
  interact(){this.publish('interact');}
  strike(){this.publish('strike',{at:this.state?.elapsed});}
  lockRoof(state,index){const piece=state.roofAssembly?.pieces[index];if(piece)this.publish('roof',{piece:index,x:piece.x,y:piece.y,angle:piece.angle,lock:true});}
  dispose(){if(this.disposed)return;this.mask=0;this.publish();this.disposed=true;}
}
