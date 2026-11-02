import test from 'node:test';
import assert from 'node:assert/strict';
import {roofCustomLayout,roofPanelSlots,ROOF_PATTERNS} from '../src/game/constructionRoofLayout.js';
import {projectPuzzLayout} from '../src/game/puzzCustomLayout.js';
import {createRoofAssembly,moveRoofPiece,rotateRoofPiece,lockRoofPiece,roofPieceFit,roofDifficulty,ROOF_BOARD} from '../src/game/constructionRoofAssembly.js';

const area=poly=>Math.abs(poly.reduce((sum,p,i)=>{const q=poly[(i+1)%poly.length];return sum+p[0]*q[1]-q[0]*p[1];},0))/2;
function inside(poly,x,y){let result=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])result=!result;}return result;}

test('Puzz 슬롯 변환은 각 패널 bbox 중심과 SVG 좌표를 같은 배율로 옮긴다',()=>{
  const layout={puzzleBox:{x:-100,y:-50,w:200,h:100},pieces:[{id:'a',path:'M 0 0 L 10 0 L 10 10 Z',bbox:{x:-80,y:-30,w:40,h:20}}]};
  const [slot]=projectPuzzLayout(layout,400,{x:10,y:20});
  assert.equal(slot.targetX,90);assert.equal(slot.targetY,80);assert.equal(slot.width,80);assert.equal(slot.height,40);
  assert.equal(slot.pathTransform,'scale(2) translate(60 20)');assert.equal(slot.id,'a');
});

test('1·2·3조각 모두 서로 다른 패널로 원형 지붕 전체를 빈틈과 겹침 없이 채운다',()=>{
  for(const count of [1,2,3]){
    const layout=roofCustomLayout(count),slots=roofPanelSlots(count,ROOF_BOARD);
    assert.equal(layout.pieces.length,count);assert.equal(new Set(layout.pieces.map(p=>p.path)).size,count);
    assert.equal(new Set(slots.map(s=>s.targetX)).size,count);
    const totalArea=layout.pieces.reduce((sum,p)=>sum+area(p.polygon),0);
    assert.ok(Math.abs(totalArea-Math.PI*88**2)/(Math.PI*88**2)<.002);
    for(let x=-85.7;x<88;x+=7.3)for(let y=-85.3;y<88;y+=7.1){
      if(Math.abs(Math.hypot(x,y)-88)<.2)continue;
      const hits=layout.pieces.filter(p=>inside(p.polygon,x,y)).length;
      assert.equal(hits,Math.hypot(x,y)<88?1:0,JSON.stringify({count,x,y,hits}));
    }
    for(const p of layout.pieces){assert.ok(p.bbox.w>0&&p.bbox.h>0);assert.ok(!p.path.includes('NaN'));}
  }
});

test('다른 조각 자리와 기존 공통 중심에는 고정되지 않고 자기 자리에 맞춰야 잠긴다',()=>{
  const r=createRoofAssembly(3),p=r.pieces[0],other=r.pieces[2];
  rotateRoofPiece(r,0,-60);moveRoofPiece(r,0,ROOF_BOARD.x,ROOF_BOARD.y);assert.equal(lockRoofPiece(r,0),null);
  moveRoofPiece(r,0,other.targetX,other.targetY);assert.equal(lockRoofPiece(r,0),null);
  moveRoofPiece(r,0,p.targetX,p.targetY);assert.equal(lockRoofPiece(r,0),'PERFECT');
  assert.equal(p.x,p.targetX);assert.equal(p.y,p.targetY);assert.equal(r.ready,false);
});

test('자동 보정은 가까운 자기 자리와 방향만 허용하고 보정 전 오차로 등급을 계산한다',()=>{
  assert.equal(roofPieceFit(null,0),null);
  const r=createRoofAssembly(3),p=r.pieces[0];
  assert.equal(roofPieceFit(r,0).canSnap,false);
  moveRoofPiece(r,0,p.targetX+20,p.targetY);assert.equal(roofPieceFit(r,0).canSnap,false);
  rotateRoofPiece(r,0,-54);assert.equal(roofPieceFit(r,0).canSnap,true);
  assert.equal(lockRoofPiece(r,0),'GOOD');assert.equal(p.x,p.targetX);assert.equal(p.angle,0);
  assert.equal(roofPieceFit(r,0),null);assert.equal(lockRoofPiece(r,0),null);
  const q=r.pieces[1];moveRoofPiece(r,1,q.targetX+5,q.targetY+2);rotateRoofPiece(r,1,-60);
  assert.equal(roofPieceFit(r,1).canSnap,true);assert.equal(lockRoofPiece(r,1),'PERFECT');
  const last=r.pieces[2];moveRoofPiece(r,2,last.targetX+25,last.targetY);rotateRoofPiece(r,2,-60);
  assert.equal(roofPieceFit(r,2).canSnap,false);
});

