import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {createBattleDaylight} from '../game/minigames/battleLighting.js';
import {Avatar,defaultLook} from '../game/character.js';
import {capturePresentationRig,resetPresentationPose,applyPresentationPose} from '../game/minigames/battlePresentationMotion.js';
import {createWorld,readAsset,ASSET_BASE} from './world.js';
import {ReviewAudio,loadEffects,createZones} from './effects.js';
import {battlePositionBlocked,obstacleHit,obstaclesAlong} from '../game/minigames/battleObstacles.js';

const $=id=>document.getElementById(id);
const canvas=$('scene'),renderer=new THREE.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(48,1,.05,1600);scene.add(camera);
const controls=new OrbitControls(camera,canvas);controls.enableDamping=true;controls.maxPolarAngle=Math.PI*.49;controls.maxDistance=1000;controls.minDistance=.4;
const daylight=createBattleDaylight(scene,{extent:125}),sun=daylight.sun;
const studio=new THREE.Group();studio.name='Asset presentation studio';studio.visible=false;scene.add(studio);
const studioObjects=new THREE.Group();studio.add(studioObjects);const studioActors=new THREE.Group();studio.add(studioActors);
const studioFloor=new THREE.Mesh(new THREE.PlaneGeometry(26,22),new THREE.MeshStandardMaterial({color:'#a69d83',roughness:.94}));studioFloor.rotation.x=-Math.PI/2;studioFloor.position.y=-.012;studioFloor.receiveShadow=true;studio.add(studioFloor);
const viewRig=new THREE.Group();camera.add(viewRig);viewRig.position.set(.24,-.26,-.68);viewRig.visible=false;
const handMaterial=new THREE.MeshStandardMaterial({color:'#e6d9b9',roughness:.9});
for(const [x,y,z]of [[-.07,-.06,-.02],[.08,-.03,-.22]]){const hand=new THREE.Mesh(new THREE.SphereGeometry(.07,12,8),handMaterial);hand.position.set(x,y,z);hand.scale.set(.8,1,1.2);viewRig.add(hand);}

let world,effects,zones,audio,poses,clips,reloadCues;
let mode='overview',roamer,actors=[],yaw=0,pitch=-.16,distance=5.1,drag=null,moving=false;
let activeMotion=null,motionStarted=0,motionDuration=0,cancelAt=0,heldCategory=null,viewWeapon=null;
let last=performance.now(),messageUntil=0,hitUntil=0,hurtUntil=0,footAt=0,lastMini=0,frameAt=0,frameCount=0;
let beaconAt=0,ready=false,studioCatalog='covers';
const keys=new Set(),raycaster=new THREE.Raycaster(),UP=new THREE.Vector3(0,1,0);
const labels={pistol:'권총',rifle:'라이플',shotgun:'샷건'};
const message=text=>{$('message').textContent=text;$('message').classList.add('visible');messageUntil=performance.now()+2800;};
const guarded=fn=>(...args)=>Promise.resolve().then(()=>fn(...args)).catch(error=>{console.error(error);message('불러오지 못했습니다: '+error.message);});

function resize(){renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);camera.aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight);camera.updateProjectionMatrix();if(ready&&mode==='overview')frameOverview();}
new ResizeObserver(resize).observe($('viewport'));resize();

function makeActor(category='pistol',x=0,z=0){
 const avatar=new Avatar({...defaultLook(),type:$('avatar-type').value,shirt:'#e4d9bd',pants:'#536454'},{height:1.7});capturePresentationRig(avatar);
 avatar.root.position.set(x,0,z);avatar.root.traverse(obj=>{if(obj.isMesh&&obj.material&&!obj.material.transparent){obj.castShadow=true;obj.receiveShadow=true;}});
 const weapon=world.guns[category].mesh.clone();weapon.scale.setScalar(.65);weapon.visible=false;
 const pack=world.prototypes.heal.clone(true);pack.visible=false;
 return {avatar,weapon,pack,category};
}
function disposeActor(actor){actor.avatar.root.removeFromParent();actor.weapon.removeFromParent();actor.pack.removeFromParent();actor.avatar.dispose();}
function rebuildActors(){
 const oldPosition=roamer?.avatar.root.position.clone()||new THREE.Vector3(0,world.heights.heightAt(0,-7),-7);
 if(roamer)disposeActor(roamer);for(const actor of actors)disposeActor(actor);
 roamer=makeActor($('category').value);roamer.avatar.root.position.copy(oldPosition);scene.add(roamer.avatar.root,roamer.weapon,roamer.pack);
 actors=['pistol','rifle','shotgun'].map((category,i)=>{const actor=makeActor(category,(i-1)*1.75,0);studioActors.add(actor.avatar.root,actor.weapon,actor.pack);return actor;});
 activeMotion=null;heldCategory=null;refreshViewWeapon();
}
function refreshViewWeapon(){if(viewWeapon)viewWeapon.removeFromParent();const category=$('category').value;viewWeapon=world.guns[category].mesh.clone();viewWeapon.rotation.set(0,Math.PI+.12,0);viewWeapon.scale.setScalar(.42);viewRig.add(viewWeapon);}

