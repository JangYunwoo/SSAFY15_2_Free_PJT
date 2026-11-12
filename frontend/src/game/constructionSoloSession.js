import {labMastery} from './constructionLabMastery.js';

export function constructionSubmission(state){
  const jobs=labMastery(state.masteryClears,state.masteryXP).jobs;
  const {perfect,good,misses}=state;
  if(!state.done||state.practice||state.preview||state.stage!==3||state.built!==1||state.total!==jobs*3+1
    ||![perfect,good,misses].every(Number.isSafeInteger)||perfect<0||perfect>jobs*3+1||good<jobs||misses<0||misses>10000
    ||perfect+good!==jobs*4+1)throw Error('완료한 공사 기록을 확인하지 못했어요.');
  return {score:300+Math.round(150*perfect/(perfect+good+misses)),construction:{perfect,good,misses,jobs}};
}

const profileOf=(progress,coins)=>({...labMastery(progress.plays||0,progress.xp||0),coins});
const soloLegacySession=session=>!!session&&!session.team&&['WAITING','READY','PLAYING','FINISHED'].includes(session.status)
  &&session.players?.filter(p=>p.left==='NONE').length===1;
export function needsLegacyConstructionWorkshop(session){
  return !!session&&!session.labGame&&!soloLegacySession(session);
}
export class ConstructionSoloSession {
  constructor({api,progressApi,save,getLobby,onEnter,onExit,leaveLobby}){
    Object.assign(this,{api,progressApi,save,getLobby,onEnter,onExit,leaveLobby});this.run=null;this.busy=false;
  }
  startFromSite(){return this.start(false,true);}
  async start(replay=false,fromSite=false){
    if(this.busy)return false;
    if(!this.save.member||!this.save.authenticated)throw Error('로그인한 주민만 공사에 참여할 수 있어요.');
    const lobby=this.getLobby();
    if(replay?!this.run?.settled:lobby?!soloLegacySession(lobby)||(!fromSite&&lobby.status!=='WAITING'):!fromSite)
      throw Error('혼자 대기 중일 때 싱글 공사를 시작할 수 있어요.');
    this.busy=true;const owner=this.save.owner,previous=this.run;
    const ensureCurrent=()=>{
      if(owner!==this.save.owner||!this.save.authenticated)throw Error('로그인 상태가 바뀌었어요.');
      if(replay&&this.run!==previous)throw Error('공사장에서 나가 재도전을 취소했어요.');
    };
    try{
      const progress=await this.progressApi.one('construction');
      ensureCurrent();
      const ticket=await this.api.start('construction','KEYBOARD');
      ensureCurrent();
      if(!ticket?.ticketId)throw Error('공사 시작 정보를 받지 못했어요.');
      if(!replay){
        const latest=this.getLobby();
        if(lobby?latest?.sessionId!==lobby.sessionId||latest?.status!==lobby.status||!soloLegacySession(latest):!!latest)
          throw Error('대기실 상태가 바뀌었어요. 다시 확인해 주세요.');
        if(lobby)await this.leaveLobby();
        if(this.getLobby())throw Error('대기실에서 나오지 못했어요. 다시 시도해 주세요.');
      }
      ensureCurrent();
      this.run={ticketId:ticket.ticketId,profile:profileOf(progress,this.save.data.coins),owner,settled:false,pending:null};
      this.onEnter(this.run);return true;
    }finally{this.busy=false;}
  }
  finish(state){
    const run=this.run;
    if(!run||run.owner!==this.save.owner||!this.save.authenticated)return Promise.reject(Error('로그인 상태가 바뀌었어요.'));
    if(run.result)return Promise.resolve(run.result);
    if(run.pending)return run.pending;
    let body;try{body=constructionSubmission(state);}catch(error){return Promise.reject(error);}
    run.pending=(async()=>{
      const result=await this.api.submit('construction',run.ticketId,body.score,body.construction);
      if(run.owner!==this.save.owner||!this.save.authenticated)throw Error('로그인 상태가 바뀌었어요.');
      if(!result?.accepted)throw Error(result?.message||'공사 기록이 인정되지 않아 보상을 받지 못했어요.');
      this.save.setCoins(result.coinBalance);
      const progress=await this.progressApi.one('construction');
      if(run.owner!==this.save.owner||!this.save.authenticated)throw Error('로그인 상태가 바뀌었어요.');
      const profile=profileOf(progress,result.coinBalance),gained=Math.max(0,profile.xp-run.profile.xp);
      run.result={...profile,saved:true,gain:{total:gained},reward:{total:result.coins},message:result.message||null};
      run.settled=true;return run.result;
    })().finally(()=>{run.pending=null;});
    return run.pending;
  }
  close(){this.run=null;this.onExit();}
  invalidate(){this.run=null;}
}
