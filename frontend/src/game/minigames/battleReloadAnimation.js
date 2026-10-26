import * as THREE from 'three';

// Authored normalized-time clips. Server reloadMs seeks these tracks; clips never edit ammunition.
// key: time, magazine displacement, magazine Euler, gun Euler, hand contact, charge, visible.
export const RELOAD_KEYS=Object.freeze({
  rifle:[
    [0,[0,0,0],[0,0,0],[0,0,0],0,0,1],
    [.10,[0,0,0],[0,0,0],[.08,-.08,-.20],.6,0,1],
    [.18,[0,0,0],[0,0,0],[.10,-.12,-.24],1,0,1],
    [.24,[0,-.05,0],[0,0,-.04],[.10,-.12,-.24],1,0,1],
    [.35,[.08,-.30,-.04],[.15,0,-.12],[.10,-.12,-.24],1,0,1],
    [.43,[.22,-.52,-.10],[.25,.10,-.20],[.10,-.12,-.24],1,0,1],
    [.47,[.22,-.52,-.10],[.25,.10,-.20],[.10,-.12,-.24],1,0,0],
    [.52,[.22,-.52,-.10],[.10,.05,-.10],[.10,-.12,-.24],1,0,0],
    [.56,[.22,-.52,-.10],[.10,.05,-.10],[.10,-.12,-.24],1,0,1],
    [.68,[.04,-.25,-.01],[.06,0,-.04],[.10,-.12,-.24],1,0,1],
    [.78,[0,-.035,0],[0,0,0],[.10,-.12,-.24],1,0,1],
    [.83,[0,0,0],[0,0,0],[.10,-.12,-.24],1,0,1],
    [.89,[0,0,0],[0,0,0],[.08,-.08,-.18],1,1,1],
    [.94,[0,0,0],[0,0,0],[.04,-.04,-.10],1,0,1],
    [.98,[0,0,0],[0,0,0],[0,0,0],0,0,1],
    [1,[0,0,0],[0,0,0],[0,0,0],0,0,1],
  ],
  pistol:[
    [0,[0,0,0],[0,0,0],[0,0,0],0,0,1],
    [.12,[0,0,0],[0,0,0],[.09,-.10,-.18],.7,0,1],
    [.18,[0,0,0],[0,0,0],[.10,-.12,-.22],1,0,1],
    [.25,[0,-.07,0],[.05,0,-.04],[.10,-.12,-.22],1,0,1],
    [.38,[.17,-.45,-.06],[.16,0,-.18],[.10,-.12,-.22],1,0,1],
    [.45,[.20,-.50,-.08],[.20,.05,-.22],[.10,-.12,-.22],1,0,0],
    [.53,[.20,-.50,-.08],[.08,0,-.10],[.10,-.12,-.22],1,0,0],
    [.57,[.20,-.50,-.08],[.08,0,-.10],[.10,-.12,-.22],1,0,1],
    [.70,[.04,-.21,0],[.04,0,-.03],[.10,-.12,-.22],1,0,1],
    [.80,[0,0,0],[0,0,0],[.10,-.12,-.22],1,0,1],
    [.89,[0,0,0],[0,0,0],[.08,-.08,-.15],1,1,1],
    [.94,[0,0,0],[0,0,0],[.04,-.03,-.06],1,0,1],
    [.98,[0,0,0],[0,0,0],[0,0,0],0,0,1],
    [1,[0,0,0],[0,0,0],[0,0,0],0,0,1],
  ],
  // A single shell cycle; the controller repeats it once per missing round.
  shotgun:[
    [0,[.22,-.27,-.04],[0,0,0],[.08,-.08,-.24],0,0,0],
    [.15,[.22,-.27,-.04],[0,0,0],[.08,-.08,-.24],.7,0,1],
    [.38,[.10,-.07,0],[0,0,0],[.08,-.08,-.24],1,0,1],
    [.60,[.025,.035,0],[0,0,0],[.08,-.08,-.24],1,0,1],
    [.74,[0,.09,0],[0,0,0],[.08,-.08,-.24],1,0,0],
    [.90,[.16,-.20,-.03],[0,0,0],[.08,-.08,-.24],.6,0,0],
    [1,[.22,-.27,-.04],[0,0,0],[.08,-.08,-.24],0,0,0],
  ],
});