function textSprite(text){const el=document.createElement('canvas'),measure=el.getContext('2d');measure.font='bold 40px "Malgun Gothic",sans-serif';el.width=Math.ceil(measure.measureText(text).width)+28;el.height=64;const ctx=el.getContext('2d');ctx.fillStyle='#f6ebd7';ctx.fillRect(0,0,el.width,el.height);ctx.fillStyle='#293640';ctx.font='bold 40px "Malgun Gothic",sans-serif';ctx.textAlign='center';ctx.fillText(text,el.width/2,47);const texture=new THREE.CanvasTexture(el);texture.colorSpace=THREE.SRGBColorSpace;const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,depthTest:false,depthWrite:false}));sprite.userData.aspect=el.height/el.width;sprite.scale.set(1.4,1.4*sprite.userData.aspect,1);sprite.userData.ownedLabel=true;sprite.renderOrder=5;return sprite;}
function clearStudioObjects(){studioObjects.traverse(obj=>{if(obj.userData.ownedLabel){obj.material.map.dispose();obj.material.dispose();}});studioObjects.clear();}
function stageModel(prototype,x,z,label){const root=prototype.clone(true);root.userData.assetKind=Object.entries(world.prototypes).find(([,v])=>v===prototype)?.[0];root.position.set(x,0,z);root.traverse(o=>{if(o.isMesh){o.castShadow=!o.material.transparent;o.receiveShadow=true;}});studioObjects.add(root);if(label){const bounds=new THREE.Box3().setFromObject(root),sprite=textSprite(label),width=bounds.max.x-bounds.min.x,size=width>2?1.4:width>1?1:.44;sprite.scale.set(size,size*sprite.userData.aspect,1);sprite.position.set(x,bounds.max.y+.15+sprite.scale.y/2,z);studioObjects.add(sprite);}return root;}
function frameStudio(catalog){controls.target.set(0,catalog==='items'?.35:catalog==='poses'?.85:catalog==='guns'?.7:.8,0);camera.fov=48;const positions={covers:[12,10,14],items:[3.2,2.5,4.5],guns:[3,2.6,5],poses:[4.5,3,6.5],ui:[3,2,5]};camera.position.set(...positions[catalog]);camera.updateProjectionMatrix();controls.update();}
function setCatalog(catalog){
 if(!ready)return;stopMotion();studioCatalog=catalog;clearStudioObjects();studioActors.visible=catalog==='poses';$('graphics-board').hidden=catalog!=='ui';
 if(catalog==='covers'){for(const [key,x,z,label]of [['wood',-3.5,-2.2,'목재 적재물'],['metal',3.5,-2.2,'금속 상자벽'],['concrete',-3.5,2.2,'콘크리트 블록'],['materials',3.5,2.2,'판재 묶음']])stageModel(world.prototypes[key],x,z,label);}
 if(catalog==='items'){
  for(const [i,cat]of ['pistol','rifle','shotgun'].entries())stageModel(world.ammoVariants[cat],-1.45+i*.7,-.65,labels[cat]+' 탄약');
  stageModel(world.prototypes.heal,-1.0,.65,'회복 팩');stageModel(world.prototypes.chip,-.1,.65,'강화 칩');stageModel(world.prototypes.supply,1.45,.25,'보급 상자');
 }
 if(catalog==='guns'){
  for(const [i,cat]of ['pistol','rifle','shotgun'].entries()){const gun=world.guns[cat].mesh.clone();gun.position.set((i-1)*1.35,.62,0);gun.rotation.y=Math.PI/2;studioObjects.add(gun);const pickup=world.guns[cat].mesh.clone();pickup.position.set((i-1)*1.35,.07,1.05);pickup.rotation.z=Math.PI/2;pickup.scale.setScalar(.8);studioObjects.add(pickup);const label=textSprite(labels[cat]);label.scale.set(.65,.65*label.userData.aspect,1);label.position.set((i-1)*1.35,1.3,0);studioObjects.add(label);}
 }
 if(catalog==='poses')for(const actor of actors){const label=textSprite(labels[actor.category]);label.scale.set(.85,.85*label.userData.aspect,1);label.position.set(actor.avatar.root.position.x,2.05,0);studioObjects.add(label);}
 if(mode!=='studio')setMode('studio',false);frameStudio(catalog);$('view-subtitle').textContent=catalog==='covers'?'5 × 3 × 2.2m / 원본 4종':catalog==='items'?'모든 장비는 원래 제작 크기입니다.':catalog==='guns'?'64 × 40 원본 입체화 / 아래는 바닥 표시':catalog==='ui'?'24 / 32 / 48px glyph · 숫자와 라벨은 별도':'기존 주민 리그 / 관절 모션 · 판정 변화 없음';
}

