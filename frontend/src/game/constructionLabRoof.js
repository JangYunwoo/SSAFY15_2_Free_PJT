import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {buildArenaModel} from './coopArenaModel.js';
import {LAB_ROUNDNESS,LAB_ROOF} from './constructionLabGeometry.js';

export {LAB_ROOF};
// 완공 아레나의 지붕 부재를 그대로 재사용한다. 원점은 인양 하중의 중심이다.
export function buildLabRoof(){
  const source=buildArenaModel(),root=new THREE.Group();root.name='assembled-arena-roof';
  const buckets=new Map();
  source.root.updateMatrixWorld(true);
  try{
    for(const {object,roof} of source.pieces){
      if(!roof)continue;
      const geometry=object.geometry.clone().applyMatrix4(object.matrixWorld);
      geometry.translate(0,0,.65).scale(1.25,1.25,1.25*LAB_ROUNDNESS).translate(0,-LAB_ROOF.base-LAB_ROOF.halfHeight,0);
      const key=object.material.color.getHex();
      if(!buckets.has(key))buckets.set(key,{material:object.material.clone(),geometries:[]});
      buckets.get(key).geometries.push(geometry);
    }
    for(const {material,geometries}of buckets.values()){
      const flat=geometries.map(g=>g.index?g.toNonIndexed():g);
      const mesh=new THREE.Mesh(mergeGeometries(flat),material);mesh.castShadow=mesh.receiveShadow=true;root.add(mesh);
      flat.forEach((g,i)=>{if(g!==geometries[i])g.dispose();});geometries.forEach(g=>g.dispose());
    }
  }finally{source.dispose();}
  return root;
}
