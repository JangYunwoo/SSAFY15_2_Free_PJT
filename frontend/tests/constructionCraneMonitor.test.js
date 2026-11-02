import test from 'node:test';
import assert from 'node:assert/strict';
import {craneMonitorLayout,drawCraneMonitor} from '../src/game/constructionCraneMonitor.js';

test('정렬 화면은 자재의 실제 수직 투영과 착지면 위 높이를 구분한다',()=>{
  const goal={x:-2.4,z:-2,y:1.45},cargo={x:-1.4,z:-3,height:2.45},p=craneMonitorLayout(cargo,goal);
  assert.ok(p.x>p.cx);assert.ok(p.y<p.cy);assert.ok(Math.abs(p.clearance-1)<1e-9);assert.equal(p.aligned,false);
  const aligned=craneMonitorLayout({x:goal.x,z:goal.z,height:2},goal);assert.equal(aligned.x,aligned.cx);assert.equal(aligned.y,aligned.cy);assert.equal(aligned.aligned,true);
});
test('멀리 있는 자재도 화면 가장자리에서 방향을 안내하고 캔버스를 정상적으로 그린다',()=>{
  const p=craneMonitorLayout({x:30,z:-30,height:6},{x:0,z:0,y:3});assert.equal(p.offscreen,true);assert.ok(p.x<=273&&p.y>=25);
  const calls=[];const ctx=new Proxy({canvas:{width:288,height:180}},{get:(target,key)=>key in target?target[key]:(...args)=>calls.push([key,...args]),set:(t,k,v)=>(t[k]=v,true)});
  drawCraneMonitor(ctx,{x:1,z:2,height:4},{x:0,z:0,y:3});assert.ok(calls.some(c=>c[0]==='strokeRect'));assert.ok(calls.some(c=>c[0]==='fillText'&&c[1].includes('착지면 위 1.0m')));
});