function frameOverview(span=220,center=[0,0]){
 camera.fov=48;camera.updateProjectionMatrix();
 const direction=new THREE.Vector3(1,.95,1.05).normalize(),horizontal=Math.hypot(direction.x,direction.z),right=new THREE.Vector3(direction.z/horizontal,0,-direction.x/horizontal),up=new THREE.Vector3().crossVectors(direction,right),q=span*.18;
 const target=new THREE.Vector3(center[0]+direction.x/horizontal*q,.4,center[1]+direction.z/horizontal*q),tan=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));let range=0;
 for(const x of [-span/2,span/2])for(const z of [-span/2,span/2]){const relative=new THREE.Vector3(center[0]+x,0,center[1]+z).sub(target);range=Math.max(range,relative.dot(direction)+Math.max(Math.abs(relative.dot(right))/(tan*camera.aspect),Math.abs(relative.dot(up))/tan));}
 range=range*1.07+6;controls.target.copy(target);camera.position.copy(target).addScaledVector(direction,range);controls.update();
}
function shadowMode(next){const extent=next==='studio'?15:next==='overview'?125:42,far=next==='studio'?220:next==='overview'?600:450;Object.assign(sun.shadow.camera,{left:-extent,right:extent,top:extent,bottom:-extent,near:.1,far});sun.shadow.camera.updateProjectionMatrix();sun.shadow.mapSize.set(next==='overview'?4096:2048,next==='overview'?4096:2048);sun.shadow.bias=-.00006;sun.shadow.normalBias=next==='overview'?.035:.018;sun.shadow.needsUpdate=true;}
function shadowTarget(){daylight.focus((mode==='third'||mode==='first')?roamer.avatar.root.position:new THREE.Vector3());}
function setMode(next,frame=true){
 if(!ready)return;stopMotion();keys.clear();drag=null;effects.cancel();audio.stop('reload');mode=next;scene.fog=next==='overview'||next==='studio'?null:daylight.fog;shadowMode(next);shadowTarget();world.group.visible=next!=='studio';studio.visible=next==='studio';controls.enabled=next==='overview'||next==='studio';zones.root.visible=$('zones').checked&&next!=='studio';$('graphics-board').hidden=next!=='studio'||studioCatalog!=='ui';
 document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===next)));
 $('view-label').textContent={overview:'전체 경기장',third:'3인칭 둘러보기',first:'1인칭 둘러보기',studio:'제작 에셋'}[next];
 $('view-subtitle').textContent=next==='studio'?'모델과 연출을 직접 확인합니다.':'220 × 220m / 하역장·목재 작업장·우물 마을 · 큰길과 숲길';
 $('walk-help').textContent=controls.enabled?'드래그로 회전 · 휠로 확대':'WASD 이동 · 드래그 시선 · V 시점 · M 전체 · Esc 정지';
 if(next==='overview'&&frame)frameOverview();if(next==='studio'&&frame)setCatalog($('catalog').value);
 roamer.avatar.root.visible=next==='third';roamer.weapon.visible=false;roamer.pack.visible=false;viewRig.visible=false;
 $('map-caption').textContent=next==='studio'?'제작 스튜디오':next==='overview'?'전체 배치':'내 위치';document.querySelector('.mini-map').style.display=next==='studio'?'none':'';
 if(next==='third'||next==='first'){cameraWalk();canvas.focus();}
}
function jumpToSpawn(id){const spawn=world.layout.spawns.find(s=>s.id===id);const [x,z]=spawn.positionXZ;roamer.avatar.root.position.set(x,world.heights.heightAt(x,z),z);yaw=Math.atan2(-x,z);pitch=-.16;heldCategory=null;stopMotion();setMode('third');$('view-label').textContent=`시작 구역 ${id}`;message('빈손 출발 · 첫 총은 접선 방향 5m 위치에 있습니다.');}
function blocked(x,z){return battlePositionBlocked(x,z);}
function movePlayer(dt){
 const position=roamer.avatar.root.position;let x=Number(keys.has('KeyD')||keys.has('ArrowRight'))-Number(keys.has('KeyA')||keys.has('ArrowLeft')),z=Number(keys.has('KeyW')||keys.has('ArrowUp'))-Number(keys.has('KeyS')||keys.has('ArrowDown'));const length=Math.hypot(x,z);moving=length>0;
 if(moving){if(activeMotion==='heal')stopMotion('이동으로 회복 미리보기를 취소했습니다.');x/=length;z/=length;const dx=(x*Math.cos(yaw)+z*Math.sin(yaw))*5.2*dt,dz=(x*Math.sin(yaw)-z*Math.cos(yaw))*5.2*dt;const nx=THREE.MathUtils.clamp(position.x+dx,-109.5,109.5);if(!blocked(nx,position.z))position.x=nx;const nz=THREE.MathUtils.clamp(position.z+dz,-109.5,109.5);if(!blocked(position.x,nz))position.z=nz;position.y=world.heights.heightAt(position.x,position.z);}
}
function cameraWalk(){
 const position=roamer.avatar.root.position,forward=new THREE.Vector3(Math.sin(yaw),0,-Math.cos(yaw)),target=position.clone().add(new THREE.Vector3(0,1.20,0));
 if(mode==='first'){camera.fov=72;camera.position.copy(position).add(new THREE.Vector3(0,1.43,0));camera.rotation.set(pitch,-yaw,0,'YXZ');roamer.avatar.root.visible=false;}
 else{
  camera.fov=58;const desired=target.clone().addScaledVector(forward,-distance*Math.cos(pitch));desired.y+=.6-distance*Math.sin(pitch);desired.x=THREE.MathUtils.clamp(desired.x,-109.7,109.7);desired.z=THREE.MathUtils.clamp(desired.z,-109.7,109.7);
  let hit=1;for(const obstacle of obstaclesAlong(target,desired))hit=Math.min(hit,obstacleHit(target,desired,obstacle,.18));if(hit<1)desired.lerpVectors(target,desired,Math.max(0,hit-.02));desired.y=Math.max(desired.y,world.heights.heightAt(desired.x,desired.z)+.25);camera.position.copy(desired);camera.lookAt(target);roamer.avatar.root.visible=camera.position.distanceTo(target)>1;
 }camera.updateProjectionMatrix();
}

