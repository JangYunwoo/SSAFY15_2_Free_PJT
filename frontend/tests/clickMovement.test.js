// @covers frontend/src/game/engine.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {clickMovementGoal,clickMovementStep,createClickMovementMarker,placeClickMovementMarker} from '../src/game/clickMovement.js';
import {clearSegment} from '../src/game/navigation.js';
import {U} from '../src/game/toon.js';

const bounds=(x,z)=>Math.abs(x)<7&&Math.abs(z)<5;
const options={width:14,height:10};

test('클릭 이동은 벽 앞에서 밀지 않고 열린 통로를 돌아 목적지에서 멈춘다',()=>{
  const canWalk=(x,z)=>bounds(x,z)&&!(Math.abs(x)<.5&&z<2);
  const from={x:-4,z:0},goal=clickMovementGoal(canWalk,from,{x:4,z:0},options);
  assert.ok(goal);assert.ok(goal.path.some(p=>p.z>=2));
  const position={...from};let done=false;
  for(let i=0;i<500&&!done;i++){
    const step=clickMovementStep(goal,position,i%7===0?1.5:.1);
    const next={x:position.x+step.x,z:position.z+step.z};
    assert.ok(clearSegment(canWalk,position,next),'느린 프레임에도 모서리를 넘어 벽을 가로지르면 안 된다');
    Object.assign(position,next);done=step.done;
  }
  assert.ok(done);assert.ok(Math.hypot(position.x-4,position.z)<.01);
  assert.deepEqual(clickMovementStep(goal,position,10),{x:0,z:0,index:goal.path.length,done:true});
});

test('갈 수 없는 곳과 잘못된 좌표는 이동을 시작하지 않고 막힌 클릭은 가까운 보행 위치로 보정한다',()=>{
  assert.equal(clickMovementGoal((x,z)=>bounds(x,z)&&Math.abs(x)>.5,{x:-4,z:0},{x:4,z:0},options),null);
  assert.equal(clickMovementGoal(()=>false,{x:0,z:0},{x:1,z:0},options),null);
  assert.equal(clickMovementGoal(bounds,{x:0,z:0},{x:NaN,z:0},options),null);
  const canWalk=(x,z)=>bounds(x,z)&&!(Math.abs(x)<.5&&Math.abs(z)<.5);
  const goal=clickMovementGoal(canWalk,{x:-4,z:0},{x:0,z:0},options);
  assert.ok(goal);assert.ok(canWalk(goal.x,goal.z));
  assert.ok(Math.hypot(goal.x,goal.z)<=1.5);
  assert.ok(Math.hypot(goal.path.at(-1).x-goal.x,goal.path.at(-1).z-goal.z)<.01);
});

test('가까운 길이 있으면 풀밭을 직선으로 가로지르기보다 길을 우선한다',()=>{
  const isPath=(x,z)=>Math.abs(z-1)<.5||Math.abs(x+4)<.5||Math.abs(x-4)<.5;
  const goal=clickMovementGoal(bounds,{x:-4,z:0},{x:4,z:0},{...options,isPath});
  assert.ok(goal);assert.ok(goal.path.some(p=>p.z>.5));
  for(let i=1;i<goal.path.length;i++)assert.ok(clearSegment(bounds,goal.path[i-1],goal.path[i]));
});

test('이동 원은 언덕 높이와 휘어진 지면 셰이더를 따르고 배 위에서는 수면에 붙는다',()=>{
  const marker=createClickMovementMarker(),height=(x,z)=>2+x*.2+z*.1;
  try{
    assert.equal(marker.visible,false);
    placeClickMovementMarker(marker,4,8,height);
    const points=marker.geometry.attributes.position;
    for(let i=0;i<points.count;i++)assert.ok(Math.abs(marker.position.y+points.getY(i)-height(4+points.getX(i),8+points.getZ(i))-.025)<1e-6);
    const shader={uniforms:{},vertexShader:'#include <common>\n#include <project_vertex>',fragmentShader:'#include <common>\n#include <fog_fragment>\n#include <clipping_planes_fragment>'};
    marker.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uCurve,U.uCurve);
    assert.match(shader.vertexShader,/mvPosition\.y -= mvPosition\.z \* mvPosition\.z \* uCurve/);
    assert.equal(marker.material.depthTest,true);assert.equal(marker.material.depthWrite,false);
    placeClickMovementMarker(marker,-2,3,()=>-.4);
    assert.ok(Math.abs(marker.position.y+.375)<1e-8);
    for(let i=0;i<points.count;i++)assert.ok(Math.abs(points.getY(i))<1e-8);
  }finally{marker.geometry.dispose();marker.material.dispose();}
});

test('월드 클릭은 지형 높이로 교차점을 찾고 직선 대신 경로의 다음 지점으로 이동한다',()=>{
  const source=readFileSync(new URL('../src/game/engine.js',import.meta.url),'utf8');
  assert.match(source,/return q\.y - surfaceY\(q\.x, q\.z\)/);
  assert.match(source,/goal = planClickMovement\(player\.position, q\)/);
  assert.match(source,/clickMovementStep\(goal, player\.position,/);
  assert.match(source,/mv\.clampLength\(0, Math\.hypot\(next\.x - p\.x, next\.z - p\.z\)\)/);
  assert.match(source,/retries < 1 \? planClickMovement\(p, goal\) : null/);
});
