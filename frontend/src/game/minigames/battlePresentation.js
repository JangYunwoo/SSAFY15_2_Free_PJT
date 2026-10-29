import * as THREE from 'three';
import {createWorld,readAsset,ASSET_BASE} from '../../review/world.js';
import {loadEffects,createZones,ReviewAudio} from '../../review/effects.js';
import {capturePresentationRig,resetPresentationPose,applyPresentationPose,applyPresentationFlinch,applyPresentationStance,trackPresentationJoints} from './battlePresentationMotion.js';
import {battleHeight,setBattleTerrain} from './battleTerrain.js';
import {BATTLE_RULES as RULES} from './battleModel.js';
import {Avatar,npcLook} from '../character.js';
import {buildDrawnBlaster} from './drawnBlaster.js';
import {loadBattleRifle,cloneBattleRifle,disposeBattleRifle} from './battleRifle.js';
import {BattleCombatFeedback} from './battleCombatFeedback.js';
import {loadBattleSidearm,cloneBattleSidearm} from './battleSidearms.js';
import {BATTLE_FIRE_FEEL,sampleWeaponKick} from './battleWeaponFeel.js';
import {BattleSoundStream} from './battleSpatialAudio.js';
import {ViewmodelArm} from './battleViewmodelMotion.js';
import {reloadHandContact} from './battleReloadAnimation.js';
import {BattleWeaponAudio,WEAPON_SOUND_IDS} from './battleWeaponAudio.js';
import {battleTrainingInfiniteAmmo} from './battleTrainingOptions.js';
import {prepareBattleGraphics} from './battleGraphicsWarmup.js';

