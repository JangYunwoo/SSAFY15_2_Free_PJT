import {buildLabRoof} from './constructionLabRoof.js';
import {LAB_FOUNDATION_TOP,labFrameHeight} from './constructionLabGeometry.js';
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';

// 고정 부재는 색별로 합쳐 장식을 늘려도 개별 그리기 횟수가 크게 늘지 않게 한다.
function builder(){
  const root=new THREE.Group(),buckets=new Map();
  function add(g,color){if(!buckets.has(color))buckets.set(color,[]);buckets.get(color).push(g);}
  function box(w,h,d,c,x=0,y=0,z=0,ry=0){add(new THREE.BoxGeometry(w,h,d).rotateY(ry).translate(x,y,z),c);}
  function beam(a,b,r=.035,c='#e6b44f'){
    const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b),v=end.clone().sub(start);
    const g=new THREE.CylinderGeometry(r,r,v.length(),5);g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize()));g.translate(...start.add(end).multiplyScalar(.5).toArray());add(g,c);
  }
  function finish(){for(const [color,gs]of buckets){const normalized=gs.map(g=>g.index?g.toNonIndexed():g),geometry=mergeGeometries(normalized),material=new THREE.MeshStandardMaterial({color,roughness:.82,flatShading:true});const m=new THREE.Mesh(geometry,material);m.castShadow=m.receiveShadow=true;root.add(m);normalized.forEach((g,i)=>{if(g!==gs[i])g.dispose();});gs.forEach(g=>g.dispose());}return root;}
  return {root,add,box,beam,finish};
}
export function buildLabScenery(){
  const b=builder(),temporary=builder();
  b.box(85,.3,85,'#a6b69b',0,-.42,0);
  b.box(25,.08,4,'#89938d',0,-.16,12.8);
  for(let x=-11;x<12;x+=2.2)b.box(1.1,.02,.09,'#e5debb',x,-.1,12.8);
  // 경계 밖에 장식하여 기존 통로·작업 지점을 가리지 않는다.
  for(const x of [-10.2,10.2])for(let z=-8.5;z<10;z+=1.25){
    temporary.box(.08,1.5,.08,'#647c7d',x,.65,z);
    temporary.box(.06,1.05,1.16,z%2>0?'#d8e0d5':'#759696',x,.65,z+.6);
    temporary.box(.12,.07,1.25,'#d5c69b',x,1.2,z+.6);
  }
  for(let x=-9.5;x<10;x+=1.25){temporary.box(1.15,1.1,.08,'#759696',x,.6,-9);temporary.box(.08,1.4,.08,'#647c7d',x,.65,-9);}
  for(const x of [-11.8,12])for(let z=-10;z<=8;z+=6){
    b.add(new THREE.CylinderGeometry(.12,.2,1.6,7).translate(x,.65,z),'#7b6b51');
    b.add(new THREE.IcosahedronGeometry(1.15,1).scale(.85,1.2,.85).translate(x,2,z),'#809871');
    b.add(new THREE.IcosahedronGeometry(.8,0).translate(x+.5,1.9,z-.2),'#93a87e');
  }
  for(let i=0;i<8;i++){
    const x=-17+i*4.7,z=-17-(i%3)*2,h=3+(i%4)*.8;
    b.box(3.2,h,2.8,i%2?'#b3c1b7':'#a5b7b3',x,h/2-.3,z);
    for(let floor=1;floor<h;floor+=.8)for(let col=-1;col<=1;col++)b.box(.35,.32,.025,'#dae3d2',x+col*.75,floor,z+1.41);
  }
  for(const x of [-9.45,9.45])for(const z of [-5,0,5,8]){
    temporary.box(.36,.06,.36,'#52676a',x,.06,z);
    temporary.add(new THREE.ConeGeometry(.15,.5,12).translate(x,.32,z),'#d48b4a');
    temporary.add(new THREE.CylinderGeometry(.095,.12,.08,12).translate(x,.32,z),'#fff0c8');
  }
  // 건물 구역 안에만 바닥 줄눈을 표시한다.
  for(let i=-4;i<=4;i++){temporary.box(.018,.01,8,'#b6b59f',i,.001,-2.5);temporary.box(8,.01,.018,'#b6b59f',0,.001,i-2.5);}
  const root=new THREE.Group();const background=b.finish(),construction=temporary.finish();background.name='site-background';construction.name='temporary-construction';root.add(background,construction);return root;
}
export function buildLabCrane(){
  const b=builder(),boomBuilder=builder(),counterBuilder=builder();
  b.box(1.4,.3,1.4,'#9da7a1',0,.15,0);
  for(const x of [-.28,.28])for(const z of [-.28,.28])b.box(.08,6.8,.08,'#e8b34f',x,3.6,z);
  for(let i=0;i<9;i++)for(const side of [-.28,.28]){
    const y=.3+i*.74;b.beam([-.28,y,side],[.28,y+.74,side]);b.beam([.28,y,side],[-.28,y+.74,side]);
    b.beam([side,y,-.28],[side,y+.74,.28]);b.beam([side,y,.28],[side,y+.74,-.28]);
    b.box(.7,.045,.7,'#d19c40',0,y,0);
  }
  b.box(1,.18,.9,'#607778',0,6.7,0);
  b.box(.85,.7,.75,'#e2af4c',.45,5.8,.52);b.box(.7,.42,.025,'#79b0bc',.45,5.88,.91);
  b.box(.025,.42,.58,'#8ec1ca',.89,5.88,.52);b.box(1,.09,.85,'#4f676c',.45,6.19,.52);
  for(let y=.5;y<6.5;y+=.24)b.beam([-.13,y,-.38],[.13,y,-.38],.014,'#6d7e7b');
  for(const x of [-.13,.13])b.beam([x,.35,-.38],[x,6.5,-.38],.018,'#6d7e7b');
  for(const z of [-.18,.18])boomBuilder.beam([-6,0,z],[6,0,z],.04);
  boomBuilder.beam([-6,.16,0],[6,.16,0],.04);
  for(let i=0;i<20;i++)for(const z of [-.18,.18]){
    const x=-6+i*.6;boomBuilder.beam([x,0,z],[x+.6,.16,0],.022);boomBuilder.beam([x,.16,0],[x+.6,0,z],.022);
  }
  const mast=b.finish(),boom=boomBuilder.finish();
  // 기존 조작 코드의 12배 길이 스케일과 동일한 좌표 계약을 유지한다.
  boom.traverse(o=>{if(o.isMesh)o.geometry.scale(1/12,1,1);});
  counterBuilder.box(2.2,.25,.55,'#e1ae4e',-1.1,0,0);
  for(let i=0;i<3;i++)counterBuilder.box(.5,.65,.7,'#7b8988',-1-i*.45,-.18,0);
  const counter=counterBuilder.finish();counter.position.y=7;
  const root=new THREE.Group();root.add(mast,boom,counter);
  return {root,boom,counter};
}
export function buildLabWorker(color){
  const root=new THREE.Group(),mat=c=>new THREE.MeshStandardMaterial({color:c,roughness:.8});
  function mesh(g,c,x,y,z,parent=root){const m=new THREE.Mesh(g,mat(c));m.position.set(x,y,z);m.castShadow=true;parent.add(m);return m;}
  mesh(new RoundedBoxGeometry(.48,.62,.34,2,.08),color,0,.83,0);
  mesh(new THREE.SphereGeometry(.25,12,10),'#e6bf95',0,1.32,0);
  mesh(new THREE.SphereGeometry(.29,12,8,0,Math.PI*2,0,Math.PI/2),'#ebbd55',0,1.43,0);
  mesh(new THREE.CylinderGeometry(.33,.33,.05,16),'#e8b14d',0,1.43,.015);
  for(const x of [-.085,.085])mesh(new THREE.SphereGeometry(.023,6,6),'#3e4842',x,1.33,.232);
  for(const x of [-.16,.16])mesh(new THREE.BoxGeometry(.035,.42,.015),'#f3e3a3',x,.87,.18);
  mesh(new THREE.BoxGeometry(.43,.055,.02),'#f3e3a3',0,.73,.18);
  const legs=[],arms=[];
  for(const side of [-1,1]){
    const leg=new THREE.Group();leg.position.set(side*.14,.57,0);root.add(leg);legs.push(leg);
    mesh(new THREE.CapsuleGeometry(.08,.27,3,6),'#5b7175',0,-.2,0,leg);mesh(new RoundedBoxGeometry(.2,.13,.3,1,.03),'#495b59',0,-.48,.04,leg);
    const arm=new THREE.Group();arm.position.set(side*.31,1.04,0);root.add(arm);arms.push(arm);
    mesh(new THREE.CapsuleGeometry(.075,.23,3,6),color,0,-.19,0,arm);mesh(new THREE.SphereGeometry(.085,8,6),'#e3bf93',0,-.38,0,arm);
  }
  root.userData.animate=(time,moving,working,carrying=false)=>{legs.forEach((o,i)=>o.rotation.x=moving?Math.sin(time*10+i*Math.PI)*.5:0);arms.forEach((o,i)=>o.rotation.x=working?-.8+Math.sin(time*12+i)*.25:carrying?-.85+(moving?Math.sin(time*10)*.035:0):moving?-Math.sin(time*10+i*Math.PI)*.35:0);};
  return root;
}
export function buildLabSupply(kind){
  const b=builder();
  for(let i=-1;i<=1;i++)b.box(1.5,.1,.14,'#a98b60',0,.06,i*.4);
  for(let i=-2;i<=2;i++)b.box(.2,.08,1.2,'#c2a57a',i*.3,.15,0);
  if(kind==='steel')for(let i=0;i<4;i++){
    const z=(i%2)*.5-.25,y=.3+Math.floor(i/2)*.35;
    b.box(1.5,.045,.32,'#6d8994',0,y,z);b.box(1.5,.045,.32,'#8da6ac',0,y+.25,z);b.box(1.5,.25,.045,'#68818b',0,y+.12,z);
  }
  else if(kind==='glass'){
    for(const x of [-.5,.5])b.beam([x,.2,-.4],[x,1.15,.25],.045,'#768e8d');
    for(let i=0;i<4;i++)b.box(1.1,1.05,.045,i%2?'#92c8cd':'#a9dbdc',0,.73,-.2+i*.09);
    b.box(1.3,.07,.08,'#eee1b7',0,.5,.23);
  }else for(let i=0;i<4;i++){
    const g=new RoundedBoxGeometry(.66,.3,.48,2,.08);g.translate((i%2)*.7-.35,.36+Math.floor(i/2)*.3,0);b.add(g,i%2?'#d1c3a1':'#c2b18c');
  }
  return b.finish();
}
export function buildLabLoad(roof=false){
  if(roof)return buildLabRoof();
  const b=builder();
  for(const z of [-.25,0,.25]){b.box(1,.04,.18,'#8fa6ad',0,-.18,z);b.box(1,.04,.18,'#bac8c8',0,.18,z);b.box(1,.32,.04,'#728e99',0,0,z);}
  for(const x of [-.3,.3])b.box(.035,.45,.82,'#657b79',x,0,0);
  return b.finish();
}

