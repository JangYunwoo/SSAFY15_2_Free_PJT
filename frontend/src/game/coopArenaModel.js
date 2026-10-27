import * as THREE from 'three';
import { toonMat } from './toon.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 논리 작업 지점은 기존과 동일한 범위를 사용한다. 완공 건물과 시공 부품이 같은 형상을 공유한다.
export function buildArenaModel() {
  const root=new THREE.Group(),pieces=[],materials=new Map();root.name='seoul-arena';
  const material=color=>{if(!materials.has(color))materials.set(color,toonMat(color));return materials.get(color);};
  function add(geo,color,x,y,z,from=0,until=.1){const m=new THREE.Mesh(geo,material(color));m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;root.add(m);pieces.push({object:m,from,until,y,roof:from>=.82&&(y>2||color==='#c1cdd0')});return m;}
  const box=(w,h,d,c,x,y,z,f,t)=>add(new THREE.BoxGeometry(w,h,d),c,x,y,z,f,t);
  const ring=(r,h,c,y,f,t,open=false)=>{const m=add(new THREE.CylinderGeometry(r,r,h,48,1,open),c,0,y,-.65,f,t);m.scale.z=.61;return m;};
  ring(2.98,.13,'#d6cfbd',.11,0,.1);
  ring(2.94,.56,'#ece9df',.43,.2,.35);
  ring(2.955,.3,'#8fb6bd',.5,.28,.42);
  ring(2.83,.1,'#526c7b',.83,.42,.5);
  // 철골을 먼저 세우고 푸른 유리를 끼운다. 부품 수는 고정하며 매 프레임 생성하지 않는다.
  for(let i=0;i<48;i++){
    const a=i*Math.PI*2/48,x=Math.cos(a)*2.79,z=-.65+Math.sin(a)*2.79*.61;
    box(.055,1.57,.055,'#657d88',x,1.57,z,.1+i/48*.15,.1+(i+1)/48*.15);
    const glass=add(new THREE.CylinderGeometry(2.78,2.78,1.48,1,1,true,a,Math.PI*2/48+.003),i%6===0?'#9ccbd2':i%3===0?'#7cb8c9':'#669caf',0,1.59,-.65,.45+i/48*.35,.45+(i+1)/48*.35);
    glass.scale.z=.61;
  }
  for(const y of [1.11,1.6,2.09])ring(2.805,.026,'#54788a',y,.68,.82,true);
  ring(2.83,.11,'#667c8d',2.39,.82,.94);
  ring(2.77,.04,'#748898',2.46,.9,.98);
  ring(2.6,.012,'#81919c',2.487,.96,1);
  // 가까이서 보는 작업장에도 지붕 패널과 환기 설비가 읽히게 한다.
  for(const x of [-1.2,1.2]){
    box(.52,.16,.35,'#a7b4b9',x,2.56,-.9,.94,1);
    box(.4,.025,.25,'#697f8a',x,2.655,-.9,.96,1);
  }
  for(let i=-3;i<=3;i++)box(.035,.48,.035,'#dce0da',i*.31,.45,1.1,.3,.45);
  box(2.2,.1,.44,'#e2e5df',0,.83,1.29,.8,.92);
  for(let i=-4;i<=4;i++){const bar=box(.025,.025,.38,'#f2eddc',i*.22,.89,1.28,.9,1);bar.rotation.y=i*.035;}
  for(let i=0;i<3;i++)box(2.15+i*.19,.05,.18+i*.13,'#e5d9bd',0,.17-i*.045,1.25+i*.06,.18,.3);
  // 세부 부재는 시공 단계·색별로 묶어 추가 드로콜을 작게 유지한다.
  const details=new Map();
  function detail(geometry,color,from,until){
    const key=`${color}/${from}/${until}`;
    if(!details.has(key))details.set(key,{color,from,until,geometries:[]});
    details.get(key).geometries.push(geometry);
  }
  function rib(a,b,r,color,from,until){
    const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b),delta=end.clone().sub(start);
    const g=new THREE.CylinderGeometry(r,r,delta.length(),5);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize()));
    g.translate(...start.add(end).multiplyScalar(.5).toArray());detail(g,color,from,until);
  }
  function detailBox(w,h,d,c,x,y,z,from,until){detail(new THREE.BoxGeometry(w,h,d).translate(x,y,z),c,from,until);}
  const facade=a=>[Math.sin(a)*2.83,-.65+Math.cos(a)*2.83*.61];
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12,[x,z]=facade(a),[nx,nz]=facade(a+Math.PI/12);
    // 얇은 대각 프레임과 하부 기둥으로 곡면 유리를 강조한다.
    rib([x,1.12,z],[nx,2.27,nz],.009,'#b2d0d4',.72,.88);
    const px=Math.sin(a)*2.95,pz=-.65+Math.cos(a)*2.95*.61;
    if(Math.abs(px)>1.15||pz<0)detailBox(.035,.49,.035,'#d4d8d0',px,.48,pz,.3,.45);
  }
  // 단차가 있는 지붕 테두리와 방사형 패널 이음매.
  for(const [radius,y]of[[2.86,2.435],[2.67,2.51]]){
    const g=new THREE.TorusGeometry(radius,.018,5,64).rotateX(Math.PI/2).scale(1,1,.61).translate(0,y,-.65);
    detail(g,'#c1cdd0',.94,1);
  }
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8;
    rib([Math.sin(a)*.8,2.506,-.65+Math.cos(a)*.8*.61],[Math.sin(a)*2.62,2.506,-.65+Math.cos(a)*2.62*.61],.007,'#c1cdd0',.94,1);
  }
  // 이중 입구 캐노피, 문틀과 천장 조명.
  detailBox(2.32,.035,.45,'#718e98',0,.91,1.285,.86,.98);
  detailBox(1.88,.48,.025,'#8fb6bd',0,.45,1.17,.3,.45);
  for(const x of [-.94,-.31,.31,.94])detailBox(.025,.49,.035,'#d4d8d0',x,.45,1.19,.3,.45);
  for(const x of [-1.02,1.02])detailBox(.055,.64,.055,'#d4d8d0',x,.48,1.14,.3,.45);
  for(const x of [-.62,0,.62])detailBox(.35,.018,.16,'#ffe7b1',x,.766,1.28,.98,1);
  for(const {color,from,until,geometries}of details.values()){
    add(mergeGeometries(geometries),color,0,0,0,from,until);geometries.forEach(g=>g.dispose());
  }
  if(typeof document!=='undefined'){
    const canvas=document.createElement('canvas');canvas.width=768;canvas.height=128;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#eaf4ef';ctx.font='bold 72px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('SEOUL ARENA',384,64);
    const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
    const material=new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false});materials.set('sign',material);
    const sign=new THREE.Mesh(new THREE.PlaneGeometry(1.65,.275),material);sign.position.set(0,1.86,1.08);root.add(sign);pieces.push({object:sign,from:.9,until:1,y:1.86});
  }
  // 전면 로비 불빛은 면적을 작게 두어 맵의 낮·밤 색 보정과 어울리게 한다.
  for(let i=-2;i<=2;i++)box(.17,.035,.025,'#ffe2a2',i*.32,.67,1.12,.98,1);
  return {root,pieces,dispose(){root.traverse(o=>o.geometry?.dispose());materials.forEach(m=>{m.map?.dispose();m.dispose();});root.removeFromParent();}};
}
