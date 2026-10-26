import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {BATTLE_COMBAT_RULES} from './battleHitboxes.js';

export const BATTLE_TRAINING_TARGET_URL='/battle-assets/exports/training_scarecrow.glb';
let fallbackSource=null,fallbackUsers=0;
const HIT_COLORS={head:new THREE.Color('#ffd16f'),body:new THREE.Color('#a4e5d1')};

const regionOf=object=>{
 for(let part=object;part;part=part.parent){
  if(part.userData.hitRegion==='head'||part.userData.hitRegion==='body')return part.userData.hitRegion;
  if(/head|face|eye|hat/i.test(part.name))return 'head';
 }
 return 'body';
};

/** Small shared fallback: its hit-bearing surfaces use the same authored bounds as damage. */
function fallback(){
 if(fallbackSource)return fallbackSource;
 const root=new THREE.Group(),box=new THREE.BoxGeometry(1,1,1);
 root.name='training-scarecrow-fallback';root.userData.trainingTarget=true;
 const material=color=>new THREE.MeshStandardMaterial({color,roughness:.92,metalness:0});
 const straw=material('#d9b669'),cloth=material('#718d75'),wood=material('#77583a'),ink=material('#263e37'),target=material('#ede3c4');
 const add=(name,size,position,mat,region)=>{
  const mesh=new THREE.Mesh(box,mat);mesh.name=name;mesh.scale.fromArray(size);mesh.position.fromArray(position);
  mesh.userData.hitRegion=region;mesh.castShadow=mesh.receiveShadow=true;root.add(mesh);return mesh;
 };
 const volumes=BATTLE_COMBAT_RULES.postures.standing;
 for(const region of ['head','body']){
  const v=volumes[region],size=v.min.map((n,i)=>v.max[i]-n),center=v.min.map((n,i)=>(v.max[i]+n)/2);
  // Authored forward is -Z. These centered standing volumes are symmetric in depth.
  add('scarecrow-'+region,size,[center[0],center[1],-center[2]],region==='head'?straw:cloth,region);
 }
 const head=volumes.head,body=volumes.body,faceZ=-head.max[2]-.004,bodyZ=-body.max[2]-.004;
 for(const side of [-1,1])add('face-eye',[.055,.045,.008],[side*.13,1.43,faceZ],ink,'head');
 add('face-mouth',[.16,.018,.008],[0,1.24,faceZ],ink,'head');
 add('body-target',[.36,.36,.008],[0,.63,bodyZ],target,'body');
 add('body-target-center',[.13,.13,.012],[0,.63,bodyZ-.008],ink,'body');
 add('support-post',[.12,.48,.12],[0,.24,.1],wood,'body');
 add('support-base',[.52,.04,.4],[0,.02,0],wood,'body');
 fallbackSource=root;return root;
}

export async function loadBattleTrainingTarget(url=BATTLE_TRAINING_TARGET_URL){
 const {scene}=await new GLTFLoader().loadAsync(url);scene.name='training-scarecrow';scene.userData.trainingTarget=true;
 scene.traverse(part=>{if(part.isMesh){part.castShadow=part.receiveShadow=true;}});return scene;
}

/** Rigid range prop. Instances share geometry/maps, but own materials for isolated hit feedback. */
export class BattleTrainingTarget {
 constructor({source,reducedMotion=false}={}){
  this.isFallback=!source;if(this.isFallback)fallbackUsers++;
  this.root=(source||fallback()).clone(true);this.root.userData.trainingTarget=true;this.reducedMotion=reducedMotion;
  this.materials=[];this.hitAt=-Infinity;this.hitRegion=null;this.flashActive=false;this.disposed=false;
  const copies=new Map();
  this.root.traverse(part=>{
   if(!part.isMesh)return;
   const region=regionOf(part);part.userData.hitRegion=region;
   const copy=original=>{
    const key=region+':'+original.uuid;if(copies.has(key))return copies.get(key);
    const material=original.clone();copies.set(key,material);
    this.materials.push({material,region,color:material.color?.clone(),emissive:material.emissive?.clone(),intensity:material.emissiveIntensity??1});return material;
   };
   part.material=Array.isArray(part.material)?part.material.map(copy):copy(part.material);
  });
 }
 hit(region='body',now=performance.now()){
  if(this.disposed)return;
  this.hitRegion=region==='head'?'head':'body';this.hitAt=now;this.flashActive=true;this.update(0,now);
 }
 update(_dt,now=performance.now()){
  if(this.disposed||!this.flashActive)return;
  const strength=Math.max(0,1-(now-this.hitAt)/180),highlight=HIT_COLORS[this.hitRegion]||HIT_COLORS.body;
  for(const entry of this.materials){
   const amount=entry.region===this.hitRegion?strength:0,{material}=entry;
   if(entry.color)material.color.copy(entry.color).lerp(highlight,amount*.3);
   if(entry.emissive){material.emissive.copy(entry.emissive).lerp(highlight,amount*.65);material.emissiveIntensity=entry.intensity+amount*.4;}
  }
  if(strength===0)this.flashActive=false;
 }
 dispose(){
  if(this.disposed)return;this.disposed=true;this.root.removeFromParent();
  for(const {material}of this.materials)material.dispose();this.materials=[];
  if(this.isFallback)fallbackUsers--;
 }
}

/** Presentation calls this after destroying all instances, never while clones are mounted. */
export function disposeBattleTrainingTargetSource(source){
 if(!source){if(fallbackUsers||!fallbackSource)return;source=fallbackSource;fallbackSource=null;}
 const geometries=new Set(),materials=new Set(),textures=new Set();
 source.traverse(part=>{
  if(!part.isMesh)return;geometries.add(part.geometry);
  for(const material of Array.isArray(part.material)?part.material:[part.material]){
   materials.add(material);for(const value of Object.values(material))if(value?.isTexture)textures.add(value);
  }
 });
 for(const geometry of geometries)geometry.dispose();for(const material of materials)material.dispose();for(const texture of textures)texture.dispose();
}
