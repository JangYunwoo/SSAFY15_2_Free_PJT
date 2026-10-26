import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {ReloadAnimation} from './battleReloadAnimation.js';

// Kenney Blaster Kit 2.1, CC0. The server still owns all weapon statistics.
export async function loadBattleRifle(url = '/battle-assets/models/rifle/rifle.glb') {
  const { scene } = await new GLTFLoader().loadAsync(url);
  const root = new THREE.Group();
  root.name = 'CC0 service rifle';
  scene.position.set(0, .16, .16);
  scene.rotation.y = Math.PI;
  root.add(scene);
  scene.traverse(object => {
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
    object.material.roughness = .43;
    object.material.metalness = .38;
    object.material.side = THREE.FrontSide;
  });
  // Same local contract as drawnBlaster: grip at zero, muzzle along +Z.
  const scale = 1.35 / .8;
  scene.scale.setScalar(scale);
  scene.position.multiplyScalar(scale);
  const steel=new THREE.MeshStandardMaterial({color:'#7e8992',metalness:.78,roughness:.3});
  const recess=new THREE.MeshStandardMaterial({color:'#182229',metalness:.4,roughness:.55});
  for(const side of [-1,1]){
    const port=new THREE.Mesh(new THREE.BoxGeometry(.012,.055,.20),recess);
    port.position.set(side*.157,.35,.18);root.add(port);
    for(const z of [.04,.32]){
      const pin=new THREE.Mesh(new THREE.CylinderGeometry(.013,.013,.015,8),steel);
      pin.rotation.z=Math.PI/2;pin.position.set(side*.167,.35,z);root.add(pin);
    }
  }
  root.userData.rifle = true;
  const chargingHandle=new THREE.Mesh(new THREE.BoxGeometry(.07,.035,.07),steel);
  chargingHandle.name='charging-handle';chargingHandle.position.set(.18,.34,.03);root.add(chargingHandle);
  return root;
}

export function cloneBattleRifle(template) {
  const mesh = template.clone(true);
  const magazine = mesh.getObjectByName('magazine');
  const reloadAnimation=new ReloadAnimation('rifle'),binding=magazine?reloadAnimation.capture(mesh,magazine):null;
  const chargingHandle=mesh.getObjectByName('charging-handle'),chargeRest=chargingHandle?.position.clone(),chargeContact=new THREE.Vector3();
  return {
    mesh,
    muzzle: new THREE.Vector3(0, .23955 * 1.6875, .53 * 1.6875),
    ejection: new THREE.Vector3(.17, .35, .18),
    animate({ reload = 0, kick = 0 } = {}) {
      const reloadPose=reloadAnimation.sample(reload);
      const reloadContact=binding?reloadAnimation.apply(mesh,binding):null;
      if(chargingHandle){chargingHandle.position.copy(chargeRest);chargingHandle.position.z-=reloadPose.charge*.085;chargingHandle.updateWorldMatrix(true,false);chargingHandle.getWorldPosition(chargeContact);mesh.worldToLocal(chargeContact);}
      mesh.userData.kick = kick;
      return {reloadPose,reloadContact,reloadChargeContact:chargeContact};
    },
    // Geometry, materials and maps belong to the loaded template.
    dispose() { mesh.removeFromParent(); }
  };
}

export function disposeBattleRifle(template) {
  const resources = new Set();
  template?.traverse(object => {
    if (object.geometry) resources.add(object.geometry);
    for (const material of [].concat(object.material || [])) {
      resources.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
    }
  });
  for (const resource of resources) resource.dispose();
}