function currentClipName(base,category){return ['fire','reload'].includes(base)?base+'_'+category:base;}
function stopMotion(notice){activeMotion=null;cancelAt=0;effects?.cancel('heal');audio?.stop('reload');for(const actor of [roamer,...actors].filter(Boolean)){resetPresentationPose(actor.avatar);actor.avatar.root.visible=actor===roamer?mode==='third':mode==='studio'&&studioCatalog==='poses';actor.pack.visible=false;actor.weapon.visible=actor===roamer?!!heldCategory&&mode==='third':mode==='studio'&&studioCatalog==='poses';}$('motion-status').textContent=notice||'모션 정지 · 소품과 효과 정리';}
function playMotion(base=$('clip').value){
 if(!ready)return;stopMotion();if(mode!=='studio'&&mode!=='third'&&mode!=='first')setMode('third');heldCategory=$('category').value;activeMotion=base;motionStarted=performance.now();cancelAt=0;
 const clip=clips[currentClipName(base,heldCategory)];motionDuration=base==='idle'?Infinity:mode==='studio'&&studioCatalog==='poses'&&['fire','reload'].includes(base)?Math.max(...actors.map(a=>clips[currentClipName(base,a.category)].duration)):clip?.duration||.3;$('motion-status').textContent=`${$('clip').selectedOptions[0]?.textContent||base} 미리보기 · ${Number.isFinite(motionDuration)?motionDuration+'초':'기본 자세'}`;
 if(base==='fire'){audio.fire(heldCategory);emitEffect('shot',false);}
 if(base==='reload'){for(const cue of reloadCues[heldCategory].cues)audio.play(`stems/reload_${heldCategory}_${cue.id}`,{tag:'reload',delay:cue.start});}
 if(base==='heal'){effects.spawn('heal_loop',actorPoint(),{size:.22,tag:'heal',loop:true,duration:3000,follow:()=>actorPoint()});}
 if(base==='eliminate'){effects.spawn('eliminate_puff',actorPoint(-.7),{size:1,tag:'eliminate',ground:false});audio.play('eliminate');}
}
function actorPoint(offset=0){return mode==='studio'?new THREE.Vector3(0,1+offset,.35):roamer.avatar.root.position.clone().add(new THREE.Vector3(0,1+offset,0));}
function visualMuzzle(){const category=$('category').value,actor=mode==='studio'?actors.find(a=>a.category===category):roamer;updateActor(actor,0,performance.now()/1000,performance.now(),mode==='studio');camera.updateMatrixWorld(true);if(mode==='first'){viewWeapon.updateWorldMatrix(true,false);return world.guns[category].muzzle.clone().applyMatrix4(viewWeapon.matrixWorld);}actor.weapon.updateWorldMatrix(true,false);return world.guns[category].muzzle.clone().applyMatrix4(actor.weapon.matrixWorld);}
function updateActor(actor,dt,time,now,inStudio=false){
 resetPresentationPose(actor.avatar);const isRoamer=actor===roamer;actor.avatar.animate(dt,time,{moving:isRoamer&&moving&&mode!=='studio',yaw:inStudio?0:Math.PI-yaw});
 const category=inStudio?actor.category:$('category').value;const clip=activeMotion&&activeMotion!=='idle'?clips[currentClipName(activeMotion,category)]:null;const elapsed=(now-motionStarted)/1000;
 const armed=inStudio||!!heldCategory;const result=applyPresentationPose(actor.avatar,armed?poses.poses[category]:null,clip,Math.max(0,elapsed),{strength:$('reduced').checked?.3:1});
 actor.avatar.root.visible=!result.visualHidden&&(inStudio||mode==='third');actor.pack.visible=activeMotion==='heal'&&armed&&!result.visualHidden;actor.weapon.visible=armed&&!actor.pack.visible&&!result.visualHidden&&(inStudio||mode==='third');
 actor.avatar.root.updateMatrixWorld(true);actor.avatar.joints.handL.getWorldPosition(actor.weapon.position);actor.weapon.rotation.set(0,actor.avatar.root.rotation.y,0);
 if(actor.category!==category&&!inStudio){actor.weapon.geometry=world.guns[category].mesh.geometry;actor.weapon.material=world.guns[category].mesh.material;actor.category=category;}
 if(actor.pack.visible){actor.avatar.joints.handL.getWorldPosition(actor.pack.position);actor.pack.position.y-=.19;actor.pack.rotation.y=actor.avatar.root.rotation.y;}
 if(isRoamer){viewRig.visible=mode==='first'&&armed&&activeMotion!=='heal'&&!result.visualHidden;viewRig.position.set(.24+result.weaponPosition[0],-.26+result.weaponPosition[1],-.68+result.weaponPosition[2]);}
}
function emitEffect(kind,withSound=true){
 if(!ready)return;if(mode==='overview')setMode('third');if(mode==='studio'&&studioCatalog!=='poses'){$('catalog').value='poses';setCatalog('poses');}const position=actorPoint(),forward=new THREE.Vector3(Math.sin(yaw),0,-Math.cos(yaw));
 if(kind==='shot'){
  heldCategory=$('category').value;const muzzle=visualMuzzle();effects.spawn('muzzle_flash',muzzle,{size:({pistol:.10,rifle:.13,shotgun:.18})[$('category').value],duration:({pistol:40,rifle:50,shotgun:80})[$('category').value]});if(withSound)audio.fire($('category').value);message('총구 효과 미리보기 · 명중 판정 없음');
  const category=$('category').value,dir=mode==='studio'?new THREE.Vector3(0,0,1):forward;const count=category==='shotgun'?6:1;
  for(let i=0;i<count;i++){const d=dir.clone();if(count>1)d.applyAxisAngle(UP,(i-2.5)*.016);raycaster.set(muzzle,d);raycaster.far=12;const surface=mode==='studio'?null:raycaster.intersectObjects(world.coverMeshes,false)[0];effects.tracer(muzzle.clone(),d,{speed:world.layout.categories[category].speed,maxDistance:mode==='studio'?3.5:Math.min(12,surface?Math.max(.015,surface.distance-.015):12),width:({pistol:.025,rifle:.02,shotgun:.018})[category],length:({pistol:.6,rifle:.9,shotgun:.35})[category]});}
 }else if(kind==='impact'){
  const p=position.addScaledVector(mode==='studio'?new THREE.Vector3(0,0,1):forward,1.8);p.y=mode==='studio'?.025:world.heights.heightAt(p.x,p.z)+.025;effects.spawn('impact_environment',p,{size:.55,ground:true});message('표면 명중 효과 미리보기');
 }else if(kind==='hit'){effects.spawn('impact_character',position,{size:.45});hitUntil=performance.now()+120;audio.play('hit_confirm');message('서버 명중 확인 UI의 수동 미리보기');}
 else if(kind==='collect'){position.y=mode==='studio'?.035:world.heights.heightAt(position.x,position.z)+.035;effects.spawn('loot_collect',position,{size:.6,ground:true});audio.play('pickup_ammo');message('획득 효과 미리보기');}
 else if(kind==='upgrade'){effects.spawn('upgrade_apply',position,{size:.45});message('강화 적용 효과 미리보기');}
 else if(kind==='hurt'){hurtUntil=performance.now()+180;audio.play('player_hurt');message('무방향 피격 테두리 미리보기');}
}

