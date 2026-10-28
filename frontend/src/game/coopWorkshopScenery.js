import * as THREE from 'three';
import { toonMat } from './toon.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function buildWorkshopScenery() {
  const root=new THREE.Group(),materials=new Map();
  const mat=c=>{if(!materials.has(c))materials.set(c,toonMat(c));return materials.get(c);};
  function mesh(geo,c,x,y,z){const m=new THREE.Mesh(geo,mat(c));m.position.set(x,y,z);root.add(m);return m;}
  const box=(w,h,d,c,x,y,z)=>mesh(new THREE.BoxGeometry(w,h,d),c,x,y,z);
  box(130,.3,120,'#91ad7d',0,-.5,0);
  // 작업 공간 바깥은 맵과 같은 파스텔 언덕과 수목으로 마감한다.
  for(const [x,z,r]of[[-35,-35,12],[34,-38,14],[-42,1,10],[42,8,11]]){
    const hill=mesh(new THREE.SphereGeometry(r,16,8),'#9bb781',x,-.1,z);hill.scale.y=.24;
  }
  for(const [x,z]of[[-28,-17],[-30,-28],[27,-24],[32,-32],[-27,9],[28,13]]){
    mesh(new THREE.CylinderGeometry(.25,.4,2.5,6),'#ad8960',x,1,z);
    mesh(new THREE.IcosahedronGeometry(2.6,1),'#7f9e72',x,3.5,z);
    mesh(new THREE.IcosahedronGeometry(1.9,1),'#a4bd83',x+.8,4.5,z);
  }
  box(42,.22,38,'#cbbda0',0,-.15,0);box(39.4,.035,35.4,'#c4ad88',0,-.02,0);
  // 외곽 차선과 작업 통로. 실제 작업 위치와 이동 범위 안에는 장식 장애물을 두지 않는다.
  for(const x of [-17,17]){
    box(3.2,.025,32,'#b1b4aa',x,.01,0);
    for(let z=-15;z<16;z+=2)box(.12,.025,.8,'#eee4c4',x,.035,z);
  }
  for(const z of [-13,13])box(31,.025,2.6,'#b1b4aa',0,.01,z);
  function panel(x,z,rot){
    const p=box(1.9,1.65,.14,'#86aaa1',x,.87,z);p.rotation.y=rot;
    const rail=box(2,.12,.2,'#ebe4cd',x,1.75,z);rail.rotation.y=rot;
    box(.12,1.9,.12,'#eee6d1',x,1,z);
  }
  for(let x=-19;x<=19;x+=2){panel(x,-18.5,0);if(Math.abs(x)>4)panel(x,18.5,0);}
  for(let z=-17.5;z<18;z+=2){panel(-20.5,z,Math.PI/2);panel(20.5,z,Math.PI/2);}
  for(const x of [-4,4])box(.25,3,.25,'#ebe4cd',x,1.5,18.5);
  box(8.2,.6,.3,'#527e75',0,3,18.5);
  // 펜스 너머 사무실과 자재 창고, 팔레트·드럼통·조명.
  box(8,3,5,'#eee3c9',-14,1.5,-23);box(8.6,.3,5.6,'#6b9290',-14,3.12,-23);
  for(const x of [-16.5,-14,-11.5])box(1.7,1.2,.08,'#9ec8cc',x,1.8,-20.46);
  for(const x of [-23,23])for(let z=-13;z<=12;z+=8){
    box(2.8,.22,2.1,'#ac845d',x,.1,z);
    for(let row=0;row<3;row++)for(let i=0;i<4;i++)box(2.5,.22,.38,row%2?'#c99f72':'#dbba87',x,.35+row*.26,z-.7+i*.45);
  }
  for(const x of [-19,19])for(const z of [-16,16]){
    box(.12,5,.12,'#738b86',x,2.5,z);box(1.1,.23,.7,'#f4dfab',x,5,z);
    box(.8,.14,.8,'#606f6b',x,.07,z+1.2);
    mesh(new THREE.ConeGeometry(.32,.85,8),'#e8aa63',x,.55,z+1.2);
    mesh(new THREE.CylinderGeometry(.2,.26,.14,8),'#f8edce',x,.5,z+1.2);
  }
  // 재질별 병합으로 배경 장식을 그리는 횟수를 제한한다.
  root.updateMatrixWorld(true);const buckets=new Map(),originals=[...root.children];
  for(const m of originals){const g=m.geometry.clone().applyMatrix4(m.matrix);if(!buckets.has(m.material))buckets.set(m.material,[]);buckets.get(m.material).push(g);m.geometry.dispose();root.remove(m);}
  for(const [material,gs]of buckets){const m=new THREE.Mesh(mergeGeometries(gs),material);m.receiveShadow=true;root.add(m);gs.forEach(g=>g.dispose());}
  // 입구 문구는 카메라를 따라 도는 표지 대신 실제 간판의 양면에 붙인다.
  if(typeof document!=='undefined'){
    const canvas=document.createElement('canvas');canvas.width=1560;canvas.height=104;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#527e75';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#fff3d0';ctx.font='bold 76px Jua, "Gothic A1", sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText('섬으로 돌아가기',canvas.width/2,canvas.height/2,canvas.width-120);
    const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
    const material=new THREE.MeshBasicMaterial({map,toneMapped:false});
    for(const side of [-1,1]){
      const sign=new THREE.Mesh(new THREE.PlaneGeometry(7.8,.52),material);
      sign.name='workshop-gate-sign';sign.position.set(0,3,18.5+side*.156);sign.rotation.y=side<0?Math.PI:0;root.add(sign);
    }
  }
  return root;
}
