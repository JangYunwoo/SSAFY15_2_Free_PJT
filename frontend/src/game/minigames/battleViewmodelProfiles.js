import * as THREE from 'three';

const bounds=new THREE.Box3(),part=new THREE.Box3(),inverse=new THREE.Matrix4(),relative=new THREE.Matrix4();
// The source's mirrored fingers bend around local Z; thumbs/pinkies use local X.
export function viewmodelFingerRotation(name,animal=false){
  const thumb=name.includes('thumb'),pinky=name.includes('pinky'),index=name.includes('index'),sign=name.endsWith('l')?-1:1;
  const angle=thumb?-.60:pinky?.90:sign*(index?.75:animal?1.05:1);
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(thumb||pinky?1:0,0,thumb||pinky?0:1),angle);
}
/** Local bounds include nested GLB parts without inheriting camera/world transforms. */
function localBounds(mesh){
  mesh.updateWorldMatrix(true,true);inverse.copy(mesh.matrixWorld).invert();bounds.makeEmpty();
  mesh.traverse(o=>{if(o.geometry){o.geometry.computeBoundingBox();relative.multiplyMatrices(inverse,o.matrixWorld);part.copy(o.geometry.boundingBox).applyMatrix4(relative);bounds.union(part);}});
  return bounds;
}
export function weaponViewProfile(weapon,art,category='rifle'){
  const box=localBounds(weapon.mesh),native=!!(weapon.mesh.userData.rifle||weapon.mesh.userData.weaponCategory);
  const scale=(weapon.mesh.userData.viewScale??(weapon.mesh.userData.rifle?.58:.61))*.82;
  return {
    category,native,scale,
    sight:new THREE.Vector3(0,box.max.y+.035,-.045),
    grip:new THREE.Vector3(0,-.025,0),
    support:new THREE.Vector3(category==='pistol'?.12:0,category==='pistol'?-.035:.13,category==='pistol'?.025:category==='shotgun'&&native?.48:Math.max(.16,Math.min(.38,weapon.muzzle.z*.45))),
    scope:art?.scope?.enabled===true,
  };
}
