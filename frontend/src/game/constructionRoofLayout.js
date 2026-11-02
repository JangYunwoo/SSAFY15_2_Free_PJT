import {projectPuzzLayout} from './puzzCustomLayout.js';

// Puzz custom layout schema: each panel owns a path, bbox and a distinct slot.
// Shared zigzag seams partition the round roof without gaps or overlapping panels.
export const ROOF_PATTERNS=[
  {name:'지그재그 맞물림',style:'zigzag',angle:0},
  {name:'계단 맞물림',style:'steps',angle:0},
  {name:'사선 패널',style:'straight',angle:45},
  {name:'가로 맞물림',style:'zigzag',angle:90},
  {name:'대각 계단',style:'steps',angle:-35},
  {name:'가로 띠 패널',style:'straight',angle:90},
];
export const roofPatternIndex=value=>Number.isInteger(value)?((value%ROOF_PATTERNS.length)+ROOF_PATTERNS.length)%ROOF_PATTERNS.length:0;
export function roofCustomLayout(count=3,radius=88,patternIndex=0){
  const pattern=ROOF_PATTERNS[roofPatternIndex(patternIndex)];
  const r=radius,edge=x=>Math.sqrt(r*r-x*x),points=[];
  const seam=(x,e,zigzag)=>pattern.style==='straight'?[[x,-e],[x,e]]:pattern.style==='steps'?
    [[x,-e],[x,-e*.55],[x+18,-e*.55],[x+18,-e*.25],[x,-e*.25],[x,e*.25],[x-16,e*.25],[x-16,e*.55],[x,e*.55],[x,e]]:zigzag;
  const arc=(a,b)=>{
    const steps=Math.ceil((b-a)/4);
    return Array.from({length:steps+1},(_,i)=>{const t=(a+(b-a)*i/steps)*Math.PI/180;return [Math.cos(t)*r,Math.sin(t)*r];});
  };
  if(count===1)points.push(arc(-90,270).slice(0,-1));
  else if(count===2){
    const cut=seam(0,r,[[0,-r],[0,-48],[22,-30],[0,-12],[0,20],[-22,38],[0,56],[0,r]]);
    points.push([...cut,...arc(90,270).slice(1)]);
    points.push([...arc(-90,90),...cut.slice(0,-1).reverse()]);
  }else{
    const ly=edge(-28),ry=edge(30),la=Math.acos(-28/r)*180/Math.PI,ra=Math.acos(30/r)*180/Math.PI;
    const left=seam(-28,ly,[[-28,-ly],[-28,-48],[-8,-34],[-28,-20],[-28,28],[-48,42],[-28,56],[-28,ly]]);
    const right=seam(30,ry,[[30,-ry],[30,-40],[49,-26],[30,-12],[30,20],[10,34],[30,48],[30,ry]]);
    points.push([...left,...arc(la,360-la).slice(1)]);
    points.push([...arc(360-la,360-ra),...right.slice(1),...arc(ra,la).slice(1),...left.slice(0,-1).reverse()]);
    points.push([...arc(360-ra,360+ra),...right.slice(0,-1).reverse()]);
  }
  const a=pattern.angle*Math.PI/180;
  return {type:'custom',total:points.length,puzzleBox:{x:-r,y:-r,w:r*2,h:r*2},pieces:points.map((raw,i)=>{
    const polygon=raw.map(([x,y])=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)]);
    const xs=polygon.map(p=>p[0]),ys=polygon.map(p=>p[1]),x=Math.min(...xs),y=Math.min(...ys);
    return {id:`roof-panel-${i+1}`,polygon,path:`M ${polygon.map(p=>p.map(n=>Number(n.toFixed(5))).join(' ')).join(' L ')} Z`,bbox:{x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y}};
  })};
}
export function roofPanelSlots(count,board,patternIndex=0){
  return projectPuzzLayout(roofCustomLayout(count,board.radius,patternIndex),board.radius*2,{x:board.x-board.radius,y:board.y-board.radius});
}