function updateZone(){if(!ready)return;const elapsed=Number($('zone-time').value),rules=world.layout.zoneRules;const phase=rules.find(p=>elapsed>=p.start&&elapsed<p.end)||rules.at(-1),progress=THREE.MathUtils.clamp((elapsed-phase.start)/(phase.end-phase.start),0,1),radius=THREE.MathUtils.lerp(phase.from,phase.to,progress);zones.update(radius,phase.to<radius?phase.to:rules[Math.min(rules.indexOf(phase)+1,rules.length-1)]?.to||0);$('zone-output').textContent=elapsed+'초';}
function updateSupply(){if(mode!=='studio'){setMode('overview',false);frameOverview(12,[0,8]);$('view-label').textContent='중앙 보급 구역';}const state=$('supply-state').value;world.supply.visible=state==='closed'||state==='open';for(const model of [world.supply,...studioObjects.children.filter(o=>o.userData.assetKind==='supply')]){const hinge=model.getObjectByName('HINGE-supply-lid');if(hinge)hinge.rotation.x=state==='open'?-1.45:0;}effects.cancel('supply');if(state==='warning'){effects.spawn('supply_beacon',new THREE.Vector3(0,world.layout.supply.y+.05,8),{size:1.2,ground:true,loop:true,duration:86400000,tag:'supply'});beaconAt=performance.now();}else if(state!=='none'){effects.spawn('supply_beacon',new THREE.Vector3(0,world.layout.supply.y+.05,8),{size:1.0,ground:true,tag:'supply'});}message('보급 상태 미리보기 · 실제 생성 시간과 별도');}

