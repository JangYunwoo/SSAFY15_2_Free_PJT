import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import postcss from 'postcss';
import {createLab,labPad,LAB_SUPPLIES} from '../src/game/constructionLabRules.js';
import {labTaskView,labReport,labTourPose,LAB_TOTAL_JOBS} from '../src/game/constructionLabPresentation.js';
import {buildLabInstalled} from '../src/game/constructionLabVisuals.js';

test('자재와 재고에 맞춰 적치장 → 납품 구역 → 설치 순서로 안내한다',()=>{
  const s=createLab();let view=labTaskView(s);
  assert.equal(view.step,'collect');assert.equal(view.target,LAB_SUPPLIES[0]);assert.equal(view.enabled,false);
  s.player={x:-7,z:4};assert.equal(labTaskView(s).enabled,true);
  s.carry=['concrete'];view=labTaskView(s);assert.equal(view.step,'deliver');assert.deepEqual(view.target,labPad(s));assert.equal(view.enabled,false);
  s.player={...labPad(s)};assert.equal(labTaskView(s).enabled,true);
  s.carry=[];s.stock=1;assert.equal(labTaskView(s).step,'collect');
  s.stock=2;view=labTaskView(s);assert.equal(view.step,'install');assert.match(view.action,/E를 유지해 작업 진행/);
  s.manual={kind:'tamp'};s.stock=0;assert.match(labTaskView(s).action,/길게/);
  s.done=true;s.total=LAB_TOTAL_JOBS;view=labTaskView(s);
  assert.equal(view.target,null);assert.equal(view.enabled,false);assert.equal(view.progress,1);
});

test('공정마다 다른 조작을 안내하고 크레인은 납품 장소에서 멀어져도 하차할 수 있다',()=>{
  const s=createLab();s.stage=1;s.operating=true;
  let view=labTaskView(s);assert.equal(view.enabled,true);assert.match(view.detail,/방향키/);assert.match(view.action,/내리기/);
  s.duo=true;assert.equal(labTaskView(s).enabled,false);
  s.stage=2;s.operating=false;s.manual={kind:'bolt'};view=labTaskView(s);assert.match(view.detail,/2번 실패/);assert.match(view.action,/Space/);
});

test('완공 평가는 실제 성공·실패를 포함하고 공사 중에는 완공 별을 주지 않는다',()=>{
  const s=createLab();assert.deepEqual(labReport(s),{accuracy:0,stars:0,title:'시공 중',time:'0분 0초'});
  Object.assign(s,{done:true,perfect:7,good:2,elapsed:185.7});assert.equal(labReport(s).stars,3);assert.equal(labReport(s).time,'3분 5초');
  s.misses=3;assert.equal(labReport(s).stars,2);s.misses=20;assert.equal(labReport(s).stars,1);
});

test('완공 감상은 6초에 한 바퀴를 마치고 멈추며 좁은 화면에서 거리를 확보한다',()=>{
  const start=labTourPose(0),end=labTourPose(6),later=labTourPose(20);
  assert.ok(Math.abs(start.x-end.x)<1e-8);assert.ok(Math.abs(start.z-end.z)<1e-8);assert.deepEqual(end,later);
  assert.ok(labTourPose(0,.45).y>start.y);assert.deepEqual(labTourPose(0,NaN),start);
  assert.ok(Math.abs(labTourPose(6,1,Math.PI/2).x)>17);
});

test('스타일은 전용 루트 안으로 한정되어 프로젝트 화면에 새어 나오지 않는다',()=>{
  const css=readFileSync(new URL('../src/constructionLab.css',import.meta.url),'utf8');
  postcss.parse(css).walkRules(rule=>{for(const selector of rule.selectors)assert.ok(selector.startsWith('.construction-game'),selector);});
});

test('설치된 기초·철골·유리·지붕은 각각 유효한 입체 부재를 사용한다',()=>{
  const counts=[];
  for(let stage=0;stage<4;stage++){
    const model=buildLabInstalled(stage);let count=0;
    model.traverse(o=>{if(!o.isMesh)return;count++;assert.ok([...o.geometry.attributes.position.array].every(Number.isFinite));o.geometry.dispose();o.material.dispose();});
    assert.ok(count>0&&count<8);counts.push(count);
  }
  assert.ok(new Set(counts).size>1);
});
