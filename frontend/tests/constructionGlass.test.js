import test from 'node:test';
import assert from 'node:assert/strict';
import {createLab,labInteract,labDrop,labStep,labPad,nextGlassZone} from '../src/game/constructionLabRules.js';

function start(){const s=createLab();s.stage=2;s.total=5;s.stock=2;s.player={...labPad(s)};labInteract(s,()=>.5);return s;}
function hit(s){const center=(s.manual.zone.start+s.manual.zone.end)/2;s.elapsed+=.25;s.manual.since=s.elapsed-Math.asin(center*2-1)/3;return labDrop(s,()=>.5);}
function miss(s){s.elapsed+=.25;s.manual.since=s.elapsed+Math.PI/6;return labDrop(s,()=>.5);}

test('유리 퍼펙트 폭은 16%이고 매 볼트 구간은 이전 위치와 충분히 떨어진다',()=>{
  let previous=null;
  for(const value of [0,.5,1,NaN,.5,.5,0]){
    const zone=nextGlassZone(previous,value);assert.ok(zone.start>=0&&zone.end<=1);assert.ok(Math.abs(zone.end-zone.start-.16)<1e-9);
    if(previous)assert.ok(Math.abs((zone.start+zone.end-previous.start-previous.end)/2)>=.219999);
    previous=zone;
  }
  const s=start(),zone={...s.manual.zone};assert.equal(hit(s),true);assert.notDeepEqual(s.manual.zone,zone);
});
test('총 네 번 판정 전에는 보상이 없고 네 번 모두 성공하면 PERFECT로 완성된다',()=>{
  const s=start();for(let i=0;i<3;i++){assert.equal(hit(s),true);assert.equal(s.total,5);assert.equal(s.score,0);}
  assert.equal(hit(s),true);assert.equal(s.total,6);assert.equal(s.built,1);assert.equal(s.perfect,1);assert.equal(s.manual,null);assert.equal(s.stock,0);
});
test('두 번째 실패에 현재 유리만 깨지고 이미 설치한 패널은 유지되며 재료가 자동 환불되지 않는다',()=>{
  const s=start();s.total=6;s.built=1;s.player={...labPad(s)};assert.equal(hit(s),true);
  assert.equal(miss(s),false);assert.equal(s.manual.failures,1);assert.equal(s.brokenGlass,0);assert.equal(s.manual.attempts,2);
  assert.equal(miss(s),false);
  assert.equal(s.manual,null);assert.equal(s.brokenGlass,1);assert.equal(s.stock,0);assert.equal(s.total,6);assert.equal(s.built,1);assert.equal(s.score,0);
  assert.equal(s.glassBreak.x,s.player.x);assert.equal(labDrop(s),false);assert.equal(s.brokenGlass,1);
  assert.equal(labInteract(s),false);s.stock=2;assert.equal(labInteract(s),false);assert.equal(s.stock,2);
  for(let i=0;i<18;i++)labStep(s,.05);assert.equal(labInteract(s,()=>.5),true);assert.equal(s.manual.bolts,0);assert.equal(s.stock,0);
  for(let i=0;i<4;i++)assert.equal(hit(s),true);assert.equal(s.total,7);assert.equal(s.brokenGlass,1);
});
test('총 네 번 중 한 번만 실패하면 GOOD으로 설치되고 추가 시도는 반영하지 않는다',()=>{
  const s=start();assert.equal(miss(s),false);const zone={...s.manual.zone};
  assert.equal(labDrop(s),false);assert.equal(s.manual.failures,1);assert.deepEqual(s.manual.zone,zone);
  for(let i=0;i<3;i++)assert.equal(hit(s),true);
  assert.equal(s.manual,null);assert.equal(s.total,6);assert.equal(s.good,1);assert.equal(s.perfect,0);assert.equal(s.brokenGlass,0);assert.equal(s.misses,1);
  const score=s.score;assert.equal(labDrop(s),false);assert.equal(s.score,score);
});
test('마지막 네 번째 판정이 두 번째 실패이면 설치 보상 없이 깨진다',()=>{
  const s=start();hit(s);miss(s);hit(s);assert.equal(miss(s),false);
  assert.equal(s.manual,null);assert.equal(s.total,5);assert.equal(s.score,0);assert.equal(s.brokenGlass,1);assert.equal(s.good,0);assert.equal(s.perfect,0);
});
test('구역 이탈에 의한 취소는 파손과 구분하고 예약 자재를 한 번만 돌려준다',()=>{
  const s=start();s.player={x:0,z:8};assert.equal(labDrop(s),false);labStep(s,.05);
  assert.equal(s.manual,null);assert.equal(s.brokenGlass,0);assert.equal(s.stock,2);labStep(s,.05);assert.equal(s.stock,2);
});