function drawMinimap(){
 const target=$('minimap'),ctx=target.getContext('2d'),w=target.width,scale=w/220,px=x=>(x+110)*scale,pz=z=>(z+110)*scale;
 ctx.fillStyle='#aaa68f';ctx.fillRect(0,0,w,w);ctx.strokeStyle='#e0d5bc';ctx.lineWidth=3;
 for(let row=0;row<world.field.grid;row+=6)for(let col=0;col<world.field.grid;col+=6){const i=row*world.field.grid+col;if(world.field.road[i]>.45){ctx.fillStyle='#d6ccad';ctx.fillRect(col/(world.field.grid-1)*w,row/(world.field.grid-1)*w,3.3,3.3);}}
 ctx.strokeStyle='#293640';ctx.lineWidth=2;ctx.strokeRect(1,1,w-2,w-2);ctx.fillStyle='#46534f';for(const c of world.layout.covers)ctx.fillRect(px(c.x-c.width/2),pz(c.z-c.depth/2),c.width*scale,c.depth*scale);
 for(const p of world.layout.environment?.placements||[]){ctx.fillStyle=p.category==='building'?'#7c6050':p.category==='tree'?'#526346':'#6d7067';if(p.category==='building'){const poi=world.layout.environment.pois.find(q=>q.id===p.id);ctx.fillRect(px(p.x-poi.width/2),pz(p.z-poi.depth/2),poi.width*scale,poi.depth*scale);}else{ctx.beginPath();ctx.arc(px(p.x),pz(p.z),p.category==='tree'?2.3:1.5,0,Math.PI*2);ctx.fill();}}
 if($('zones').checked){const elapsed=Number($('zone-time').value),phase=world.layout.zoneRules.find(p=>elapsed>=p.start&&elapsed<p.end)||world.layout.zoneRules.at(-1);const r=THREE.MathUtils.lerp(phase.from,phase.to,THREE.MathUtils.clamp((elapsed-phase.start)/(phase.end-phase.start),0,1));ctx.strokeStyle='#427b85';ctx.lineWidth=2;ctx.beginPath();ctx.arc(w/2,w/2,r*scale,0,Math.PI*2);ctx.stroke();ctx.setLineDash([4,3]);ctx.strokeStyle='#f6ebd7';ctx.beginPath();ctx.arc(w/2,w/2,phase.to*scale,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);}
 ctx.font='bold 12px monospace';ctx.textAlign='center';ctx.textBaseline='middle';for(const spawn of world.layout.spawns){const [x,z]=spawn.positionXZ;ctx.fillStyle='#f6ebd7';ctx.beginPath();ctx.arc(px(x),pz(z),9,0,Math.PI*2);ctx.fill();ctx.fillStyle='#293640';ctx.fillText(spawn.id,px(x),pz(z));}
 ctx.strokeStyle='#293640';ctx.fillStyle='#e6b85c';ctx.fillRect(px(0)-4,pz(8)-4,8,8);ctx.strokeRect(px(0)-4,pz(8)-4,8,8);
 if(mode==='third'||mode==='first'){const p=roamer.avatar.root.position;ctx.save();ctx.translate(px(p.x),pz(p.z));ctx.rotate(yaw);ctx.fillStyle='#fff9eb';ctx.strokeStyle='#293640';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(0,-8);ctx.lineTo(5,5);ctx.lineTo(0,2);ctx.lineTo(-5,5);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();}
}