// 적재대·팔레트와 분리된 휴대용 자재 한 묶음. 손 앞의 원점을 기준으로 만든다.
export function buildLabHeldMaterial(kind){
  const b=builder();
  if(kind==='concrete'){
    b.add(new RoundedBoxGeometry(.58,.25,.38,2,.06),'#d1c3a1');
    for(const x of [-.23,.23])b.box(.025,.18,.39,'#b8a47f',x,0,0);
    b.box(.2,.014,.2,'#eee4c8',0,.13,0);
  }else if(kind==='steel'){
    for(const y of [-.1,.1])b.box(.85,.035,.19,'#9cb5bd',0,y,0);
    b.box(.85,.2,.035,'#6d8994',0,0,0);
  }else if(kind==='glass'){
    b.box(.62,.52,.035,'#9ad9de',0,0,0);
    for(const x of [-.32,.32])b.box(.025,.55,.05,'#819b9f',x,0,0);
    b.box(.6,.025,.05,'#d8e9dd',0,-.27,0);
    b.box(.035,.4,.012,'#d1f1eb',-.2,0,.025);
  }else throw new Error(`Unknown material: ${kind}`);
  return b.finish();
}

export function buildLabInstalled(stage,targetHeight=1.45) {
  const b=builder();
  if(stage===0){
    b.add(new RoundedBoxGeometry(1.3,.22,1.05,2,.05).translate(0,.11,0),'#c6b89b');
    for(const x of [-.4,.4])for(const z of [-.3,.3])b.box(.035,.34,.035,'#7a8985',x,.3,z);
  }else if(stage===1){
    for(const x of [-.65,.65]){
      const height=labFrameHeight(targetHeight);
      b.box(.24,.055,.3,'#aac0bd',x,.06,0);b.box(.07,height,.09,'#6f8a96',x,-height/2,0);
      b.box(.24,.06,.3,'#8ca8ae',x,LAB_FOUNDATION_TOP-targetHeight,0);
    }
    for(const y of [-.1,.1])b.box(1.65,.045,.35,'#9db4b8',0,y,0);
    b.box(1.65,.2,.045,'#728d99',0,0,0);b.beam([-.6,-.9,0],[.6,0,0],.028,'#9bb5b8');
  }else if(stage===2){
    b.box(1.35,1.65,.055,'#9ad9de',0,.9,0);
    for(const x of [-.72,.72])b.box(.065,1.85,.12,'#657f89',x,.9,0);
    for(const y of [0,.9,1.8])b.box(1.5,.065,.12,'#7f9ba2',0,y,0);
    b.box(.2,1.45,.012,'#c7eff0',-.4,.9,.035,-.12);
    b.box(.1,1.1,.012,'#d8f2ee',.45,.8,.035,-.12);
  }else{
    b.box(3.2,.15,2.2,'#ccd9d4',0,.08,0);
    for(let x=-1.4;x<1.5;x+=.28)b.box(.03,.05,2.2,'#92adaf',x,.18,0);
    for(const x of [-1.6,1.6])b.box(.055,.2,2.3,'#647f86',x,.08,0);
  }
  return b.finish();
}

export function setLabSceneryComplete(scenery,complete){
  const temporary=scenery.getObjectByName('temporary-construction');if(temporary)temporary.visible=!complete;
}

export function buildLabGlassPlatform(){
  const b=builder();
  b.box(6.2,.12,1.8,'#bdbaa3',0,.79,.25);
  for(const x of [-2.8,0,2.8])for(const z of [-.5,1]){
    b.box(.065,.8,.065,'#738b8b',x,.4,z);
    if(Math.abs(x)>1){b.box(.05,.9,.05,'#739293',x,1.3,1.16);}
  }
  for(const x of [-2.05,2.05])b.box(1.9,.055,.055,'#e8c56e',x,1.65,1.16);
  for(const x of [-3.08,3.08]){b.box(.055,.9,.055,'#739293',x,1.3,-.5);b.box(.055,.055,1.8,'#e8c56e',x,1.65,.25);}
  for(let i=0;i<6;i++){const h=.85*(1-i/6);b.box(2,h,.4,'#b5af97',0,h/2,1.3+i*.38);b.box(2.05,.025,.06,'#f1d481',0,h+.015,1.48+i*.38);}
  return b.finish();
}