const point=p=>new THREE.Vector3(p.x,battleHeight(p.x,p.z)+.9,p.z);
export class BattlePresentation{
 constructor(game){this.game=game;this.combat=new BattleCombatFeedback(game.scene);this.states=new Map();this.corpses=[];this.lastEffect=0;this.lastSound=0;this.lastRoom=null;this.lastPhase=null;this.supplyCount=0;this.sound=false;this.reduced=false;this.hitUntil=0;this.footAt=0;this.disposed=false;}
 async load(progress){
  const [world,poses,manifest,sounds,cues,proneMotion]=await Promise.all([createWorld(null,progress,{populateLoot:false}),readAsset('exports/poses_armed.json'),readAsset('exports/animation_manifest.json'),readAsset('audio/manifest.json'),readAsset('audio/reload_cues.json'),readAsset('exports/resident_prone.json')]);
  this.world=world;
  const defaults=await Promise.all(['pistol','rifle','shotgun'].map(async category=>[category,await (category==='rifle'?loadBattleRifle():loadBattleSidearm(category)).catch(error=>{console.warn('기본 '+category+' 모델을 불러오지 못해 그림 외형을 사용합니다.',error);return null;})]));
  this.defaultWeapons=Object.fromEntries(defaults);this.rifle=this.defaultWeapons.rifle;
  if(world.field.physicsVersion!==RULES.map.terrain.version)throw new Error('지형 파일 버전이 다릅니다. 새로고침해 주세요.');
  setBattleTerrain(world.field);this.poses=poses;this.proneMotion=proneMotion;this.cues=cues;this.audio=new ReviewAudio(sounds);this.weaponAudio=new BattleWeaponAudio(this.audio);this.spatialAudio=new BattleSoundStream(this.audio);this.clips={};
  const [fx,zones]=await Promise.all([loadEffects(this.game.scene),createZones(battleHeight),...Object.entries(manifest.clips).map(async([id,file])=>{this.clips[id]=await readAsset(file);})]);
  this.fx=fx;this.zones=zones;
  this.reduced=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;fx.reduced=this.reduced;zones.reduced(this.reduced);this.combat.reduced=this.reduced;
  this.bulletGeometry=new THREE.PlaneGeometry(1,1);this.bulletMaterial=new THREE.MeshBasicMaterial({map:fx.definitions.bullet_streak.texture,transparent:true,depthWrite:false,side:THREE.DoubleSide,toneMapped:false});
  if(this.disposed){this.dispose();return;}
  progress('그래픽과 총을 미리 준비하는 중…');
  this.graphicsWarmup=await prepareBattleGraphics(this.game.ctx?.renderer,this.game,world.group,this.defaultWeapons);
  if(this.disposed){this.dispose();return;}
  this.game.scene.add(world.group,zones.root);this.ready=true;progress('새 지형과 P0 에셋 준비 완료');
 }
 async enableSound(){if(!this.ready)return;try{await this.audio.enable();this.sound=true;await Promise.allSettled(WEAPON_SOUND_IDS.map(id=>this.audio.buffer(id)));}catch{this.sound=false;}}
 setQuality(profile={}){const key=(profile.scatter??1)+':'+(profile.effects??1)+':'+(profile.terrain??1);if(this.qualityKey===key)return;this.combat.setBudget(profile.effects??1);if(!this.world||!this.fx)return;this.qualityKey=key;this.world.setQuality(profile);this.fx.setBudget(profile.effects??1);}
 play(id,options){this.audio?.play(id,options).catch(()=>{});}
 connectionChanged(status){if(status==='online')return;this.weaponAudio?.stop();this.spatialAudio?.suspend();this.audio?.stop();this.heardCue=null;}
 clear(){this.spatialAudio?.clear();this.weaponAudio?.stop();this.fx?.cancel();this.combat.clear();this.lastTick=null;this.hitUntil=0;this.game.hitUntil=0;this.damageFrom=null;this.audio?.stop();if(this.game.avatar)resetPresentationPose(this.game.avatar,true);if(this.game.firstPack)this.game.firstPack.visible=false;for(const c of this.corpses){c.avatar.dispose();c.avatar.root.removeFromParent();}this.corpses=[];this.states.clear();this.lastEffect=0;this.lastSound=0;this.lastRoom=null;this.lastPhase=null;this.supplyCount=0;this.warning=false;this.beaconAt=0;this.countTick=null;this.zoneWarning=null;if(this.world)this.world.supply.visible=false;if(this.zones)this.zones.root.visible=false;}
 defaultWeapon(category){return this.defaultWeapons?.[category]||(category==='rifle'?this.rifle:null);}
 createWeapon(art,category){const model=this.defaultWeapon(category);return model&&art===this.world?.arts[category]?(category==='rifle'?cloneBattleRifle(model):cloneBattleSidearm(model)):buildDrawnBlaster(art);}
 weaponPose(p){const state=this.state(p),now=performance.now(),fireAge=(now-(state.shotAt??-Infinity))/1000,missing=(RULES.categories[p.weapon?.category]?.magazine||1)-(p.weapon?.magazine||0),reserve=battleTrainingInfiniteAmmo(this.game?.training)?missing:p.ammo?.[p.weapon?.category]??missing;return {reload:p.reloadMs&&state.duration?Math.max(0,Math.min(1,1-p.reloadMs/1000/state.duration)):0,reloadRounds:Math.max(1,Math.min(missing,reserve)),fireAge,kick:sampleWeaponKick(p.weapon?.category,fireAge),strength:this.reduced?.25:1};}
 followReloadHand(avatar,weapon,motion,side='L'){
  if(!motion?.reloadPose?.active||motion.reloadPose.contact<=0||!motion.reloadContact||!avatar?.joints['elbow'+side])return;
  avatar.root.updateMatrixWorld(true);
  const armFor=which=>{
   const j=avatar.joints,upper=j['arm'+which],lower=j['elbow'+which],hand=j['hand'+which],key='_reloadArm'+which;
   const arm=avatar[key]??=new ViewmodelArm(upper,lower,hand,hand);
   [upper,lower,hand].forEach((bone,i)=>arm.rest[i].copy(bone.quaternion));
   arm.grip??=new THREE.Vector3();arm.pole??=new THREE.Vector3();arm.orientation??=new THREE.Quaternion();arm.contact??=new THREE.Vector3();arm.move??=new THREE.Vector3();
   avatar.root.localToWorld(arm.pole.set(which==='L'?-7:7,6,1));hand.getWorldQuaternion(arm.orientation);return arm;
  };
  const arm=armFor(side),firing=armFor(side==='L'?'R':'L'),blend=motion.reloadPose.contact;
  reloadHandContact(motion.reloadPose,motion.reloadContact,motion.reloadChargeContact,weapon.mesh.userData.weaponCategory||'rifle',arm.contact);
  // The resident's arms are shorter than the dedicated first-person arms. Bring
  // the whole weapon into both reach spheres instead of stretching either arm.
  const project=(chain,point)=>{
   chain.upper.getWorldPosition(chain.a);chain.to.subVectors(point,chain.a);const distance=chain.to.length(),reach=chain.lengthA+chain.lengthB-.00002;
   if(distance>reach){weapon.mesh.getWorldPosition(chain.move);chain.move.addScaledVector(chain.to,-(distance-reach)/distance*blend);weapon.mesh.parent.worldToLocal(weapon.mesh.position.copy(chain.move));weapon.mesh.updateWorldMatrix(false,true);}
  };
  for(let i=0;i<12;i++){
   weapon.mesh.localToWorld(arm.grip.copy(arm.contact));project(arm,arm.grip);
   weapon.mesh.getWorldPosition(firing.grip);project(firing,firing.grip);
  }
  weapon.mesh.getWorldPosition(firing.grip);firing.solve(firing.grip,firing.pole,firing.orientation);
  weapon.mesh.localToWorld(arm.grip.copy(arm.contact));arm.wrist.getWorldPosition(arm.a);arm.grip.lerpVectors(arm.a,arm.grip,blend);arm.solve(arm.grip,arm.pole,arm.orientation);
  trackPresentationJoints(avatar,['armL','elbowL','handL','armR','elbowR','handR']);
 }
 state(p){let state=this.states.get(p.id);if(!state){state={gun:null,reload:false,heal:false,clip:null,started:0,duration:0};this.states.set(p.id,state);}return state;}
 motion(p,id,duration){const state=this.state(p);state.clip=id;state.started=performance.now();state.duration=duration??this.clips[id]?.duration??.3;}
 consume(room,me){
  if(!this.ready)return;
  if(this.lastRoom!==room.id){this.clear();this.lastRoom=room.id;this.heardCue=null;}
  const now=performance.now();
  this.heardCue=this.spatialAudio.consume(room,this.game.yaw||0,now);this.lastSound=this.spatialAudio.lastId;
  let damageFrom=null;
  if(room.phase==='countdown'){const n=Math.ceil(room.countdown);if(n!==this.countTick){this.countTick=n;this.play('count_tick');}}
  if(room.zone[2]>0&&room.zone[2]<=10){const key=room.nextZone?`${room.nextZone.radius}:${room.nextZone.x}:${room.nextZone.z}`:room.zone[0].toFixed(0);if(this.zoneWarning!==key){this.zoneWarning=key;this.play('zone_warning');}}
  if(this.lastPhase!==room.phase){
   if(room.phase==='playing')this.play('match_start');
   if(room.phase==='finished'){this.weaponAudio.stop();this.audio.stop('reload');this.play(me.alive?'result_win':'result_lose');}
   this.lastPhase=room.phase;
  }
  for(const p of room.players){if(!p.visible&&p.id!==room.you)continue;const state=this.state(p),gun=p.weapon;
   if(state.gun!==gun?.id){state.shotAt=-Infinity;if(state.gun||gun)this.motion(p,!gun?'equip_drop':state.gun?'equip_swap':'equip_pickup');if(p.id===me.id){this.weaponAudio.stop();this.audio.stop('reload');if(gun)this.play('weapon_swap');}state.gun=gun?.id;}
   if(p.reloadMs>0&&!state.reload){const duration=RULES.categories[gun?.category]?.reload*(1-.1*(gun?.mods?.reload||0));this.motion(p,'reload_'+gun?.category,duration);if(p.id===me.id&&gun){this.weaponAudio.stop();this.audio.stop('reload');this.play('reload_weapon',{tag:'reload'});}}
   if(!p.reloadMs&&state.reload&&p.id===me.id)this.audio.stop('reload');state.reload=p.reloadMs>0;
   if(p.healMs>0&&!state.heal){this.motion(p,'heal',3);if(p.id===me.id)this.fx.spawn('heal_loop',point(p),{tag:'heal',loop:true,duration:3000,size:.22,follow:()=>point(this.game.me)});}
   if(!p.healMs&&state.heal){if(state.clip==='heal')state.clip=null;if(p.id===me.id)this.fx.cancel('heal');}state.heal=p.healMs>0;
   if(!p.alive){if(state.heal)this.fx.cancel('heal');state.heal=false;state.reload=false;if(p.id===me.id){this.weaponAudio.stop();this.audio.stop('reload');}}
  }
  for(const e of room.effects||[]){if(e.id<=this.lastEffect)continue;this.lastEffect=e.id;const pos=new THREE.Vector3(e.x,e.y,e.z),own=e.actor===room.you,actor=room.players.find(p=>p.id===e.actor);
   if(e.type==='shot'){
    if(actor){const state=this.state(actor),reset=(RULES.categories[e.category].burstReset||.5)*1000;state.burst=now-(state.shotAt??-Infinity)>reset?1:(state.burst||0)+1;this.motion(actor,'fire_'+e.category);state.shotAt=now;}
    const displayed=this.game.viewmodel?.visible&&e.actor===(room.observer||room.you);
    const weapon=own||displayed?this.game.weapon:this.game.opponents?.get(e.actor)?.weapon;
    if(weapon){weapon.mesh.updateWorldMatrix(true,false);if(displayed)this.game.viewmodel.worldPoint(weapon.muzzle,weapon,pos);else pos.copy(weapon.muzzle).applyMatrix4(weapon.mesh.matrixWorld);}
    const feel=BATTLE_FIRE_FEEL[e.category]||BATTLE_FIRE_FEEL.rifle;
    this.fx.spawn('muzzle_flash',pos,{size:feel.muzzleSize,duration:feel.flashMs+20});
    const ejection=weapon?.ejection?(displayed?this.game.viewmodel.worldPoint(weapon.ejection,weapon):weapon.ejection.clone().applyMatrix4(weapon.mesh.matrixWorld)):pos.clone().add(new THREE.Vector3(.08,-.05,0));
    this.combat.shot(pos,e.yaw??actor?.yaw??0,{own,category:e.category,ejection});
    const gain=own?1:Math.max(.03,1-Math.hypot(me.x-e.x,me.z-e.z)/75);
    if(own)this.weaponAudio.shot(e.category,{now,gain:feel.fireGain})?.catch(()=>{});else if(!Array.isArray(room.audio))this.play(`fire_${e.category}_01`,{tag:'remote-fire',gain});
   }else if(e.type==='impact'){
    const character=e.surface==='character';
    this.fx.spawn(character?'impact_character':'impact_environment',pos,{size:character?.22:.28,ground:!!e.ground});
    const category=e.category||actor?.weapon?.category;
    this.combat.impact(pos,{character,ground:!!e.ground,yaw:actor?.yaw||0,category});
    if(character&&e.target){const target=this.state({id:e.target});target.hitAt=now;target.hitRegion=e.hitRegion||e.region;target.hitStrength=category==='shotgun'?1.3:category==='pistol'?.85:1;}
    if(e.target===room.you&&actor)damageFrom={x:actor.x,z:actor.z};
   }
   else if(e.type==='eliminate'){this.fx.spawn('eliminate_puff',pos.clone().add(new THREE.Vector3(0,.45,0)),{size:.9});if(actor&&this.corpses.length<8){this.motion(actor,'eliminate');const avatar=new Avatar(actor.look||npcLook({}),{height:1.6});avatar.root.position.copy(pos);this.game.scene.add(avatar.root);this.corpses.push({avatar,p:{...actor,weapon:null,healMs:0},start:now});}if(own)this.play('eliminate');}
   else if(e.type==='supply')this.play('supply_spawn');
  }
  if((room.events||[]).some(e=>e.type==='hit')){this.hitUntil=now+120;this.play('hit_confirm');}
  for(const e of room.events||[]){
   if(e.type==='hurt'){this.damageFrom=damageFrom;this.fx.cancel('heal');this.combat.hurt();this.play('player_hurt');}
   if(e.type==='pickup'){this.fx.spawn('loot_collect',point(me).setY(battleHeight(me.x,me.z)+.04),{size:.6,ground:true});this.play('pickup_'+({gun:'gun',ammo:'ammo',heal:'heal',chip:'upgrade'}[e.text]||'ammo'));}
   if(e.type==='upgrade'){this.fx.spawn('upgrade_apply',point(me),{size:.45});this.play('pickup_upgrade');}
   if(e.type==='healComplete'){this.fx.cancel('heal');this.fx.spawn('heal_complete',point(me),{size:.5});this.play('pickup_heal');}
  }
  this.zones.root.visible=['countdown','playing','finished'].includes(room.phase);
  const center=room.zoneCenter||[0,0],next=room.nextZone;this.zones.update(room.zone[0],next?.radius||0,center,next?[next.x,next.z]:center);
  const warning=room.supplyIn>0&&room.supplyIn<=30,supply=room.supplyCount>0;
  this.world.supply.visible=supply;
  const hinge=this.world.supply.getObjectByName('HINGE-supply-lid');if(hinge)hinge.rotation.x=supply?-1.45:0;
  if((warning||supply)&&now-(this.beaconAt||0)>1200){this.beaconAt=now;this.fx.spawn('supply_beacon',new THREE.Vector3(0,battleHeight(0,8)+.04,8),{size:1.1,ground:true});}
  if(warning&&!this.warning){this.play('supply_warning');}this.warning=warning;
 }
 animate(avatar,p,dt,t,moving,{remote=false}={}){
  if(!this.ready||!avatar||!p)return null;
  if(!avatar._battleRig){capturePresentationRig(avatar);avatar._battleRig=true;}
  resetPresentationPose(avatar);avatar.animate(dt,t,{moving,run:p.sprinting,yaw:Math.PI-(p.yaw||0)});
  const state=this.state(p),clip=this.clips[state.clip],time=p.reloadMs>0&&state.clip?.startsWith('reload_')?Math.max(0,state.duration-p.reloadMs/1000):(performance.now()-state.started)/1000;
  if(clip&&time>state.duration)state.clip=null;
  const result=applyPresentationPose(avatar,p.weapon?this.poses.poses[p.weapon.category]:null,state.clip?clip:null,clip?time*clip.duration/state.duration:0,{remote,strength:this.reduced?.3:1});
  const hitAge=(performance.now()-(state.hitAt??-Infinity))/1000;
  if(hitAge>=0&&hitAge<.28){const flinch=Math.sin(hitAge/.28*Math.PI)*Math.exp(-hitAge*5)*(this.reduced?.25:1)*(state.hitStrength??1);applyPresentationFlinch(avatar,flinch);}
  applyPresentationStance(avatar,p,{dt,t,moving,motion:this.proneMotion,reduced:this.reduced,armedPose:p.weapon?this.poses.poses[p.weapon.category]:null,remote});return {...result,healing:p.healMs>0};
 }
 createLoot(item){
  let mesh;
  if(item.type==='gun'){
   mesh=new THREE.Group();const model=this.defaultWeapon(item.category),weapon=model?this.createWeapon(this.world.arts[item.category],item.category):null,gun=weapon?.mesh||this.world.guns[item.category].mesh.clone();if(weapon)mesh.userData.disposeBattleLoot=()=>weapon.dispose();gun.rotation.z=Math.PI/2;gun.updateMatrix();const box=new THREE.Box3().setFromObject(gun),span=Math.max(box.max.x-box.min.x,box.max.z-box.min.z),scale=.9/span;gun.scale.setScalar(scale);gun.position.y=-box.min.y*scale+.02;mesh.add(gun);
  }else mesh=(item.type==='ammo'?this.world.ammoVariants[item.category]:this.world.prototypes[item.type==='heal'?'heal':'chip']).clone(true);
  mesh.position.set(item.x,battleHeight(item.x,item.z)+.02,item.z);return mesh;
 }
 attachPack(actor,p){
  if(!actor.pack){actor.pack=this.world.prototypes.heal.clone(true);this.game.scene.add(actor.pack);}
  actor.pack.visible=p.healMs>0&&p.alive;
  if(actor.pack.visible){actor.avatar.root.updateMatrixWorld(true);actor.avatar.joints[actor.remote?'handR':'handL'].getWorldPosition(actor.pack.position);actor.pack.position.y-=.19;actor.pack.rotation.y=actor.avatar.root.rotation.y;}
 }
 tick(now,camera,moving,me){if(!this.ready)return;this.audio.setYaw(this.game.yaw||0);this.combat.update(this.lastTick==null?0:Math.min(.05,Math.max(0,(now-this.lastTick)/1000)),now);this.lastTick=now;this.world.updateEnvironment(camera);this.fx.update(now,camera);this.zones.tick(now/1000);for(const c of [...this.corpses]){if(now-c.start>620){c.avatar.dispose();c.avatar.root.removeFromParent();this.corpses=this.corpses.filter(v=>v!==c);}else{const result=this.animate(c.avatar,c.p,.016,now/1000,false);c.avatar.root.visible=!result?.visualHidden;}}if(moving&&me.alive&&now-this.footAt>(me.crouched?650:me.sprinting?280:400)){this.footAt=now;this.play(`footstep_yard_0${Math.floor(now/360)%4+1}`,{gain:me.crouched?.35:1});}}
 dispose(){
  this.disposed=true;this.clear();this.combat.dispose();for(const model of new Set([this.rifle,...Object.values(this.defaultWeapons||{})].filter(Boolean)))disposeBattleRifle(model);if(!this.world)return;
  this.audio?.mute();this.audio?.context?.close().catch(()=>{});
  const geometries=new Set(),materials=new Set(),textures=new Set();
  for(const root of [this.world.group,...Object.values(this.world.prototypes),...Object.values(this.world.ammoVariants),...Object.values(this.world.guns).map(g=>g.mesh),this.zones?.root].filter(Boolean))root.traverse(o=>{if(o.geometry)geometries.add(o.geometry);for(const m of [].concat(o.material||[])){materials.add(m);for(const value of Object.values(m))if(value?.isTexture)textures.add(value);for(const tex of m.userData.terrainMaps||[])textures.add(tex);}});
  for(const d of Object.values(this.fx?.definitions||{}))if(d.texture)textures.add(d.texture);
  for(const set of [textures,materials,geometries])for(const resource of set)resource.dispose();this.bulletMaterial?.dispose();this.bulletGeometry?.dispose();this.fx?.dispose();this.world.group.removeFromParent();this.zones?.root.removeFromParent();
 }
}
