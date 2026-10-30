import {roofPanelSlots,ROOF_PATTERNS,roofPatternIndex} from './constructionRoofLayout.js';
export const ROOF_BOARD={width:500,height:420,x:250,y:145,radius:88};
const angleDistance=(a,b)=>Math.abs(((a-b+540)%360+360)%360-180);
let previousPattern=-1;
export function roofDifficulty(level=0){
  level=Number.isFinite(level)?Math.max(0,Math.min(5,Math.floor(level))):0;
  return {level,snapDistance:[24,28,32,38,44,50][level],snapAngle:[8,10,12,16,20,24][level],
    lockAngle:16+level*3,perfectDistance:9+level*2,perfectAngle:5+level,
    initialAngle:[60,45,30,15,0,0][level],label:level>=4?'아주 넉넉한 보정':level>=2?'넉넉한 보정':level===1?'보정 강화':'기본 보정'};
}
export function createRoofAssembly(count=3,{masteryLevel=0,patternIndex,random=Math.random}={}){
  count=[1,2,3].includes(count)?count:3;
  const difficulty=roofDifficulty(masteryLevel);
  if(patternIndex===undefined){
    const value=random();patternIndex=roofPatternIndex(Math.floor((Number.isFinite(value)?Math.max(0,Math.min(.999999,value)):0)*ROOF_PATTERNS.length));
    if(patternIndex===previousPattern)patternIndex=(patternIndex+1)%ROOF_PATTERNS.length;
    previousPattern=patternIndex;
  }else patternIndex=roofPatternIndex(patternIndex);
  return {active:true,ready:false,selected:0,patternIndex,patternName:count===1?'일체형 지붕':ROOF_PATTERNS[patternIndex].name,difficulty,pieces:roofPanelSlots(count,ROOF_BOARD,patternIndex).map((slot,i)=>({
    ...slot,
    x:count===1?250:90+i*320/(count-1),y:320,angle:difficulty.initialAngle,targetAngle:0,locked:false,grade:null
  })),message:'패널을 골라 같은 모양의 빈자리에 옮기고 방향을 맞춘 뒤 잠금 고정하세요.'};
}
export function moveRoofPiece(roof,index,x,y){
  const p=roof?.pieces[index];if(!roof?.active||!p||p.locked||!Number.isFinite(x)||!Number.isFinite(y))return false;
  p.x=Math.max(40,Math.min(460,x));p.y=Math.max(40,Math.min(380,y));roof.selected=index;return true;
}
export function rotateRoofPiece(roof,index,degrees){
  const p=roof?.pieces[index];if(!roof?.active||!p||p.locked||!Number.isFinite(degrees))return false;
  p.angle=((p.angle+degrees)%360+360)%360;roof.selected=index;return true;
}
export function roofPieceFit(roof,index){
  const p=roof?.pieces[index];if(!roof?.active||!p||p.locked)return null;
  const distance=Math.hypot(p.x-p.targetX,p.y-p.targetY),angle=angleDistance(p.angle,p.targetAngle);
  const d=roof.difficulty??roofDifficulty();
  return {distance,angle,canSnap:distance<=d.snapDistance&&angle<=d.snapAngle};
}
export function lockRoofPiece(roof,index){
  const p=roof?.pieces[index];if(!roof?.active||!p||p.locked)return null;
  const {distance,angle}=roofPieceFit(roof,index);
  const d=roof.difficulty??roofDifficulty();
  if(distance>d.snapDistance||angle>d.lockAngle){roof.message=distance>d.snapDistance?'같은 모양의 점선 자리 중심에 패널을 맞춰 주세요.':'패널의 화살표 방향을 같은 번호의 점선과 맞춰 주세요.';return null;}
  p.grade=distance<=d.perfectDistance&&angle<=d.perfectAngle?'PERFECT':'GOOD';p.locked=true;p.x=p.targetX;p.y=p.targetY;p.angle=p.targetAngle;
  roof.ready=roof.pieces.every(piece=>piece.locked);roof.active=!roof.ready;
  roof.selected=Math.max(0,roof.pieces.findIndex(piece=>!piece.locked));
  roof.message=roof.ready?'지붕 조립 완료! 완성된 지붕을 크레인으로 한 번만 올리세요.':`${p.grade}! 다음 패널을 조립하세요.`;
  return p.grade;
}
// 각 패널은 서로 다른 SVG 경로와 회전 중심을 사용한다.
export function roofPanelPath(count,index=0){return roofPanelSlots(count,ROOF_BOARD)[index]?.path??'';}
