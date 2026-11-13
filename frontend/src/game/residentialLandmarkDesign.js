// 63빌딩과 목동 아파트의 정적 외관. 렌더 루프나 서버 요청을 추가하지 않는다.
import * as THREE from 'three';
import { Merger } from './city.js';
import { toonMat, rbox } from './toon.js';
import { signTexture } from './textures.js';

function pane(M,w,h,d,color,x,y,z,ry=0){
  const rounded=M.round;M.round=false;
  M.box(w,h,d,color,x,y,z,ry,0,0,true);M.round=rounded;
}
const windowFace=new THREE.PlaneGeometry(1,1);
function glass(M,w,h,color,x,y,z,ry=0){
  // 외벽에 붙는 유리는 보이는 한 면만 만든다. 밤 창문 속성은 유지한다.
  const seed=Math.sin(x*12.9898+y*78.233+z*37.719)*43758.5453;
  M.litNow=1+(seed-Math.floor(seed));
  M.geom(windowFace,color,x,y,z,ry,w,h,1);
  M.litNow=0;
}
function numberPlate(add,text,x,y,z){
  const mesh=new THREE.Mesh(rbox(.45,.28,.018),toonMat({map:signTexture(text,{w:128,h:72,size:47,bg:'#f4f1e8',fg:'#41668b'})}));
  mesh.position.set(x,y,z);add(mesh);
}
function plant(M,x,z,size=.25){
  M.cyl(.045,.06,.6,'#8c694c',x,.3,z,7);
  M.sphere(size,'#80a843',x,.7,z,1.05,1.1,1);
  M.sphere(size*.76,'#99b956',x+size*.5,.76,z-.07);
}
function shaft(w,d,h){
  const s=new THREE.Shape(),r=.1;
  s.moveTo(-w/2+r,-d/2);s.lineTo(w/2-r,-d/2);s.quadraticCurveTo(w/2,-d/2,w/2,-d/2+r);
  s.lineTo(w/2,d/2-r);s.quadraticCurveTo(w/2,d/2,w/2-r,d/2);s.lineTo(-w/2+r,d/2);
  s.quadraticCurveTo(-w/2,d/2,-w/2,d/2-r);s.lineTo(-w/2,-d/2+r);s.quadraticCurveTo(-w/2,-d/2,-w/2+r,-d/2);
  // 약 두 층 간격으로 분할해 지평선 곡률을 적용해도 외벽이 창을 덮지 않게 한다.
  return new THREE.ExtrudeGeometry(s,{depth:h,steps:Math.max(1,Math.ceil(h/.8)),bevelEnabled:false,curveSegments:3});
}

export function buildGoldTower({M}){
  const base=.7,roof=15.4,w=2.5,d=1.55;
  // 모서리 곡면은 shaft가 만들고, 얇은 금속 띠·옥상 설비는 단순 상자로 합쳐 분할 비용을 상쇄한다.
  const T=new Merger({indexed:M.indexed,round:false});
  M.box(2.95,.22,2.25,'#d4cabc',0,.11,0);
  M.box(2.85,.48,2.0,'#eee6d7',0,.45,0);
  T.geom(shaft(w,d,roof-base),'#dfb34f',0,base,0,0,1,1,1,-Math.PI/2);
  // 넓은 유리면의 색 차이를 합친 정점색으로 표현한다. 실시간 반사 없이 같은 프로젝트 재질을 쓴다.
  for(let row=0;row<43;row++){
    const y=base+.16+row*.334;
    for(const side of [-1,1]){
      for(let col=0;col<8;col++){
        const color=side>0?['#efc76c','#e4ba55','#edc265'][(Math.floor(row/7)+col)%3]:['#c5963c','#d0a54a','#d8ad51'][(row+col)%3];
        glass(T,.281,.304,color,(col-3.5)*.297,y,side*(d/2+.015),side<0?Math.PI:0);
      }
      for(let col=0;col<4;col++)glass(T,.305,.304,['#c89c43','#d7ad51'][(row+col)%2],side*(w/2+.015),y,(col-1.5)*.33,side*Math.PI/2);
    }
  }
  for(const sx of [-1,1])T.box(.045,roof-base,.045,'#f4d684',sx*1.18,(base+roof)/2,.79);
  T.geom(shaft(2.38,1.43,.6),'#e2b955',0,roof,0,0,1,1,1,-Math.PI/2);
  T.box(2.42,.075,1.47,'#bd9238',0,roof+.62,0);
  T.box(.86,.28,.68,'#d2bf96',0,roof+.8,-.05);
  for(let i=0;i<4;i++)pane(T,.65,.019,.012,'#a79777',0,roof+.7+i*.045,.298);
  // 외벽·창문·세로 모서리를 함께 좁혀 창이 외벽에서 뜨거나 파고들지 않게 한다.
  // 정점에 한 번만 반영하므로 프레임마다 변형하거나 별도 메시를 늘리지 않는다.
  const p=new THREE.BufferAttribute(T.pos,3),n=new THREE.BufferAttribute(T.N.subarray(0,T.n*3),3),v=new THREE.Vector3();
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),t=THREE.MathUtils.clamp((y-base)/(roof-base),0,1);
    const sx=1-.24*t,sz=1-.18*t,dx=y>base&&y<roof?-.24/(roof-base):0,dz=y>base&&y<roof?-.18/(roof-base):0;
    v.set(n.getX(i)/sx,n.getY(i)-dx*x*n.getX(i)/sx-dz*z*n.getZ(i)/sz,n.getZ(i)/sz).normalize();
    p.setXYZ(i,x*sx,y,z*sz);n.setXYZ(i,v.x,v.y,v.z);
  }
  M.append(T);
  // 정면과 기존 서쪽 출입구에 유리 차양을 둔다.
  for(const x of [-.82,0,.82])pane(M,.48,.34,.018,'#b3c9c9',x,.44,1.012);
  M.box(1.25,.06,.45,'#e8dfcd',0,.72,1.02);
  pane(M,1.08,.025,.35,'#bfd6d2',0,.76,1.02);
  M.box(.42,.06,.95,'#e8dfcd',-1.48,.72,0);
  for(const z of [-.32,.32])M.box(.04,.48,.04,'#d4c8b2',-1.57,.45,z);
  for(const x of [-1.15,1.15])M.sphere(.17,'#82a556',x,.24,1.01,1.6,.8,1);
}

