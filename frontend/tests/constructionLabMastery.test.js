import {finishRoofAssembly} from './helpers/constructionRoof.js';
import {constructionSubmission} from '../src/game/constructionSoloSession.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {labMastery,loadLabMastery,recordLabClear,LAB_MASTERY_KEY} from '../src/game/constructionLabMastery.js';
import {createLab,labStage,labPad,labTarget,labCapacity,labInteract,labDrop,labStep,labWorkProgress,labTotalJobs,LAB_SUPPLIES} from '../src/game/constructionLabRules.js';
import {createCrane,CRANE_PIVOT,stepCrane,cranePose} from '../src/game/constructionCrane.js';

function memory(){const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};}
function completeRun(clears=0,xp=clears*100){
  const s=createLab(false,clears,xp);
  for(let job=0;job<labTotalJobs(s);job++){
    while(s.stock<labStage(s).cost){
      Object.assign(s.player,LAB_SUPPLIES.find(p=>p.kind===labStage(s).material));
      while(s.carry.length<labCapacity(s))labInteract(s);
      Object.assign(s.player,labPad(s));labInteract(s);
    }
    Object.assign(s.player,labPad(s));labInteract(s);
    finishRoofAssembly(s);
    if(labStage(s).method==='tamp')for(let i=0;i<30;i++)labStep(s,.05,{work:true});
    else if(labStage(s).method==='bolt'){
      let ticks=0;while(s.manual&&ticks++<1000){labStep(s,.05);const m=s.manual;if(m&&labWorkProgress(s)>m.zone.start+.005&&labWorkProgress(s)<m.zone.end-.005)labDrop(s);}
      assert.ok(ticks<1000);
    }else{
      const goal=labTarget(s),x=goal.x-CRANE_PIVOT.x,z=goal.z-CRANE_PIVOT.z;
      Object.assign(s.crane,{angle:Math.atan2(z,x),radius:Math.hypot(x,z),height:goal.y+.5,turn:0,travel:0,hoist:0,swayX:0,swayZ:0,swayVX:0,swayVZ:0});
      labDrop(s);for(let i=0;i<16;i++)labStep(s,.05);
    }
  }
  assert.equal(s.done,true);assert.equal(s.total,labTotalJobs(s));return s;
}

test('실제 네 공정 완공 기록은 모든 숙련 단계에서 실전 서버 제출 조건을 만족한다',()=>{
  for(const xp of [0,100,600,1500]){
    const state=completeRun(0,xp),result=constructionSubmission(state);
    assert.equal(result.construction.jobs,labMastery(0,xp).jobs);
    assert.ok(result.score>=300&&result.score<=450);
  }
});

test('실제 완공마다 한 번만 누적되고 새 판·재접속에서 누적 숙련도를 복원한다',()=>{
  const storage=memory();assert.equal(loadLabMastery(storage).clears,0);
  for(let n=1;n<=3;n++){
    const s=completeRun(loadLabMastery(storage).clears),before=s.masteryClears;
    const result=recordLabClear(s,storage);assert.equal(result.clears,n);assert.equal(result.saved,true);
    assert.equal(recordLabClear(s,storage),null);assert.equal(loadLabMastery(storage).clears,n);
    assert.equal(s.masteryClears,before); // 능력은 진행 도중이 아니라 다음 판에 적용한다.
  }
  const next=createLab(false,loadLabMastery(storage).clears);assert.equal(labCapacity(next),2);
});

test('중도 종료·연습·완공 미리보기에서는 누적하지 않으며 저장 실패도 플레이를 막지 않는다',()=>{
  const storage=memory(),s=createLab();assert.equal(recordLabClear(s,storage),null);
  s.done=true;s.practice=true;assert.equal(recordLabClear(s,storage),null);
  s.practice=false;s.preview=true;assert.equal(recordLabClear(s,storage),null);assert.equal(loadLabMastery(storage).clears,0);
  s.preview=false;const blocked={getItem(){throw Error('blocked');},setItem(){throw Error('quota');}};
  assert.equal(loadLabMastery(blocked).clears,0);const result=recordLabClear(s,blocked);assert.equal(result.saved,false);assert.equal(result.clears,1);assert.equal(recordLabClear(s,blocked),null);
});

test('깨진 저장 데이터는 초기값으로 복구하고 숙련도 효과에는 상한이 있다',()=>{
  const storage=memory();for(const value of ['bad','null','{"version":2,"clears":99}','{"version":1,"clears":-1}','{"version":1,"clears":1.5}']){storage.setItem(LAB_MASTERY_KEY,value);assert.equal(loadLabMastery(storage).clears,0);}
  const base=labMastery(),max=labMastery(9999);assert.equal(max.level,5);assert.equal(max.next,null);assert.equal(max.capacity,2);assert.equal(max.pickup,2);
  assert.ok(max.workSeconds>=base.workSeconds*.59);assert.ok(max.walkSpeed<=4.8);assert.ok(max.glassWidth<=.22);
  for(let i=1;i<=7;i++){assert.ok(labMastery(i).workSeconds<labMastery(i-1).workSeconds);assert.ok(labMastery(i).walkSpeed>labMastery(i-1).walkSpeed);}
});

test('숙련자의 실제 이동·기초 작업·채집·유리 허용 구간이 초보보다 빨라지거나 쉬워진다',()=>{
  const a=createLab(),b=createLab(false,15);
  labStep(a,.05,{walkX:1});labStep(b,.05,{walkX:1});assert.ok(b.player.x>a.player.x);
  for(const s of [a,b]){s.player={...labPad(s)};s.stock=2;labInteract(s);for(let i=0;i<18;i++)labStep(s,.05,{work:true});}
  assert.equal(a.total,0);assert.equal(b.total,1);
  b.player={...LAB_SUPPLIES[0]};labInteract(b);assert.equal(b.carry.length,2);
  a.stage=b.stage=2;for(const s of [a,b]){s.manual=null;s.player={...labPad(s)};s.stock=2;labInteract(s,()=>.5);}
  assert.ok(b.manual.zone.end-b.manual.zone.start>a.manual.zone.end-a.manual.zone.start);
  assert.equal(completeRun(15).done,true);
});

test('숙련 크레인은 더 빠르게 승강하고 속도 보정의 잘못된 값은 기본으로 처리한다',()=>{
  const goal={x:-5.7,z:1.8},a=createCrane(goal),b=createCrane(goal),c=createCrane(goal);
  for(let i=0;i<20;i++){stepCrane(a,.05,{hoist:1});stepCrane(b,.05,{hoist:1},true,labMastery(15).craneSpeed);stepCrane(c,.05,{hoist:1},false,NaN);}
  assert.ok(cranePose(b).height>cranePose(a).height);assert.deepEqual(a,c);
});
