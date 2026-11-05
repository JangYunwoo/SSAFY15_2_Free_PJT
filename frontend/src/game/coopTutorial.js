import { i18n } from '../i18n.js';

export const CONSTRUCTION_TUTORIAL_KEY='coop.tutorial.v1';

const t=(key,values)=>i18n.t(key,values);
const lesson=(id,step,name,values={},overrides={})=>({id,step,title:t(`constructionLesson${name}Title`,values),text:t(`constructionLesson${name}Text`,values),hint:t(`constructionLesson${name}Hint`,values),...overrides});

// 서버가 확인한 내 행동을 기준으로 안내한다. 팀이 다음 단계로 넘어가면 현재 작업을 먼저 설명한다.
export function constructionLesson(c){
  if(!c||!c.skillGame)return null;
  if(c.status==='WAITING'||c.status==='READY')return lesson('ready',0,c.shiftMinutes?'ReadyShift':'Ready',{},{hint:t('constructionLessonReadyHint')});
  if(c.status==='FINISHED')return {id:'done',step:4,title:t(c.outcome==='SHIFT_COMPLETE'?'constructionLessonDoneShiftTitle':c.outcome==='SUCCESS'?'constructionLessonDoneTitle':'constructionLessonRetryTitle'),text:t(c.shiftMinutes?'constructionLessonDoneShiftText':'constructionLessonDoneText'),hint:t('constructionLessonDoneHint')};
  if(c.status!=='PLAYING')return null;
  if(c.phase==='CELEBRATE')return lesson('complete',4,'Complete');
  if(c.phase==='ROOF')return lesson('roof',4,'Roof',{},{hint:t(c.boostCharges>0?'constructionLessonRoofBoostHint':'constructionLessonRoofHint')});
  const me=c.me||{};
  if(c.timingSlot)return lesson('timing',3,'Timing');
  if(me.assembled>0)return {id:'repeat',step:3,title:c.buildStage?`${c.buildStage.index+1}/${c.buildStage.count} · ${c.buildStage.name}`:t('constructionLessonRepeatTitle'),text:c.buildStage?t('constructionLessonRepeatStageText',{count:Math.max(0,c.buildStage.total-c.buildStage.completed)}):t('constructionLessonRepeatText',{count:Math.max(0,c.goal-1-c.assembled)}),hint:t('constructionLessonRepeatHint')};
  if(!(me.picked>0||me.carry>0||me.delivered>0||me.assembled>0))return lesson('pick',1,'Pick');
  if(!(me.delivered>0||me.assembled>0))return lesson('deliver',2,'Deliver');
  return lesson('assemble',3,'Assemble');
}

export function constructionAward(c){
  if(!['SUCCESS','SHIFT_COMPLETE'].includes(c?.outcome))return null;
  if(c.outcome==='SHIFT_COMPLETE'&&!(c.players||[]).some(p=>p.completedUnits>0))return null;
  const total=(c.players||[]).reduce((sum,p)=>({perfect:sum.perfect+(p.perfect||0),good:sum.good+(p.good||0),misses:sum.misses+(p.misses||0)}),{perfect:0,good:0,misses:0});
  const attempts=total.perfect+total.good+total.misses;
  const accuracy=attempts?(total.perfect+total.good)/attempts:0;
  const stars=attempts&&total.misses===0&&total.perfect/attempts>=.8?3:accuracy>=.6?2:1;
  return {stars,title:t(stars===3?'constructionAwardGold':stars===2?'constructionAwardSolid':'constructionAwardDone'),...total};
}