const clips=Object.fromEntries(Object.entries(RELOAD_KEYS).map(([category,keys])=>{
  const times=keys.map(k=>k[0]),quaternions=keys.map(k=>new THREE.Quaternion().setFromEuler(new THREE.Euler(...k[2])).toArray()).flat();
  return [category,new THREE.AnimationClip('reload-'+category,1,[
    new THREE.VectorKeyframeTrack('magazine.position',times,keys.flatMap(k=>k[1])),
    new THREE.QuaternionKeyframeTrack('magazine.quaternion',times,quaternions),
    new THREE.VectorKeyframeTrack('gun.rotation',times,keys.flatMap(k=>k[3])),
    new THREE.NumberKeyframeTrack('hand.contact',times,keys.map(k=>k[4])),
    new THREE.NumberKeyframeTrack('bolt.charge',times,keys.map(k=>k[5])),
    new THREE.NumberKeyframeTrack('magazine.visible',times,keys.map(k=>k[6]),THREE.InterpolateDiscrete),
  ])];
}));
export const reloadClip=category=>clips[category];
export function reloadStage(category,phase,cycle=0){
  if(phase<=0||phase>=1)return 'ready';
  if(category==='shotgun')return phase<.12?'reach':phase>.9?'return':'shell-'+cycle;
  return phase<.18?'reach':phase<.43?'remove':phase<.56?'retrieve':phase<.83?'insert':phase<.94?'charge':'return';
}
/** Both local and remote support hands seek the same magazine/charge contact. */
export function reloadHandContact(pose,contact,chargeContact,category,result){
  result.copy(contact||pose.offset);
  if(!contact){result.y-=.08;result.z+=.08;}
  const charge=category==='shotgun'?0:THREE.MathUtils.smoothstep(pose.phase,.83,.89)*(1-THREE.MathUtils.smoothstep(pose.phase,.94,.98));
  if(chargeContact)result.lerp(chargeContact,charge);
  return result;
}

/** Each weapon owns its interpolants/result: peers never share mutable animation state. */
export class ReloadAnimation {
  constructor(category){
    this.category=category;this.clip=reloadClip(category);
    this.interpolants=this.clip.tracks.map(track=>track.createInterpolant());this.values=[];
    this.pose={offset:new THREE.Vector3(),rotation:new THREE.Quaternion(),gunRotation:new THREE.Vector3(),contact:0,charge:0,visible:true,active:false,phase:0,cycle:0,stage:'ready'};
    this.inverse=new THREE.Matrix4();this.relative=new THREE.Matrix4();this.delta=new THREE.Vector3();
  }
  sample(progress=0,rounds=1){
    const p=THREE.MathUtils.clamp(progress,0,1),active=p>0&&p<1,pose=this.pose;
    let time=p,fade=1;
    if(this.category==='shotgun'){
      const normalized=THREE.MathUtils.clamp((p-.12)/.76,0,.999999),cycles=Math.max(1,Math.min(4,Math.round(rounds)));
      const phase=normalized*cycles;pose.cycle=Math.floor(phase);time=phase-pose.cycle;
      fade=THREE.MathUtils.smoothstep(p,0,.12)*(1-THREE.MathUtils.smoothstep(p,.88,1));
    }
    const values=this.values;for(let i=0;i<this.interpolants.length;i++)values[i]=this.interpolants[i].evaluate(time);
    pose.offset.fromArray(values[0]);pose.rotation.fromArray(values[1]);pose.gunRotation.fromArray(values[2]).multiplyScalar(fade);
    pose.contact=active?THREE.MathUtils.clamp(values[3][0],0,1)*fade:0;pose.charge=active?values[4][0]:0;
    pose.visible=!active||values[5][0]>.5;pose.active=active;pose.phase=p;pose.stage=reloadStage(this.category,p,pose.cycle);
    if(!active){pose.offset.set(0,0,0);pose.rotation.identity();pose.gunRotation.set(0,0,0);}
    return pose;
  }
  capture(root,part,anchor=new THREE.Vector3()){
    if(!part)return null;
    root.updateWorldMatrix(true,true);this.inverse.copy(root.matrixWorld).invert();
    const rootPosition=part.getWorldPosition(new THREE.Vector3()).applyMatrix4(this.inverse);
    return {part,parent:part.parent,position:part.position.clone(),quaternion:part.quaternion.clone(),rootPosition,anchor:anchor.clone(),contact:new THREE.Vector3()};
  }
  apply(root,binding){
    if(!binding)return null;
    const {part,parent,position,quaternion}=binding,pose=this.pose;
    part.position.copy(position);part.quaternion.copy(quaternion);part.visible=pose.visible;
    if(pose.active){
      root.updateWorldMatrix(true,false);parent.updateWorldMatrix(true,false);
      this.inverse.copy(parent.matrixWorld).invert();this.relative.multiplyMatrices(this.inverse,root.matrixWorld);
      this.delta.copy(binding.rootPosition).add(pose.offset).applyMatrix4(this.relative);part.position.copy(this.delta);
      // The hand follows this exact transformed part, including the authored angular offset.
      part.quaternion.multiply(pose.rotation);
    }
    part.updateWorldMatrix(false,true);part.localToWorld(binding.contact.copy(binding.anchor));root.worldToLocal(binding.contact);
    return binding.contact;
  }
}
