import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonMat } from './toon.js';

// 작은 맵에서도 실루엣이 읽히는 타워크레인. 고정 부재는 회전부별로 합친다.
export function buildCoopCrane() {
  const root=new THREE.Group(),slew=new THREE.Group(),materials=new Map();
  root.name='construction-crane';root.add(slew);slew.position.y=3.65;
  const mat=c=>{if(!materials.has(c))materials.set(c,toonMat(c));return materials.get(c);};
  function box(parent,w,h,d,c,x,y,z){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat(c));m.position.set(x,y,z);parent.add(m);return m;}
  function beam(parent,a,b,r=.025,c='#e6ad4d'){
    const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b),delta=end.clone().sub(start);
    const m=new THREE.Mesh(new THREE.CylinderGeometry(r,r,delta.length(),5),mat(c));
    m.position.copy(start).add(end).multiplyScalar(.5);m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());parent.add(m);
  }
  box(root,.55,.16,.55,'#9ba7aa',0,.08,0);
  for(const x of [-.18,.18])for(const z of [-.18,.18])box(root,.055,3.6,.055,'#efb64e',x,1.9,z);
  for(let i=0;i<7;i++){
    const y=.19+i*.5;
    for(const side of [-.18,.18]){
      beam(root,[-.18,y,side],[.18,y+.5,side]);beam(root,[.18,y,side],[-.18,y+.5,side]);
      beam(root,[side,y,-.18],[side,y+.5,.18]);beam(root,[side,y,.18],[side,y+.5,-.18]);
      beam(root,[-.18,y,side],[.18,y,side],.03);
    }
    // 후면의 승강 사다리.
    beam(root,[-.09,y,-.23],[.09,y,-.23],.014,'#697c80');
    beam(root,[-.09,y+.25,-.23],[.09,y+.25,-.23],.014,'#697c80');
  }
  for(const x of [-.09,.09])beam(root,[x,.18,-.23],[x,3.65,-.23],.015,'#697c80');
  box(slew,.9,.12,.72,'#aab2af',0,0,0);
  box(slew,.44,.48,.42,'#eab357',.2,.32,.35);
  box(slew,.34,.27,.025,'#9bcbd3',.2,.37,.57);
  box(slew,.025,.27,.29,'#9bcbd3',.435,.37,.35);
  box(slew,.52,.06,.5,'#6b8084',.2,.6,.35);
  for(const z of [-.31,.31]){
    beam(slew,[-.5,.12,z],[.5,.12,z],.018,'#627e7c');
    beam(slew,[-.5,.12,z],[-.5,.4,z],.018,'#627e7c');
    beam(slew,[.5,.12,z],[.5,.4,z],.018,'#627e7c');
    beam(slew,[-.5,.4,z],[.5,.4,z],.018,'#627e7c');
  }
  // 삼각 단면의 긴 지브와 짧은 카운터 지브.
  for(const z of [-.17,.17])beam(slew,[-.95,.18,z],[3.3,.18,z],.032);
  beam(slew,[-.95,.48,0],[3.3,.48,0],.032);
  for(let x=-.95;x<3.25;x+=.425){
    for(const z of [-.17,.17]){
      beam(slew,[x,.18,z],[x+.425,.48,0],.018);
      beam(slew,[x,.48,0],[x+.425,.18,z],.018);
    }
    beam(slew,[x,.18,-.17],[x,.18,.17],.02);
  }
  beam(slew,[0,.35,0],[0,1.05,0],.045);
  for(const x of [-.9,3.15])beam(slew,[0,1.05,0],[x,.48,0],.014,'#78888a');
  for(let i=0;i<3;i++)box(slew,.23,.43,.46,'#929e9d',-.9+i*.24,-.02,0);
  // 이동 대차와 와이어/후크는 하나의 축을 공유해 인양 중에도 떨어지지 않는다.
  const trolley=new THREE.Group();trolley.position.set(2,.1,0);slew.add(trolley);
  box(trolley,.22,.13,.4,'#627b80',0,0,0);
  const wire=box(trolley,.018,1,.018,'#627b80',0,-.5,0);
  const hook=new THREE.Group();hook.name='crane-hook';trolley.add(hook);
  box(hook,.18,.15,.16,'#e6aa47',0,0,0);
  beam(hook,[0,-.06,0],[0,-.22,0],.022,'#586c73');
  beam(hook,[0,-.22,0],[.09,-.22,0],.022,'#586c73');
  beam(hook,[.09,-.22,0],[.09,-.14,0],.022,'#586c73');
  const load=new THREE.Group();hook.add(load);
  beam(load,[0,-.18,0],[-.3,-.48,0],.014,'#78888a');beam(load,[0,-.18,0],[.3,-.48,0],.014,'#78888a');
  for(let i=0;i<3;i++)box(load,.8,.055,.09,'#bcc9c9',0,-.51+i*.07,0);
  function batch(parent,exclude){
    const buckets=new Map(),meshes=[];
    parent.updateMatrixWorld(true);const inverse=parent.matrixWorld.clone().invert();
    function visit(o){if(exclude.has(o))return;if(o.isMesh){const g=o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,o.matrixWorld));if(!buckets.has(o.material))buckets.set(o.material,[]);buckets.get(o.material).push(g);meshes.push(o);}o.children.forEach(visit);}
    parent.children.forEach(visit);
    meshes.forEach(o=>{o.removeFromParent();o.geometry.dispose();});
    for(const [m,gs]of buckets){const mesh=new THREE.Mesh(mergeGeometries(gs),m);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);gs.forEach(g=>g.dispose());}
  }
  batch(root,new Set([slew]));batch(slew,new Set([trolley]));batch(load,new Set());batch(hook,new Set([load]));
  function update(time,working,installing,complete){
    root.visible=!complete;
    slew.rotation.y=working?Math.sin(time*.35)*.22:0;
    trolley.position.x=2+(working?Math.sin(time*.55)*.45:0);
    const length=1.55+(working||installing?Math.sin(time*1.4)*.3:0);
    wire.scale.y=length;wire.position.y=-length/2;hook.position.y=-length;
    load.visible=installing;
  }
  update(0,false,false,false);
  return {root,update,dispose(){root.removeFromParent();root.traverse(o=>o.geometry?.dispose());materials.forEach(m=>m.dispose());root.clear();}};
}