function bind(){
 const board=$('graphics-board');const title=document.createElement('h2');title.textContent='UI와 바닥 표식 도안';board.append(title);
 const grid=document.createElement('div');grid.className='glyph-grid';board.append(grid);
 const glyphs=[['category_pistol','권총'],['category_rifle','라이플'],['category_shotgun','샷건'],['item_ammo_pistol','권총 탄약'],['item_ammo_rifle','라이플 탄약'],['item_ammo_shotgun','샷건 탄약'],['item_heal','회복 팩'],['item_upgrade','강화 칩'],['item_supply','보급 상자'],['participant_human','사람'],['participant_bot','BOT'],['bot_patch','BOT 패치'],['map_self_direction','내 방향'],['map_supply','보급 위치'],['zone_warning','원 경고'],['camera_first','1인칭'],['camera_third','3인칭'],['state_selected','선택됨'],['zone_next_pattern','다음 원']];
 for(const [name,label]of glyphs){const figure=document.createElement('figure');const row=document.createElement('div');row.className='glyph-sizes';for(const size of [24,32,48]){const img=document.createElement('img');img.src=ASSET_BASE+`ui/${name}_${size}.png`;img.width=img.height=size;img.alt=label+' '+size+'픽셀';row.append(img);}const caption=document.createElement('figcaption');caption.textContent=label;figure.append(row,caption);grid.append(figure);}
 document.querySelectorAll('[data-mode]').forEach(button=>button.addEventListener('click',()=>setMode(button.dataset.mode)));
 $('central').onclick=()=>{setMode('overview',false);frameOverview(78,[0,0]);$('view-label').textContent='중앙 야적장';};
 for(const spawn of world.layout.spawns){const button=document.createElement('button');button.textContent=String(spawn.id).padStart(2,'0');button.setAttribute('aria-label',`시작 구역 ${spawn.id}로 이동`);button.onclick=()=>jumpToSpawn(spawn.id);$('spawns').append(button);}
 for(const poi of world.layout.environment?.districts||world.layout.environment?.pois||[]){const button=document.createElement('button');button.textContent=poi.label;button.onclick=()=>{const [x,z]=poi.reviewXZ;roamer.avatar.root.position.set(x,world.heights.heightAt(x,z),z);yaw=Math.atan2(poi.x-x,z-poi.z);pitch=-.08;heldCategory=null;setMode('third');$('view-label').textContent=poi.label;};$('poi-jumps').append(button);}
 $('colliders').onchange=()=>{world.colliders.visible=$('colliders').checked;};
 $('zones').onchange=()=>{zones.root.visible=$('zones').checked&&mode!=='studio';$('zone-time').disabled=!$('zones').checked;updateZone();};$('zone-time').oninput=updateZone;
 $('supply-state').onchange=updateSupply;
 $('reduced').onchange=()=>{effects.reduced=$('reduced').checked;zones.reduced($('reduced').checked);};$('gray').onchange=()=>{canvas.style.filter=$('gray').checked?'grayscale(1)':'';board.style.filter=canvas.style.filter;};
 $('catalog').onchange=()=>setCatalog($('catalog').value);
 $('category').onchange=()=>{roamer.category=$('category').value;roamer.weapon.geometry=world.guns[roamer.category].mesh.geometry;roamer.weapon.material=world.guns[roamer.category].mesh.material;refreshViewWeapon();stopMotion();};
 $('avatar-type').onchange=()=>{rebuildActors();if(mode==='studio')setCatalog(studioCatalog);};
 $('play-motion').onclick=()=>{if(mode==='studio'&&studioCatalog!=='poses'){studioCatalog='poses';$('catalog').value='poses';setCatalog('poses');}playMotion();};$('stop-motion').onclick=()=>stopMotion();
 $('cancel-heal').onclick=()=>{if(mode==='overview')setMode('third');if(mode==='studio'&&studioCatalog!=='poses'){$('catalog').value='poses';setCatalog('poses');}$('clip').value='heal';playMotion('heal');cancelAt=performance.now()+1500;};
 document.querySelectorAll('[data-effect]').forEach(button=>button.onclick=()=>emitEffect(button.dataset.effect));
 $('sound-toggle').onclick=guarded(async()=>{if(audio.enabled)audio.mute();else await audio.enable();$('sound-toggle').textContent=audio.enabled?'소리 켜짐':'소리 꺼짐';$('sound-toggle').setAttribute('aria-pressed',String(audio.enabled));});
 for(const sound of audio.manifest.sounds.filter(s=>!s.id.includes('/'))){const option=document.createElement('option');option.value=sound.id;option.textContent=sound.id.replace('fire_pistol','권총 총성').replace('fire_rifle','라이플 총성').replace('fire_shotgun','샷건 총성').replace('reload_pistol','권총 장전').replace('reload_rifle','라이플 장전').replace('reload_shotgun','샷건 장전').replace('footstep_yard','마당 발소리');$('sound-choice').append(option);}
 $('play-sound').onclick=guarded(async()=>{if(!audio.enabled){await audio.enable();$('sound-toggle').textContent='소리 켜짐';$('sound-toggle').setAttribute('aria-pressed','true');}await audio.play($('sound-choice').value);message('선택한 효과음 재생');});
 $('tools').onclick=()=>{const open=document.body.classList.toggle('tools-open');$('tools').setAttribute('aria-expanded',String(open));};
 canvas.addEventListener('pointerdown',event=>{canvas.focus();if(!controls.enabled){drag={x:event.clientX,y:event.clientY,id:event.pointerId};canvas.setPointerCapture(event.pointerId);}});
 canvas.addEventListener('pointermove',event=>{if(drag){yaw+=(event.clientX-drag.x)*.004;pitch=THREE.MathUtils.clamp(pitch-(event.clientY-drag.y)*.004,-.65,.65);drag.x=event.clientX;drag.y=event.clientY;}});
 const release=()=>{drag=null;};canvas.addEventListener('pointerup',release);canvas.addEventListener('pointercancel',release);
 canvas.addEventListener('wheel',event=>{if(mode==='third'){event.preventDefault();distance=THREE.MathUtils.clamp(distance+event.deltaY*.003,2,8);}},{passive:false});
 addEventListener('keydown',event=>{if(event.target!==canvas)return;if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.code)){event.preventDefault();keys.add(event.code);}if(event.repeat)return;if(event.code==='KeyV')setMode(mode==='first'?'third':'first');if(event.code==='KeyM')setMode('overview');if(event.code==='Escape'){keys.clear();stopMotion();canvas.blur();}});
 addEventListener('keyup',event=>keys.delete(event.code));addEventListener('blur',()=>{keys.clear();drag=null;audio.stop();});document.addEventListener('visibilitychange',()=>{if(document.hidden){keys.clear();drag=null;audio.stop();effects.cancel();}});
 canvas.addEventListener('contextmenu',event=>{if(!controls.enabled)event.preventDefault();});
}

