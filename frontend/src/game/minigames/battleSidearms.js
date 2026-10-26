import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {sampleShotgunPump} from './battleWeaponFeel.js';
import {ReloadAnimation} from './battleReloadAnimation.js';

export const SIDEARM_MODELS=Object.freeze({
  pistol:Object.freeze({name:'CC0 service pistol',span:.72,length:.4201,offset:[0,.13,.10],muzzle:[0,.14318,.3601],viewScale:.66}),
  shotgun:Object.freeze({name:'CC0 pump shotgun',span:1.35,length:.78587,offset:[0,.13,.10],muzzle:[0,.24395,.44811],viewScale:.56})
});

export async function loadBattleSidearm(category,url=`/battle-assets/models/${category}/${category}.glb`){
  const profile=SIDEARM_MODELS[category];if(!profile)throw new Error('Unknown sidearm '+category);
  const {scene}=await new GLTFLoader().loadAsync(url),root=new THREE.Group(),scale=profile.span/profile.length;
  root.name=profile.name;scene.rotation.y=Math.PI;scene.position.fromArray(profile.offset).multiplyScalar(scale);scene.scale.setScalar(scale);root.add(scene);
  scene.traverse(o=>{if(o.isMesh){o.castShadow=o.receiveShadow=true;o.material.roughness=.43;o.material.metalness=.38;o.material.side=THREE.FrontSide;}});
  const steel=new THREE.MeshStandardMaterial({color:'#75838d',metalness:.75,roughness:.32});
  const polymer=new THREE.MeshStandardMaterial({color:'#26343b',metalness:.12,roughness:.66});
  const addBox=(parent,name,size,position,material)=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(...size),material);mesh.name=name;mesh.position.set(...position);mesh.castShadow=true;parent.add(mesh);return mesh;};
  if(category==='pistol'){
    const slide=addBox(root,'slide',[.22,.065,.46],[0,.315,.19],steel);
    for(const side of [-1,1])for(let i=0;i<5;i++)addBox(slide,'slide-serration',[.012,.05,.008],[side*.112,0,-.17+i*.025],polymer);
    const magazine=addBox(root,'sidearm-magazine',[.13,.035,.14],[0,-.11,.03],polymer);
    addBox(magazine,'magazine-body',[.115,.22,.12],[0,.12,0],steel);
  }else{
    const pump=new THREE.Group();pump.name='pump';pump.position.set(0,.22,.48);root.add(pump);
    addBox(pump,'pump-grip',[.26,.13,.32],[0,0,0],polymer);
    for(let i=0;i<7;i++)addBox(pump,'pump-rib',[.28,.14,.014],[0,0,-.13+i*.043],steel);
    addBox(root,'loading-port',[.16,.015,.16],[0,.12,.08],polymer);
    const shell=new THREE.Mesh(new THREE.CylinderGeometry(.022,.022,.08,8),new THREE.MeshStandardMaterial({color:'#a64132',roughness:.5}));
    shell.name='loading-shell';shell.rotation.x=Math.PI/2;shell.position.set(0,.01,.08);shell.visible=false;root.add(shell);
  }
  root.userData.weaponCategory=category;root.userData.viewScale=profile.viewScale;
  root.userData.muzzle=profile.muzzle.map(v=>v*scale);
  root.userData.ejection=category==='pistol'?[.14,.34,.15]:[.18,.36,.10];
  return root;
}

export function cloneBattleSidearm(template){
  const mesh=template.clone(true),category=mesh.userData.weaponCategory;
  const slide=mesh.getObjectByName('slide'),magazine=mesh.getObjectByName('sidearm-magazine'),pump=mesh.getObjectByName('pump');
  const shell=mesh.getObjectByName('loading-shell');
  const slideRest=slide?.position.clone(),magazineRest=magazine?.position.clone(),pumpRest=pump?.position.clone();
  const reloadAnimation=new ReloadAnimation(category),binding=reloadAnimation.capture(mesh,category==='pistol'?magazine:shell);
  const chargeContact=new THREE.Vector3();
  return {
    mesh,muzzle:new THREE.Vector3(...mesh.userData.muzzle),ejection:new THREE.Vector3(...mesh.userData.ejection),
    animate({reload=0,reloadRounds=4,kick=0,fireAge=Infinity,strength=1}={}){
      const reloadPose=reloadAnimation.sample(reload,reloadRounds);
      const reloadContact=reloadAnimation.apply(mesh,binding);
      if(slide){slide.position.copy(slideRest);slide.position.z-=kick*.075*strength+reloadPose.charge*.09;slide.updateWorldMatrix(true,false);slide.localToWorld(chargeContact.set(.18,0,0));mesh.worldToLocal(chargeContact);}
      const pumping=category==='shotgun'?sampleShotgunPump(fireAge)*strength:0;
      if(pump){pump.position.copy(pumpRest);pump.position.z-=pumping*.16;}
      if(shell)shell.visible=reloadPose.active&&reloadPose.visible;
      return {supportZ:pumping*.08,reloadPose,reloadContact,reloadChargeContact:chargeContact};
    },
    // Clones share source geometry/maps; the presentation owns their lifetime.
    dispose(){mesh.removeFromParent();}
  };
}
