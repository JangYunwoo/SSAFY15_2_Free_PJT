import * as THREE from 'three';
import { Avatar, defaultLook } from './character.js';
import { toonMat } from './toon.js';
import { buildCoopDome } from './coopDome.js';
import { constructionView, holdProgress } from './coopRules.js';
import { roomPoint, serverPoint, workshopActions, workshopTarget, workshopWaypoint, workshopStep, WORKSHOP_SPAWN } from './coopWorkshopRules.js';
import { buildWorkshopScenery } from './coopWorkshopScenery.js';
import { completionCamera } from './coopCompletionCamera.js';

function label(text) {
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=96;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff7df';ctx.fillRect(0,0,512,96);
  ctx.fillStyle='#514b3a';ctx.font='bold 30px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,256,48,490);
  const map=new THREE.CanvasTexture(canvas),sprite=new THREE.Sprite(new THREE.SpriteMaterial({map,depthTest:false}));
  sprite.scale.set(7.5,1.4,1);sprite.renderOrder=10;return sprite;
}

export class CoopWorkshop {
  constructor({session,myId,look,peerLook=()=>null,send}) {
    this.session=session;this.myId=myId;this.send=send;this.peerLook=peerLook;this.look=look;
    this.scene=new THREE.Scene();this.scene.background=new THREE.Color('#c7e0e6');
    this.scene.add(new THREE.HemisphereLight(0xfff8e8,0x78906c,2));
    const sun=new THREE.DirectionalLight(0xffedcb,1.8);sun.position.set(-12,28,16);this.scene.add(sun);
    this.camera=new THREE.PerspectiveCamera(47,innerWidth/innerHeight,.1,160);
    this.zoom=1;this.people=new Map();this.materials=new Map();this.pads=[];this.sentAt=-Infinity;this.offset=session.serverNow-Date.now();
    const box=(w,h,d,c,x,y,z)=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),toonMat(c));mesh.position.set(x,y,z);this.scene.add(mesh);return mesh;};
    this.scene.add(buildWorkshopScenery());
    // 출구와 자재 적치장. 건물 주위에 실제로 걸을 수 있는 넓은 통로를 남긴다.
    this.siteLabels=[];
    for(const x of [-17,17]){box(3,.12,27,'#a9a699',x,.02,-1);const sign=label('자재 적치장');sign.position.set(x,2.8,-14);this.scene.add(sign);this.siteLabels.push(sign);}
    this.dome=buildCoopDome();this.dome.root.scale.setScalar(session.workshopScale || 4);this.scene.add(this.dome.root);
    // 목표 지점 위의 표식과 발밑 화살표. 작업 장소가 바뀌면 함께 이동한다.
    this.guide=new THREE.Group();this.scene.add(this.guide);
    const pin=new THREE.Mesh(new THREE.ConeGeometry(.38,.7,4),toonMat('#f5c85c'));pin.rotation.z=Math.PI;pin.position.y=3.5;this.guide.add(pin);
    const halo=new THREE.Mesh(new THREE.TorusGeometry(1.1,.075,5,32),toonMat('#f5c85c'));halo.rotation.x=Math.PI/2;halo.position.y=.18;this.guide.add(halo);
    this.guide.userData.pin=pin;
    this.arrow=new THREE.Group();this.scene.add(this.arrow);
    for(let i=0;i<2;i++){const a=new THREE.Mesh(new THREE.ConeGeometry(.24,.55,3),toonMat('#fff0ac'));a.rotation.x=Math.PI/2;a.position.set(0,.12,1.2+i*.75);this.arrow.add(a);}
    this.feedback=label('');this.feedback.visible=false;this.feedback.position.set(0,5,0);this.scene.add(this.feedback);this.feedbackUntil=0;this.lastAssembled=session.assembled||0;this.lastCarry=0;
    this.avatar=new Avatar(look,{height:1.7});this.player=this.avatar.root;
    const me=session.players.find(p=>p.playerId===myId);
    const spawn=me&&Number.isFinite(me.x)?roomPoint(session,me):WORKSHOP_SPAWN;
    this.player.position.set(spawn.x,0,spawn.z);this.scene.add(this.player);this.yaw=me?.yaw||0;
    this.carry=this.carryModel();this.player.add(this.carry);
    this.sync(session);this.follow(1);
  }
  carryModel() {
    const group=new THREE.Group();
    for(let i=0;i<3;i++){
      const plank=new THREE.Group();plank.position.set(0,.66+i*.19,.45);
      const wood=new THREE.Mesh(new THREE.BoxGeometry(1.1,.17,.4),toonMat(i%2?'#d4ac75':'#be925e'));plank.add(wood);
      for(const x of [-.35,.35]){const band=new THREE.Mesh(new THREE.BoxGeometry(.065,.19,.42),toonMat('#6f8b89'));band.position.x=x;plank.add(band);}
      group.add(plank);
    }
    return group;
  }
  sync(session) {
    const me=session.players.find(p=>p.playerId===this.myId),carry=me?.carry||0;
    const built=(session.assembled||0)>this.lastAssembled;
    const message=built?`시공 완료!${session.combo>1?`  연속 시공 ×${session.combo}`:''}`:carry>this.lastCarry?'자재 확보! 작업 지점으로 이동해요':carry<this.lastCarry&&session.status==='PLAYING'?'운반 완료! E를 길게 눌러 조립해요':null;
    if(message){this.disposeObject(this.feedback);this.feedback=label(message);this.scene.add(this.feedback);this.feedbackUntil=Date.now()+2200;}
    this.lastCarry=carry;this.lastAssembled=session.assembled||0;
    this.session=session;this.offset=session.serverNow-Date.now();
    const keep=new Set();
    for(const m of session.materials || []) {
      keep.add(m.id);if(this.materials.has(m.id))continue;
      const g=this.carryModel(),p=roomPoint(session,m);g.position.set(p.x,-.45,p.z);this.scene.add(g);this.materials.set(m.id,g);
    }
    for(const [id,g] of this.materials)if(!keep.has(id)){this.disposeObject(g);this.materials.delete(id);}
    for(const pad of this.pads)this.disposeObject(pad);this.pads=[];
    for(const slot of session.slots || []) {
      const group=new THREE.Group(),p=roomPoint(session,slot);group.position.set(p.x,.06,p.z);
      const ring=new THREE.Mesh(new THREE.TorusGeometry(.94,.1,5,32),toonMat(slot.stock>=slot.required?'#77be69':'#f4c448'));ring.rotation.x=Math.PI/2;group.add(ring);
      const fill=new THREE.Mesh(new THREE.CylinderGeometry(.72,.72,.13,24),toonMat('#77be69'));fill.position.y=.07;group.add(fill);group.userData.fill=fill;
      const text=label(session.phase==='ROOF'?`지붕 올리기 ${slot.by?'· E 유지':'· E 길게'}`:`작업 ${slot.slot+1} · 자재 ${slot.stock}/${slot.required}${slot.by?' · 조립 중':''}`);text.position.y=2.1;group.add(text);
      this.scene.add(group);this.pads.push(group);
    }
    const members=new Set();
    for(const p of session.players) {
      if(p.playerId===this.myId||p.left!=='NONE'||!p.online)continue;
      members.add(p.playerId);let remote=this.people.get(p.playerId);
      if(!remote){const av=new Avatar(this.peerLook(p.playerId)||{...defaultLook(),shirt:'#e4a15c'},{height:1.7});const tag=label(p.nickname);tag.position.y=2.3;av.root.add(tag);const carry=this.carryModel();av.root.add(carry);remote={av,carry,target:new THREE.Vector3(),yaw:p.yaw||0};const pos=roomPoint(session,p);av.root.position.set(pos.x,0,pos.z);this.people.set(p.playerId,remote);this.scene.add(av.root);}
      const pos=roomPoint(session,p);remote.target.set(pos.x,0,pos.z);remote.yaw=p.yaw||0;
      remote.carry.children.forEach((m,i)=>m.visible=i<p.carry);
    }
    for(const [id,r]of this.people)if(!members.has(id)){this.disposeObject(r.av.root);this.people.delete(id);}
    this.carry.children.forEach((m,i)=>m.visible=i<(session.players.find(p=>p.playerId===this.myId)?.carry||0));
  }
  pose(m) {
    if(m.sessionId!==this.session.sessionId)return;
    const p=this.session.players.find(p=>p.playerId===m.playerId);
    if(p)Object.assign(p,{x:m.x,z:m.z,yaw:m.yaw});
    const r=this.people.get(m.playerId);if(r){const pos=roomPoint(this.session,m);r.target.set(pos.x,0,pos.z);r.yaw=m.yaw;}
  }
  update(dt,t,keys,online=true,stick=null) {
    const p=this.player.position,s=this.session;
    const active=online&&s.phase!=='CELEBRATE'&&['WAITING','READY','PLAYING'].includes(s.status);
    let dx=active?Number(keys.has('KeyD')||keys.has('ArrowRight'))-Number(keys.has('KeyA')||keys.has('ArrowLeft')):0;
    let dz=active?Number(keys.has('KeyS')||keys.has('ArrowDown'))-Number(keys.has('KeyW')||keys.has('ArrowUp')):0;
    if(active&&stick){dx=stick.x;dz=stick.y;}
    const len=Math.hypot(dx,dz);if(len>1){dx/=len;dz/=len;}
    const next=workshopStep(p,dx*7*dt,dz*7*dt,s.workshopScale||4);
    const moving=Math.hypot(next.x-p.x,next.z-p.z)>.001;p.x=next.x;p.z=next.z;
    const work=s.slots?.some(slot=>slot.by===this.myId);
    if(moving)this.yaw=Math.atan2(dx,dz);
    this.avatar.animate(dt,t,{moving,yaw:work?Math.atan2(-p.x,-2.8-p.z):this.yaw,work});
    if(active&&t-this.sentAt>.1){this.sentAt=t;this.send({t:'coop.move',sessionId:s.sessionId,...serverPoint(s,p),yaw:this.yaw});}
    for(const[id,r]of this.people){const moving=r.av.root.position.distanceTo(r.target)>.06;r.av.root.position.lerp(r.target,1-Math.exp(-dt*14));const work=s.slots?.some(slot=>slot.by===id);r.av.animate(dt,t,{moving,yaw:r.yaw,work});}
    const now=Date.now()+this.offset,view=constructionView(s,now);
    const touring=(s.status==='FINISHED'&&s.outcome==='SUCCESS'||s.phase==='CELEBRATE')&&view.complete;
    // 작업 지점은 섬 좌표 기준으로 전달하고 전체 그룹을 4배 확대한다.
    this.dome.update(view.progress,view.working,t,view.complete,(s.slots||[]).map(slot=>({x:slot.x-s.siteX,z:slot.z-s.siteZ})),view.roofProgress,view.boosted);
    this.pads.forEach((pad,i)=>pad.userData.fill.scale.setScalar(Math.max(.001,s.phase==='ROOF'?s.roofProgress||0:holdProgress(s.slots[i],this.offset))));
    const actions=workshopActions(s,this.myId).filter(a=>Math.hypot(a.x-p.x,a.z-p.z)<Math.min(2.5,(s.reach||1.2)*(s.workshopScale||4)));
    actions.sort((a,b)=>Math.hypot(a.x-p.x,a.z-p.z)-Math.hypot(b.x-p.x,b.z-p.z));
    this.nearest=actions[0]||null;
    const target=workshopTarget(s,this.myId,p);
    this.guide.visible=!!target;this.arrow.visible=!!target;
    if(target){
      this.guide.position.set(target.x,0,target.z);this.guide.userData.pin.position.y=3.5+Math.sin(t*3)*.2;
      const waypoint=workshopWaypoint(p,target,s.workshopScale||4);
      this.arrow.position.set(p.x,0,p.z);this.arrow.rotation.y=Math.atan2(waypoint.x-p.x,waypoint.z-p.z);
    }
    this.feedback.visible=!touring&&Date.now()<this.feedbackUntil;
    this.feedback.position.set(p.x,3.8,p.z);
    this.atExit=p.z>15&&Math.abs(p.x)<4;
    this.pads.forEach(pad=>pad.visible=!touring);
    this.siteLabels.forEach(sign=>sign.visible=!touring);
    for(const material of this.materials.values())material.visible=!touring;
    if(touring)this.tour(dt,now);else{this.tourState=null;this.follow(dt);}
    return this.atExit?'coopExit':this.nearest;
  }
  tour(dt,now){
    const scale=this.session.workshopScale||4;
    if(!this.tourState){
      const direction=this.camera.getWorldDirection(new THREE.Vector3());
      this.tourState={angle:Math.atan2(this.camera.position.x,this.camera.position.z+.65*scale),position:this.camera.position.clone(),target:direction.multiplyScalar(35).add(this.camera.position)};
    }
    const elapsed=Math.max(0,(now-(this.session.resetAt-6000))/1000),state=this.tourState;
    const pose=completionCamera(elapsed,this.camera.aspect,state.angle,scale);
    const blend=Math.min(1,elapsed/.55),ease=blend*blend*(3-2*blend);
    this.camera.position.copy(state.position).lerp(new THREE.Vector3(pose.x,pose.y,pose.z),ease);
    const target=state.target.clone().lerp(new THREE.Vector3(pose.target.x,pose.target.y,pose.target.z),ease);this.camera.lookAt(target);
  }
  follow(dt){const p=this.player.position;this.camera.position.lerp(new THREE.Vector3(p.x,28*this.zoom,p.z+30*this.zoom),1-Math.exp(-dt*5));this.camera.lookAt(p.x,2.6,p.z-9);}
  resize(aspect){this.camera.aspect=aspect;this.camera.updateProjectionMatrix();}
  disposeObject(object){object.removeFromParent();const geometries=new Set(),materials=new Set();object.traverse(o=>{if(o.geometry)geometries.add(o.geometry);for(const m of [o.material].flat().filter(Boolean))materials.add(m);});geometries.forEach(g=>g.dispose());materials.forEach(m=>{m.map?.dispose();m.dispose();});}
  dispose(){// GLB 재질·지오메트리는 로더 캐시가 공유하므로 작업장 소유 소품만 해제한다.
    this.dome.dispose();
    this.player.remove(this.carry);this.disposeObject(this.carry);this.avatar.dispose();
    for(const r of this.people.values()){r.av.root.remove(r.carry);this.disposeObject(r.carry);r.av.dispose();}
    this.disposeObject(this.scene);
  }
}