async function start(){
 world=await createWorld(renderer,text=>{$('loading-message').textContent=text;});scene.add(world.group);$('loading-message').textContent='모션·효과·소리 연결 중…';
 const [poseData,animationManifest,audioManifest,cues,fx,zone]=await Promise.all([readAsset('exports/poses_armed.json'),readAsset('exports/animation_manifest.json'),readAsset('audio/manifest.json'),readAsset('audio/reload_cues.json'),loadEffects(scene),createZones(world.heights.heightAt)]);
 poses=poseData;reloadCues=cues;audio=new ReviewAudio(audioManifest);effects=fx;zones=zone;scene.add(zones.root);clips={};await Promise.all(Object.entries(animationManifest.clips).map(async([name,file])=>{clips[name]=await readAsset(file);}));
 rebuildActors();ready=true;bind();setMode('overview');$('loading').hidden=true;$('loading').style.display='none';const count=world.layout.environment?.counts;$('asset-status').textContent=count?`건물 ${count.building}동 · 나무 ${count.tree} · 바위 ${count.rock} · 담 ${count.wall}`:`P0 ${world.manifest.authoredGroups}묶음 · 엄폐 ${world.layout.covers.length}개`;
 $('viewport').dataset.ready='true';document.title='그림 총 · 전체 맵 검토 준비 완료';
}

function tick(now){
 const dt=Math.min(.05,Math.max(0,(now-last)/1000));last=now;
 if(ready){
  world.updateEnvironment(camera);
  if(mode==='third'||mode==='first'){movePlayer(dt);cameraWalk();shadowTarget();}else{moving=false;controls.update();}
  updateActor(roamer,dt,now/1000,now,false);if(mode==='studio'&&studioCatalog==='poses')for(const actor of actors)updateActor(actor,dt,now/1000,now,true);
  if(mode==='overview'||mode==='studio'){roamer.avatar.root.visible=false;roamer.weapon.visible=false;roamer.pack.visible=false;viewRig.visible=false;}
  if(cancelAt&&now>=cancelAt)stopMotion('회복 취소 완료 · 소품과 루프 즉시 정리');
  else if(activeMotion&&Number.isFinite(motionDuration)&&(now-motionStarted)/1000>motionDuration){const completed=activeMotion;stopMotion('모션 끝 · 서버 상태를 변경하지 않았습니다.');if(completed==='heal')effects.spawn('heal_complete',actorPoint(),{size:.5});}
  if(moving&&now-footAt>360){footAt=now;audio.play(`footstep_yard_0${Math.floor(now/360)%4+1}`);}
  effects.update(now,camera);zones.tick(now/1000);$('ui-hit').style.opacity=now<hitUntil?'1':'0';$('ui-damage').style.opacity=now<hurtUntil&&!$('reduced').checked?'.18':'0';if(now>messageUntil)$('message').classList.remove('visible');
  if(now-lastMini>120){lastMini=now;drawMinimap();$('activity').textContent=`효과 ${effects.active.length+effects.tracers.length} · 소리 ${audio.voices.size}`;if(mode==='third'||mode==='first'){const p=roamer.avatar.root.position;$('view-subtitle').textContent=`검토 좌표 X ${p.x.toFixed(1)} / Z ${p.z.toFixed(1)} · 지면 ${p.y.toFixed(2)}m`;}}
 }
 daylight.render(renderer,camera);frameCount++;
 if(ready&&now-frameAt>1000){const fps=Math.round(frameCount*1000/Math.max(1,now-frameAt));frameCount=0;frameAt=now;$('performance').textContent=`${fps}fps · ${renderer.info.render.calls} draws · ${renderer.info.render.triangles.toLocaleString()} triangles`;}
}
renderer.setAnimationLoop(tick);
start().catch(error=>{console.error(error);$('loading-message').textContent='준비하지 못했습니다: '+error.message;$('loading').querySelector('strong').textContent='파일을 확인해 주세요';$('loading').querySelector('.loading-mark').style.display='none';});