export function buildMokdongApartments({M,add}){
  M.box(5.8,.055,3.8,'#e2ddce',0,.0275,0);
  for(const [i,x,z,floors] of [[0,-1.8,-.55,11],[1,0,-.78,13],[2,1.8,-.6,12]]){
    const h=.46*floors+.46,front=z+.52;
    M.box(1.36,h,1.04,'#f3eee2',x,h/2+.06,z);
    pane(M,.24,h-.12,.04,'#c3b7a0',x,h/2+.06,front+.025);
    for(let floor=0;floor<floors;floor++){
      const y=.64+floor*.46;
      for(const side of [-1,1]){
        const bx=x+side*.395;
        glass(M,.34,.235,'#b7cfd8',bx,y,front+.065);
        pane(M,.49,.047,.18,'#e1d2b7',bx,y-.145,front+.065);
        pane(M,.48,.09,.027,'#eadfc8',bx,y-.09,front+.15);
        pane(M,.015,.23,.023,'#f8f1e4',bx,y,front+.074);
      }
      glass(M,.12,.17,'#b5c6cc',x,y-.02,front+.058);
      for(const side of [-1,1])glass(M,.19,.21,'#b9ced7',x+side*.695,y,z-.16,side*Math.PI/2);
      for(const bx of [x-.35,x+.35])glass(M,.3,.23,'#b7cbd2',bx,y,z-.539,Math.PI);
    }
    pane(M,1.36,.07,1.04,'#e4dbcb',x,h+.07,z);
    M.box(1.19,.025,.85,'#b8c6aa',x,h+.115,z);
    for(const side of [-1,1]){
      pane(M,1.36,.11,.05,'#eee6d7',x,h+.16,z+side*.5);
      pane(M,.05,.11,1,'#eee6d7',x+side*.65,h+.16,z);
    }
    M.box(.38,.36,.39,'#e4dac6',x-.1,h+.27,z-.12);
    pane(M,.22,.18,.012,'#b0a993',x-.1,h+.28,z+.082);
    M.box(.35,.045,.27,'#d3c3a6',x,.49,front+.08);
    pane(M,.23,.32,.024,'#8a9c9e',x,.27,front+.05);
    M.box(.44,.045,.2,'#dcd1bc',x,.045,front+.1);
    numberPlate(add,String(101+i),x+.38,h-.42,front+.077);
  }
  // 출입구·중앙 보행로·기존 놀이터를 같은 부지 안에 둔다.
  M.box(5.6,.018,.32,'#f0e9d9',0,.064,1.62);
  for(const x of [-1.8,0,1.8])M.box(.35,.018,.88,'#f0e9d9',x,.065,.66);
  for(const [x,z] of [[-2.68,.78],[2.68,.8],[-1,.56],[1,.54]])plant(M,x,z,.22);
  for(const x of [-2.1,-1.2,.95,1.95])M.sphere(.14,'#83a24e',x,.18,1.4,1.7,.8,1);
  M.box(1.24,.025,.63,'#e6c88c',0,.08,1.1);
  M.box(.075,.39,.075,'#cb7857',-.32,.27,.96);M.box(.3,.045,.26,'#c88b58',-.32,.47,.96);
  M.box(.18,.035,.49,'#e8b959',-.32,.28,1.17,0,.6,0);
  for(const x of [.22,.5])M.box(.035,.43,.035,'#83aeb8',x,.29,1.08);
  M.box(.34,.035,.035,'#83aeb8',.36,.5,1.08);M.box(.13,.024,.08,'#b396aa',.36,.18,1.08);
}