test('여섯 패턴의 모든 조각 수는 원형 영역을 정확하게 나누고 각자 조립할 수 있다',()=>{
  const signatures=new Set();
  for(let patternIndex=0;patternIndex<ROOF_PATTERNS.length;patternIndex++)for(const count of [1,2,3]){
    const layout=roofCustomLayout(count,88,patternIndex);
    if(count===3)signatures.add(layout.pieces.map(p=>p.path).join('|'));
    const total=layout.pieces.reduce((n,p)=>n+area(p.polygon),0);assert.ok(Math.abs(total-Math.PI*88**2)/(Math.PI*88**2)<.002);
    for(let x=-84.7;x<88;x+=6.7)for(let y=-83.9;y<88;y+=6.3){
      if(Math.abs(Math.hypot(x,y)-88)<.2)continue;
      assert.equal(layout.pieces.filter(p=>inside(p.polygon,x,y)).length,Math.hypot(x,y)<88?1:0,JSON.stringify({patternIndex,count,x,y}));
    }
    const r=createRoofAssembly(count,{patternIndex});
    for(const [i,p]of r.pieces.entries()){moveRoofPiece(r,i,p.targetX,p.targetY);rotateRoofPiece(r,i,-p.angle);assert.equal(lockRoofPiece(r,i),'PERFECT');}
    assert.equal(r.ready,true);
  }
  assert.equal(signatures.size,6);
});

test('무작위 선택은 같은 패턴을 연속으로 고르지 않고 지정된 패턴은 재현 가능하다',()=>{
  const a=createRoofAssembly(3,{random:()=>0}),b=createRoofAssembly(3,{random:()=>0});assert.notEqual(a.patternIndex,b.patternIndex);
  const c=createRoofAssembly(3,{patternIndex:2}),d=createRoofAssembly(3,{patternIndex:2});assert.deepEqual(c.pieces,d.pieces);
  assert.equal(createRoofAssembly(3,{random:()=>NaN}).pieces.length,3);
  assert.equal(createRoofAssembly(3,{patternIndex:-1}).patternIndex,5);
});

test('숙련도가 높아질수록 시작 방향·자동 보정·PERFECT 판정이 쉬워진다',()=>{
  let before=roofDifficulty();
  for(let level=1;level<=5;level++){
    const d=roofDifficulty(level);assert.ok(d.snapDistance>before.snapDistance);assert.ok(d.snapAngle>before.snapAngle);
    assert.ok(d.initialAngle<=before.initialAngle);assert.ok(d.perfectDistance>before.perfectDistance);before=d;
  }
  assert.equal(roofDifficulty(NaN).level,0);assert.equal(roofDifficulty(999).level,5);
  const novice=createRoofAssembly(3,{masteryLevel:0,patternIndex:0}),skilled=createRoofAssembly(3,{masteryLevel:3,patternIndex:0});
  for(const r of [novice,skilled]){const p=r.pieces[0];moveRoofPiece(r,0,p.targetX+34,p.targetY);rotateRoofPiece(r,0,12-p.angle);}
  assert.equal(roofPieceFit(novice,0).canSnap,false);assert.equal(lockRoofPiece(novice,0),null);
  assert.equal(roofPieceFit(skilled,0).canSnap,true);assert.equal(lockRoofPiece(skilled,0),'GOOD');
  for(const r of [novice,skilled]){const p=r.pieces[1];moveRoofPiece(r,1,p.targetX+12,p.targetY);rotateRoofPiece(r,1,6-p.angle);}
  assert.equal(lockRoofPiece(novice,1),'GOOD');assert.equal(lockRoofPiece(skilled,1),'PERFECT');
});
