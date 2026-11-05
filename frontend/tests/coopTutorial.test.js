import test from 'node:test';
import assert from 'node:assert/strict';
import { constructionLesson,constructionAward } from '../src/game/coopTutorial.js';
import { i18n } from '../src/i18n.js';
i18n.set('ko');
import { constructionView,panelView } from '../src/game/coopRules.js';
import { buildCoopDome } from '../src/game/coopDome.js';
import { CoopSites } from '../src/game/coop.js';

const base=()=>({skillGame:true,status:'PLAYING',phase:'BUILD',goal:3,assembled:0,me:{picked:0,delivered:0,assembled:0}});
test('튜토리얼은 실제 줍기·납품·조립 행동을 따라가고 타이밍 입력을 우선 안내한다',()=>{
  const c=base();assert.equal(constructionLesson(c).id,'pick');
  c.me.picked=1;assert.equal(constructionLesson(c).id,'deliver');
  c.me.delivered=1;assert.equal(constructionLesson(c).id,'assemble');
  c.timingSlot={by:'a'};assert.equal(constructionLesson(c).id,'timing');
  c.timingSlot=null;c.me.assembled=1;c.assembled=1;assert.equal(constructionLesson(c).id,'repeat');
  c.phase='ROOF';c.boostCharges=1;assert.equal(constructionLesson(c).id,'roof');
});
test('팀이 먼저 지붕 단계로 가도 이전 행동을 강요하지 않고 종료·구버전 상태도 처리한다',()=>{
  const c=base();c.phase='ROOF';assert.equal(constructionLesson(c).step,4);
  c.status='FINISHED';c.outcome='SUCCESS';assert.equal(constructionLesson(c).id,'done');
  c.status='WAITING';assert.equal(constructionLesson(c).id,'ready');
  c.skillGame=false;assert.equal(constructionLesson(c),null);assert.equal(constructionLesson(null),null);
});
test('별 등급은 성공한 팀의 실제 판정으로 계산하고 실패는 성공 등급을 표시하지 않는다',()=>{
  const c={outcome:'SUCCESS',players:[{perfect:2,good:0,misses:0}]};assert.equal(constructionAward(c).stars,3);
  c.players=[{perfect:1,good:1,misses:1}];assert.equal(constructionAward(c).stars,2);
  c.players=[{perfect:0,good:1,misses:3}];assert.equal(constructionAward(c).stars,1);
  c.outcome='TIMEOUT';assert.equal(constructionAward(c),null);
});
test('크레인 지원의 남은 시간은 서버 시각으로 표시하며 완공 뒤 이펙트를 끈다',()=>{
  const s={skillGame:true,status:'PLAYING',phase:'ROOF',assembled:2,goal:3,roofProgress:.5,boostCharges:1,boostUntil:5000};
  assert.equal(constructionView(s,4500).boosted,true);assert.equal(constructionView(s,5000).boosted,false);
  assert.equal(panelView(s,'a',500,4000).boostLeft,1);
  assert.equal(constructionView({...s,status:'FINISHED',assembled:3,resetAt:9000},4500).boosted,false);
});
test('지원 이펙트는 고정 메시만 사용하고 지원 종료·완공 시 사라진다',()=>{
  const dome=buildCoopDome(),effect=dome.root.getObjectByName('crane-support-effect'),count=effect.children.length;
  dome.update(.9,[true],1,false,[],.4,true);assert.equal(effect.visible,true);
  for(let i=0;i<50;i++)dome.update(.9,[true],i,false,[],.4,true);
  assert.equal(effect.children.length,count);dome.update(1,[],51,true,[],undefined,true);assert.equal(effect.visible,false);
  dome.dispose();
});

test('지원 입력은 지붕 작업 중 충전이 있을 때만 보내고 일반 시공은 타이밍 입력으로 보낸다',()=>{
  const coop=Object.create(CoopSites.prototype),sent=[];coop.save={playerId:'a'};coop.net={send:m=>sent.push(m)};
  coop.session={sessionId:'s',skillGame:true,phase:'ROOF',boostCharges:1,slots:[{slot:0,by:'a'}]};
  coop.strike();assert.equal(sent[0].t,'coop.boost');
  coop.session.boostCharges=0;coop.strike();assert.equal(sent.length,1);
  coop.session.boostCharges=1;coop.session.slots[0].by='b';coop.strike();assert.equal(sent.length,1);
  coop.session.phase='BUILD';coop.session.slots[0]={slot:1,by:'a',task:2,hit:false};coop.strike();assert.equal(sent[1].t,'coop.hit');
});
