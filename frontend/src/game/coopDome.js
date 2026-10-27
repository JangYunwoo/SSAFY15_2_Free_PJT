import * as THREE from 'three';
import { toonMat } from './toon.js';
import { fitCompletedDome, loadCompletedDome } from './coopDomeModel.js';
import { buildArenaModel } from './coopArenaModel.js';
import { buildCoopCrane } from './coopCrane.js';

export const DOME_BOUNDS = { x0: -3.15, x1: 3.15, z0: -2.65, z1: 1.55 };
export function buildCoopDome({ loadModel = typeof window === 'undefined' ? null : loadCompletedDome } = {}) {
  const root=new THREE.Group(),materials=new Map();
  const arena=buildArenaModel(),building=arena.root,pieces=arena.pieces,lights=[];
  root.add(building);
  const material=c=>{if(!materials.has(c))materials.set(c,toonMat(c));return materials.get(c);};
  function mesh(geometry,color,parent=root){const m=new THREE.Mesh(geometry,material(color));m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;}
  function box(w,h,d,c,x,y,z,parent=root){const m=mesh(new THREE.BoxGeometry(w,h,d),c,parent);m.position.set(x,y,z);return m;}
  const soil=mesh(new THREE.CylinderGeometry(3.12,3.12,.06,40),'#ba9c77');soil.position.set(0,.035,-.55);soil.scale.z=.64;
  const chalk=mesh(new THREE.RingGeometry(2.87,2.9,48),'#eee0bf');chalk.rotation.x=-Math.PI/2;chalk.scale.y=.64;chalk.position.set(0,.078,-.55);
  const crane=buildCoopCrane();crane.root.position.set(-3.35,0,-1.8);root.add(crane.root);
  const support=new THREE.Group();support.name='crane-support-effect';root.add(support);
  for(let i=0;i<12;i++)mesh(new THREE.OctahedronGeometry(.045),'#ffe193',support);
  const tools=[-1.5,1.5].map((x)=>{
    const g=new THREE.Group();g.position.set(x,.85,1.7);root.add(g);
    box(.05,.4,.05,'#8A6B45',0,0,0,g);box(.28,.12,.12,'#7c8b94',0,.22,0,g);
    const dust=box(.14,.14,.14,'#dfc29b',x,.24,1.7);return {g,dust};
  });
  let previous=0,installed=-Infinity,completedModel=null,isComplete=false,disposed=false;
  function syncCompletedModel() {
    const showModel=isComplete&&!!completedModel;
    if(completedModel)completedModel.visible=showModel;
    soil.visible=!showModel;chalk.visible=!showModel;building.visible=!showModel;
  }
  // 미리 로딩하되 실패하면 기존 완공 외형을 그대로 사용한다.
  const ready=loadModel?Promise.resolve().then(loadModel).then(source=>{
    if(disposed)return null;
    completedModel=fitCompletedDome(source,DOME_BOUNDS);
    root.add(completedModel);syncCompletedModel();return completedModel;
  }).catch(error=>{console.warn('서울아레나 완공 모델 로딩 실패: 시공 외형을 사용합니다',error);return null;}):Promise.resolve(null);
  function update(progress, working=[], time=0, complete=false, workPositions=[],roofProgress,boosted=false) {
    isComplete=complete;syncCompletedModel();
    const p=Math.max(0,Math.min(1,progress));
    if(p>previous) installed=time;
    previous=p;
    const installing=time-installed<.85;
    for(const {object,from,until,y,roof} of pieces) {
      const f=Math.max(0,Math.min(1,(p-from)/(until-from)));
      object.visible=f>0;
      object.position.y=y+(1-f)*.6+(installing&&p>=until?.15*Math.max(0,1-(time-installed)/.85):0);
      if(roof&&Number.isFinite(roofProgress)&&!complete){object.visible=true;object.position.y=y+(1-Math.max(0,Math.min(1,roofProgress)))*1.2;}
    }
    crane.update(time,working.some(Boolean),installing,complete);
    support.visible=boosted&&!complete;
    if(support.visible)support.children.forEach((m,i)=>{
      const a=i*Math.PI/6+time*.8;m.position.set(Math.sin(a)*2.9,2.5+Math.sin(time*4+i)*.15,-.65+Math.cos(a)*1.8);m.rotation.y=time*2;
    });
    tools.forEach(({g,dust},i)=>{
      const active=!!working[i];g.visible=active;dust.visible=active;
      const pos=workPositions[i];
      if(pos){g.position.set(pos.x,.85,pos.z);dust.position.x=pos.x;dust.position.z=pos.z;}
      g.rotation.x=-.5+Math.sin(time*12)*.65;
      dust.position.y=.22+Math.abs(Math.sin(time*12))*.22;
      dust.scale.setScalar(.5+Math.abs(Math.sin(time*12))*.6);
    });
    lights.forEach(m=>m.scale.setScalar(complete?1+Math.sin(time*5)*.12:1));
  }
  update(0);
  function dispose() {
    disposed=true;crane.dispose();completedModel?.removeFromParent();arena.dispose();root.removeFromParent();
    root.traverse(o=>o.geometry?.dispose());materials.forEach(m=>m.dispose());root.clear();
  }
  return {root,update,pieces,ready,dispose};
}
