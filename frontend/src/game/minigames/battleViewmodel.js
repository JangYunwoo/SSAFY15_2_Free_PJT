import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone as cloneSkeleton} from 'three/addons/utils/SkeletonUtils.js';
import {BATTLE_DAYLIGHT,renderBattleDaylight} from './battleLighting.js';
import {weaponViewProfile,viewmodelFingerRotation} from './battleViewmodelProfiles.js';
import {ViewmodelArm,dampViewmodel,viewmodelAimPosition,VIEWMODEL_TIMING} from './battleViewmodelMotion.js';
import {ITEMS} from '../../data/catalog.js';
import {ReloadAnimation,reloadHandContact} from './battleReloadAnimation.js';
import {ArmClearance} from './battleArmClearance.js';
import {BATTLE_FIRE_FEEL} from './battleWeaponFeel.js';

const ARMS_URL='/battle-assets/models/arms/resident-arms.glb';
const safeColor=(value,fallback)=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value:fallback;
const CLEARANCE_POLES=[[.85,-.9,-.1],[1.1,-.9,-.2],[.45,-1.3,0],[.9,-.5,.35],[.4,-1.1,.4],[1.3,-.3,0],[.2,-1.5,-.4],[.7,.1,.1]];

export class BattleViewmodel {
  constructor(game){
    this.game=game;this.scene=new THREE.Scene();this.camera=new THREE.PerspectiveCamera(70,game.camera.aspect,.01,8);
    this.scene.add(this.camera);this.camera.add(game.viewRig);this.rig=game.viewRig;
    this.fallbackHands=['firing-hand','support-hand'].map(name=>this.rig.getObjectByName(name));this.ads=0;this.near=0;this.visible=false;this.disposed=false;this.status='loading';
    this.root=new THREE.Group();this.root.position.set(0,-.27,-.38);this.root.scale.setScalar(.115);
    this.v=new THREE.Vector3();this.grip=new THREE.Vector3();this.pole=new THREE.Vector3();this.bestPole=new THREE.Vector3();this.q=new THREE.Quaternion();this.tilt=new THREE.Quaternion();this.cameraQ=new THREE.Quaternion();this.euler=new THREE.Euler();
    this.leftLocal=new THREE.Vector3();this.leftReturn=new THREE.Vector3();this.reloadContact=new THREE.Vector3();this.targets={l:new THREE.Vector3(),r:new THREE.Vector3()};this.contactErrors={l:0,r:0};this.clearanceHits={l:0,r:0};
    this.drawnReload=Object.fromEntries(['pistol','rifle','shotgun'].map(category=>[category,new ReloadAnimation(category)]));this.identity=new THREE.Quaternion();this.fingerBlend=new THREE.Quaternion();
    this.hemi=new THREE.HemisphereLight(BATTLE_DAYLIGHT.skyColor,BATTLE_DAYLIGHT.groundColor,BATTLE_DAYLIGHT.hemisphereIntensity);
    this.sun=new THREE.DirectionalLight(BATTLE_DAYLIGHT.sunColor,BATTLE_DAYLIGHT.sunIntensity);this.scene.add(this.hemi,this.sun,this.sun.target);
    this.sightMaterial=new THREE.MeshStandardMaterial({color:'#263a36',roughness:.7});
    this.sightGeometry=new THREE.BoxGeometry(1,1,1);
    this.ready=this.load();
  }
  async load(url=ARMS_URL){
    let source;
    try{
      const gltf=await new GLTFLoader().loadAsync(url);source=gltf.scene;
      if(this.disposed){this.disposeResources(source);return false;}
      const model=cloneSkeleton(source);this.root.add(model);this.root.updateMatrixWorld(true);
      const bone=(name,side)=>model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name+'.'+side));
      for(const side of ['r','l'])for(const name of ['bicep','forearm','wrist','socket'])if(!bone(name,side))throw new Error('Missing arm bone '+name+'.'+side);
      this.chains=Object.fromEntries(['r','l'].map(side=>[side,new ViewmodelArm(...['bicep','forearm','wrist','socket'].map(name=>bone(name,side)))]));
      this.fingers=[];model.traverse(o=>{
        if(o.isMesh){o.castShadow=false;o.frustumCulled=false;for(const m of [].concat(o.material))m.roughness=.86;}
        if(o.isBone&&o.name.startsWith('finger_'))this.fingers.push({bone:o,rest:o.quaternion.clone(),grip:viewmodelFingerRotation(o.name),animalGrip:viewmodelFingerRotation(o.name,true)});
      });
      // Geometry/materials share the template only within this viewmodel's lifetime.
      this.model=model;this.source=source;this.camera.add(this.root);this.status='ready';this.lookKey=null;this.setLook(this.game.ctx?.save?.look);
      return true;
    }catch(error){
      if(source)this.disposeResources(source);this.root.clear();this.chains=null;this.status='fallback';this.error=error.message;
      return false;
    }
  }
  setLook(look={}){
    const top=ITEMS[look.top],skin=safeColor(look.type&&look.type!=='human'?look.fur:look.skin,'#f2c29b'),shirt=safeColor(top?.kind==='top'?top.colors?.[0]:look.shirt,'#f7f3ea');
    const long=['hoodie','jacket','stripe'].includes(top?.style);
    const key=skin+shirt+(look.type||'human')+(look.top||'tee');if(this.lookKey===key)return;this.lookKey=key;
    const skinColor=new THREE.Color(skin),shirtColor=new THREE.Color(shirt),color=new THREE.Color();
    this.model?.traverse(o=>{if(o.isMesh)for(const m of [].concat(o.material)){
      if(!m.name.includes('Sleeve')){m.color.copy(skinColor);continue;}
      m.color.set('#ffffff');m.vertexColors=true;m.needsUpdate=true;
      const geometry=o.geometry,index=geometry.getAttribute('skinIndex'),weight=geometry.getAttribute('skinWeight');
      let colors=geometry.getAttribute('color');if(!colors){colors=new THREE.Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count*3),3);geometry.setAttribute('color',colors);}
      for(let vertex=0;vertex<colors.count;vertex++){
        let upper=0;for(let axis=0;axis<4;axis++)if(/bicep|shoulder/.test(o.skeleton.bones[index.getComponent(vertex,axis)]?.name||''))upper+=weight.getComponent(vertex,axis);
        color.copy(skinColor).lerp(shirtColor,long?1:THREE.MathUtils.smoothstep(upper,.45,.85));colors.setXYZ(vertex,color.r,color.g,color.b);
      }
      colors.needsUpdate=true;
    }});
    this.animal=!!look.type&&look.type!=='human';
  }
  bind(weapon,art,category){
    if(this.weapon===weapon)return;
    this.sights?.removeFromParent();this.sights=null;this.weapon=weapon;
    if(!weapon){this.profile=null;return;}
    this.profile=weaponViewProfile(weapon,art,category);this.equip=1;
    this.leftLocal.copy(this.profile.support);this.wasReloading=false;this.returnProgress=1;this.clearance=new ArmClearance(weapon);
    if(this.profile.native){
      const sight=this.profile.sight,group=new THREE.Group();group.name='viewmodel-iron-sights';
      const frontHeight=Math.max(.035,sight.y-weapon.muzzle.y+.015);
      for(const [x,y,z,w,h,d]of [[-.027,sight.y-.055,sight.z,.016,.16,.018],[.027,sight.y-.055,sight.z,.016,.16,.018],[0,sight.y-.13,sight.z,.07,.016,.025],[0,sight.y-frontHeight/2,weapon.muzzle.z*.87,.012,frontHeight,.018]]){
        const post=new THREE.Mesh(this.sightGeometry,this.sightMaterial);post.position.set(x,y,z);post.scale.set(w,h,d);group.add(post);
      }
      weapon.mesh.add(group);this.sights=group;
    }
  }
  reset(){this.ads=0;this.near=0;this.reload=0;this.equip=0;this.nearBlocking=false;this.visible=false;this.rig.visible=false;this.root.visible=false;this.bind(null);}
  update(dt,t,{eye,scoped,moving=false,motion={},near=null,look,visible=true}={}){
    this.visible=visible&&!!this.weapon&&!!this.profile;
    this.rig.visible=this.visible;this.root.visible=this.visible&&this.status==='ready';
    for(const hand of this.fallbackHands)hand.visible=this.status!=='ready';
    this.camera.position.copy(this.game.camera.position);this.camera.quaternion.copy(this.game.camera.quaternion);
    this.camera.aspect=this.game.camera.aspect;this.camera.updateProjectionMatrix();this.camera.updateMatrixWorld(true);
    if(!this.visible)return;
    this.setLook(look);
    const profile=this.profile,controls=this.game.controls,reduced=this.game.presentation.reduced;
    const sway=reduced?0:controls.weaponSway;
    this.ads=dampViewmodel(this.ads,scoped?1:0,VIEWMODEL_TIMING[profile.category],dt);
    this.nearBlocking=near!==null&&near<(this.nearBlocking?1.02:.85);
    this.near=dampViewmodel(this.near,this.nearBlocking?1:0,.14,dt);
    this.reload=dampViewmodel(this.reload||0,eye.reloadMs?Math.sin(Math.PI*(motion.reload||0)):0,.1,dt);
    this.equip=dampViewmodel(this.equip||0,0,.14,dt);
    const reload=this.reload,kick=motion.kick||0,quiet=1-this.ads*.85;
    const reloadPose=motion.reloadPose||this.drawnReload[profile.category].sample(motion.reload||0,motion.reloadRounds||1);
    this.reloadPose=reloadPose;
    viewmodelAimPosition(profile.sight,profile.scale,this.ads,this.rig.position);
    this.rig.position.y-=reload*.10+this.near*.14+this.equip*.12;
    const fireFeel=BATTLE_FIRE_FEEL[profile.category];
    this.rig.position.z+=kick*fireFeel.kickZ*.55*sway+this.near*.16;
    this.rig.position.x+=Math.sin(t*1.7)*.002*sway*quiet;
    if(moving)this.rig.position.y+=Math.sin(t*(eye.prone?5:10))*(eye.prone?.002:.008)*sway*quiet;
    this.rig.rotation.set(-kick*fireFeel.kickPitch*.55*sway+reload*.08+this.near*.28+this.equip*.18,.10*(1-this.ads),-kick*fireFeel.kickRoll*.65*sway);
    this.rig.rotation.x+=reloadPose.gunRotation.x;this.rig.rotation.y+=reloadPose.gunRotation.y;this.rig.rotation.z+=reloadPose.gunRotation.z;
    this.weapon.mesh.position.set(0,0,0);this.weapon.mesh.rotation.set(0,Math.PI,0);this.weapon.mesh.scale.setScalar(profile.scale);
    this.rig.updateWorldMatrix(true,true);
    if(this.chains){
      this.rig.getWorldQuaternion(this.cameraQ);
      for(const side of ['r','l']){
        const chain=this.chains[side],support=side==='l';
        this.grip.copy(support?profile.support:profile.grip);
        if(support){
          if(profile.category==='shotgun')this.grip.z-=(motion.supportZ||0)*2;
          if(reloadPose.active){
            reloadHandContact(reloadPose,motion.reloadContact,motion.reloadChargeContact,profile.category,this.reloadContact);
            this.grip.lerp(this.reloadContact,reloadPose.contact);this.leftLocal.copy(this.grip);this.wasReloading=true;
          }else{
            if(this.wasReloading){this.leftReturn.copy(this.leftLocal);this.returnProgress=0;this.wasReloading=false;}
            this.returnProgress=Math.min(1,this.returnProgress+dt/.12);
            this.leftLocal.lerpVectors(this.leftReturn,this.grip,THREE.MathUtils.smoothstep(this.returnProgress,0,1));this.grip.copy(this.leftLocal);
          }
        }
        this.weapon.mesh.localToWorld(this.grip);
        this.targets[side].copy(this.grip);
        this.pole.set(support?-.65:.65,-.65,-.03);this.camera.localToWorld(this.pole);
        const hold=support?reloadPose.contact:0;
        this.tilt.setFromEuler(this.euler.set(support?-.35-.20*hold:-.60,support?-.25:0,support?.45-.25*hold:0));
        if(support&&reloadPose.active)this.tilt.multiply(reloadPose.rotation);
        this.q.copy(this.cameraQ).multiply(this.tilt).multiply(chain.bindWrist);
        chain.solve(this.grip,this.pole,this.q);
        let hits=this.clearance.count(chain);
        if(hits){
          let best=hits;this.bestPole.copy(this.pole);
          for(const [x,y,z]of CLEARANCE_POLES){
            this.pole.set((support?-1:1)*x,y,z);this.camera.localToWorld(this.pole);chain.solve(this.grip,this.pole,this.q);const candidate=this.clearance.count(chain);
            if(candidate<best){best=candidate;this.bestPole.copy(this.pole);}if(best===0)break;
          }
          chain.solve(this.grip,this.bestPole,this.q);hits=best;
        }
        this.clearanceHits[side]=hits;this.contactErrors[side]=chain.socket.getWorldPosition(this.v).distanceTo(this.targets[side]);
      }
      for(const {bone,rest,grip,animalGrip}of this.fingers){
        const close=bone.name.endsWith('l')&&reloadPose.active?.30+.70*reloadPose.contact:1;
        this.fingerBlend.slerpQuaternions(this.identity,this.animal?animalGrip:grip,close);bone.quaternion.copy(rest).multiply(this.fingerBlend);
      }
      this.root.updateWorldMatrix(true,true);
    }
    this.scene.environment=this.game.scene.environment;this.scene.environmentIntensity=this.game.scene.environmentIntensity;
    this.sun.target.position.copy(this.camera.position);this.sun.position.copy(this.camera.position).addScaledVector(this.game.daylight.direction,10);
  }
  worldPoint(local,weapon=this.weapon,result=new THREE.Vector3()){
    weapon.mesh.updateWorldMatrix(true,false);result.copy(local).applyMatrix4(weapon.mesh.matrixWorld);
    if(this.visible){
      this.camera.worldToLocal(result);
      const ratio=Math.tan(THREE.MathUtils.degToRad(this.game.camera.fov/2))/Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2));
      result.x*=ratio;result.y*=ratio;this.game.camera.localToWorld(result);
    }
    return result;
  }
  render(renderer){
    if(!this.visible&&!this.game.firstPack?.visible)return;
    const clear=renderer.autoClear;
    try{renderer.autoClear=false;renderer.clearDepth();renderBattleDaylight(renderer,this.scene,this.camera);}
    finally{renderer.autoClear=clear;}
  }
  disposeResources(root){
    const resources=new Set();for(const object of [].concat(root||[]))object.traverse(o=>{if(o.geometry)resources.add(o.geometry);if(o.skeleton)resources.add(o.skeleton);for(const material of [].concat(o.material||[])){resources.add(material);for(const value of Object.values(material))if(value?.isTexture)resources.add(value);}});
    for(const resource of resources)resource.dispose();
  }
  dispose(){
    if(this.disposed)return;this.disposed=true;this.status='disposed';this.reset();this.disposeResources([this.source,this.model].filter(Boolean));this.sightGeometry.dispose();this.sightMaterial.dispose();this.scene.environment=null;this.game.camera.add(this.rig);this.camera.removeFromParent();this.root.removeFromParent();
  }
}
