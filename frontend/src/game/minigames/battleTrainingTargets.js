import * as THREE from 'three';
import {createFarmScarecrow} from '../scarecrow.js';
import {BATTLE_COMBAT_RULES} from './battleHitboxes.js';

let trainingSource=null,trainingUsers=0;
const HIT_COLORS={head:new THREE.Color('#ffd16f'),body:new THREE.Color('#a4e5d1')};

const regionOf=object=>{
 for(let part=object;part;part=part.parent){
  if(part.userData.hitRegion==='head'||part.userData.hitRegion==='body')return part.userData.hitRegion;
  if(/head|face|eye|hat/i.test(part.name))return 'head';
 }
 return 'body';
};

function farmTarget(){
 if(trainingSource)return trainingSource;
 const root=createFarmScarecrow(),{body,head,shoulders}=BATTLE_COMBAT_RULES.postures.standing;
 const scale=head.max[1]/2.61;
 for(const part of root.children){part.position.multiplyScalar(scale);part.scale.setScalar(scale);}
 const shirt=root.getObjectByName('body'),arms=root.getObjectByName('arms'),post=root.getObjectByName('post');
 shirt.position.y=body.max[1]-.4*scale;
 arms.position.y=shoulders.max[1]-.06*scale;arms.scale.x=(shoulders.max[0]-shoulders.min[0])/1.6;
 post.scale.y=(body.max[1]-body.min[1])/2.2;post.position.y=(body.max[1]+body.min[1])/2;
 trainingSource=root;return root;
}

/** Rigid range prop. Instances share geometry/maps, but own materials for isolated hit feedback. */
export class BattleTrainingTarget {
 constructor({reducedMotion=false}={}){
  trainingUsers++;
  this.root=farmTarget().clone(true);this.root.userData.trainingTarget=true;this.reducedMotion=reducedMotion;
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
  trainingUsers--;
 }
}

/** Presentation calls this after destroying all instances, never while clones are mounted. */
export function disposeBattleTrainingTargetSource(){
 if(trainingUsers||!trainingSource)return;
 trainingSource.traverse(part=>{
  if(part.isMesh){part.geometry.dispose();part.material.dispose();}
 });
 trainingSource=null;
}
