import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {WEAPONS} from '../fps/weapons.js';

export function rotateWeaponPreview(model,yaw,pitch){
  model.rotation.y=Math.atan2(Math.sin(model.rotation.y+yaw),Math.cos(model.rotation.y+yaw));
  model.rotation.x=THREE.MathUtils.clamp(model.rotation.x+pitch,-1.45,1.45);
}

export function releaseWeaponPreview(root){
  const resources=new Set();
  root.traverse(o=>{
    if(o.geometry)resources.add(o.geometry);
    for(const m of [].concat(o.material||[])){
      resources.add(m);
      for(const v of Object.values(m))if(v?.isTexture)resources.add(v);
    }
  });
  for(const resource of resources)resource.dispose();
}

export async function loadWeaponPreview(id){
  const {scene}=await new GLTFLoader().loadAsync(WEAPONS[id].assetUrl);
  const pouch=scene.getObjectByName('pouch_root');if(pouch)pouch.visible=false;
  scene.updateMatrixWorld(true);
  const bounds=new THREE.Box3();
  scene.traverseVisible(o=>{
    if(!o.isMesh)return;
    o.geometry.computeBoundingBox();
    bounds.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
  });
  const extent=Math.max(...bounds.getSize(new THREE.Vector3()).toArray(),.1);
  const group=new THREE.Group();
  scene.position.sub(bounds.getCenter(new THREE.Vector3()));
  group.add(scene);group.scale.setScalar(2.6/extent);
  return group;
}
