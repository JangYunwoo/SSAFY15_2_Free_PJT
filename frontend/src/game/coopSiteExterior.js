import * as THREE from 'three';
import { toonMat, basic } from './toon.js';
import { buildCoopDome, DOME_BOUNDS } from './coopDome.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const ARENA_SITE={siteId:'gwanghwa-site',name:'서울아레나 건설 현장',x:83,z:-111,zoneRadius:10,reach:1.2};
export const ARENA_ENTRY={x:0,z:6.2};
export const ARENA_MAP_SCALE=1.65;

// 14×12칸 부지. 남쪽 중앙 게이트와 서쪽 도로를 앞마당 보행로로 잇는다.
export function buildCoopSiteExterior() {
  const root=new THREE.Group(),yard=new THREE.Group(),materials=new Map();root.add(yard);
  const material=c=>{if(!materials.has(c))materials.set(c,toonMat(c));return materials.get(c);};
  function mesh(g,c,x,y,z){const m=new THREE.Mesh(g,material(c));m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;yard.add(m);return m;}
  const box=(w,h,d,c,x,y,z)=>mesh(new THREE.BoxGeometry(w,h,d),c,x,y,z);
  box(14,.13,12,'#d6c8a9',0,.025,0);box(13.6,.035,11.6,'#c4ae88',0,.11,0);
  for(const x of [-6.65,6.65])box(.1,.035,11.2,'#eadfc6',x,.15,0);
  // 부드러운 세이지색 가림막, 크림색 기둥, 주황색 발판.
  function panel(x,z,rot){
    const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;yard.add(g);
    for(const [w,h,d,c,px,py,pz]of[[1.1,1.12,.09,'#87a99d',0,.73,0],[1.17,.08,.13,'#e7e3d4',0,1.34,0],[1.17,.08,.13,'#ded6be',0,.2,0],[.1,1.4,.14,'#ece5cf',-.57,.72,0],[.22,.12,.3,'#d5a45e',-.57,.12,0]]){
      const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material(c));m.position.set(px,py,pz);m.castShadow=true;g.add(m);
    }
  }
  for(let x=-6.36;x<=6.4;x+=1.16){panel(x,-5.85,0);if(Math.abs(x)>1.8)panel(x,5.85,0);}
  for(let z=-5.3;z<=5.4;z+=1.16){panel(-6.85,z,Math.PI/2);panel(6.85,z,Math.PI/2);}
  // 반복 패널과 입구 기둥 사이의 틈도 실제 가림막으로 마감한다.
  for(const x of [-2.06,2.06]){
    box(.78,1.12,.09,'#87a99d',x,.73,5.85);
    box(.82,.08,.13,'#e7e3d4',x,1.34,5.85);
    box(.82,.08,.13,'#ded6be',x,.2,5.85);
  }
  // 입구 게이트와 보행 통로. 중앙은 항상 열어 둔다.
  for(const x of [-1.65,1.65])box(.15,2.5,.15,'#e7dfc7',x,1.25,5.85);
  box(3.5,.57,.18,'#577e77',0,2.43,5.85);
  if(typeof document!=='undefined'){
    const c=document.createElement('canvas');c.width=978;c.height=132;const ctx=c.getContext('2d');
    ctx.fillStyle='#fff3d0';ctx.font='bold 76px Jua, "Gothic A1", sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(ARENA_SITE.name,c.width/2,c.height/2,c.width-72);
    const texture=new THREE.CanvasTexture(c);texture.colorSpace=THREE.SRGBColorSpace;
    // 간판과 글자가 같은 지평선 곡면·가림 처리를 받아야 시점을 돌려도 떨어져 보이지 않는다.
    const material=basic({map:texture,transparent:true,depthWrite:false});
    for(const side of [-1,1]){
      const sign=new THREE.Mesh(new THREE.PlaneGeometry(3.26,.44),material);sign.name='arena-map-gate-sign';
      sign.position.set(0,2.43,5.85+side*.096);sign.rotation.y=side<0?Math.PI:0;yard.add(sign);
    }
  }
  for(const x of [-1.35,1.35])box(.1,.025,2.4,'#f1e8ce',x,.17,4.72);
  for(let z=3.8;z<=5.5;z+=.5)box(.8,.025,.08,'#f0e3bf',0,.17,z);
  // 현장 사무실: 기존 맵 건물과 같은 크림색 벽·청록색 창·완만한 지붕.
  box(2.65,1.4,1.9,'#ebe4cd',-3.95,.83,4.15);box(2.85,.17,2.08,'#718e8c',-3.95,1.62,4.15);
  for(const x of [-4.65,-3.85]){box(.61,.6,.04,'#adcdd0',x,1.02,5.12);box(.7,.06,.09,'#fff3dc',x,.69,5.15);}
  box(.48,1.09,.055,'#799b9e',-2.99,.67,5.13);box(.07,.07,.04,'#ecdb9c',-2.84,.67,5.18);
  for(let row=0;row<3;row++)for(let i=0;i<4;i++)box(1.6,.13,.18,row%2?'#b48e64':'#cfab7b',3.65,.25+row*.16,3.5+i*.23);
  for(let i=0;i<5;i++){const pipe=mesh(new THREE.CylinderGeometry(.1,.1,1.8,8),'#8b9c9d',4.55+i*.18,.3,2.6);pipe.rotation.x=Math.PI/2;}
  for(const [x,z]of[[-2.1,5.1],[2.1,5.1],[5.9,4.8]]){
    box(.38,.07,.38,'#707a73',x,.19,z);mesh(new THREE.ConeGeometry(.16,.48,8),'#e6a15e',x,.46,z);mesh(new THREE.CylinderGeometry(.1,.13,.08,8),'#f8edcf',x,.42,z);
  }
  // 도로와 보도를 막지 않는 부지 안쪽 조명·화단.
  for(const x of [-6.2,6.2]){box(.06,1.9,.06,'#897d65',x,1.06,5.2);box(.33,.1,.23,'#f2dfac',x,2.02,5.2);box(.64,.3,.64,'#b7b499',x,.27,4.9);mesh(new THREE.IcosahedronGeometry(.36,1),'#8eaa75',x,.62,4.9);}
  // 기존 서쪽 도로에서 남쪽 입구로 돌아오는 크림색 보행 띠.
  box(8.7,.035,.7,'#e7ddc4',-3.9,.065,6.35);
  box(.9,.035,6.7,'#e7ddc4',-7.55,.065,3.35);
  // 가림막·소품은 재질별로 합쳐 외관을 늘려도 수백 번 따로 그리지 않는다.
  yard.updateMatrixWorld(true);
  const batches=new Map(),originals=[],inverse=yard.matrixWorld.clone().invert(),palette=new Set(materials.values());
  yard.traverse(o=>{if(!o.isMesh||!palette.has(o.material))return;
    if(!batches.has(o.material))batches.set(o.material,[]);
    const geo=o.geometry.clone();geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,o.matrixWorld));
    batches.get(o.material).push(geo);originals.push(o);
  });
  for(const o of originals){o.removeFromParent();o.geometry.dispose();}
  for(const [mat,geometries]of batches){const m=new THREE.Mesh(mergeGeometries(geometries),mat);m.castShadow=true;m.receiveShadow=true;yard.add(m);geometries.forEach(g=>g.dispose());}
  const dome=buildCoopDome();dome.root.scale.setScalar(ARENA_MAP_SCALE);yard.add(dome.root);
  // 남쪽 중앙의 입구와 앞마당은 항상 비워 둔다.
  const k=ARENA_MAP_SCALE,b=DOME_BOUNDS;
  const colliders=[{type:'b',x0:b.x0*k,x1:b.x1*k,z0:b.z0*k,z1:b.z1*k},
    {type:'b',x0:-5.28,x1:-2.62,z0:3.2,z1:5.1},
    {type:'b',x0:-6.95,x1:6.95,z0:-5.95,z1:-5.75},
    {type:'b',x0:-6.95,x1:-6.75,z0:-5.95,z1:5.95},
    {type:'b',x0:6.75,x1:6.95,z0:-5.95,z1:5.95},
    {type:'b',x0:-6.95,x1:-1.575,z0:5.75,z1:5.95},
    {type:'b',x0:1.575,x1:6.95,z0:5.75,z1:5.95}];
  return {root,dome,colliders,update:(...args)=>dome.update(...args),dispose(){dome.dispose();root.traverse(o=>{o.geometry?.dispose();if(o.material?.map){o.material.map.dispose();o.material.dispose();}});materials.forEach(m=>m.dispose());root.removeFromParent();}};
}
