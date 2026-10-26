// Presentation-only adapter. It never sends actions, ammunition or damage.
const states=new WeakMap();
const mix=(a,b,t)=>a+(b-a)*t;
export function capturePresentationRig(avatar){
 const rest={};for(const [name,joint]of Object.entries(avatar.joints))rest[name]={position:joint.position.clone(),rotation:joint.rotation.clone()};
 if(avatar.torso)rest.torso={position:avatar.torso.position.clone(),rotation:avatar.torso.rotation.clone()};
 states.set(avatar,{rest,touched:new Set()});return avatar;
}
export function resetPresentationPose(avatar,resetStance=false){
 const state=states.get(avatar);if(!state)return;
 if(resetStance)state.proneAmount=0;
 for(const channel of state.touched){const [name,property]=channel.split('.');const joint=name==='torso'?avatar.torso:avatar.joints[name];if(joint&&state.rest[name])joint[property].copy(state.rest[name][property]);}state.touched.clear();
}
export function trackPresentationJoints(avatar,names){
 if(!states.has(avatar))capturePresentationRig(avatar);
 for(const name of names)states.get(avatar).touched.add(name+'.rotation');
}
export function applyPresentationFlinch(avatar, strength) {
 if(!avatar.torso||!strength)return;
 if(!states.has(avatar))capturePresentationRig(avatar);
 avatar.torso.rotation.x-=strength*.16;
 avatar.torso.rotation.z+=strength*.07;
 states.get(avatar).touched.add('torso.rotation');
}
export function applyPresentationStance(avatar,p,{dt=.016,t=0,moving=false,motion,reduced=false,armedPose,remote=false}={}){
 const state=states.get(avatar);if(!state)return;
 const amount=p.crouched?1:p.vault?.55:0;
 if(amount){
  if(avatar.torso){avatar.torso.position.y-=.5*amount;state.touched.add('torso.position');}
  for(const side of ['L','R']){const leg=avatar.joints['leg'+side],knee=avatar.joints['knee'+side];if(leg){const hip=state.rest['leg'+side].position.y,thigh=Math.abs(state.rest['knee'+side]?.position.y??hip/2);leg.position.y=thigh*Math.cos(.9*amount)+(hip-thigh)*Math.cos(.7*amount);leg.rotation.x=-.9*amount;state.touched.add('leg'+side+'.position');state.touched.add('leg'+side+'.rotation');}if(knee){knee.rotation.x=1.6*amount;state.touched.add('knee'+side+'.rotation');}}
 }
 // Logical posture changes immediately with its hit volumes. Easing the whole
 // silhouette would leave a visible standing head outside the prone hitbox.
 const desired=p.prone?1:0;state.proneAmount=desired;
 const blend=state.proneAmount;if(!motion||blend<.001)return;
 const sampled=moving?samplePresentationClip(motion,t%motion.duration):motion.pose;
 const scale=(avatar.s&&avatar.P?avatar.s*avatar.P.headTop:1.6)/(motion.referenceHeight||1.6);
 for(const [channel,value]of Object.entries(sampled)){
  const [name,property]=channel.split('.'),joint=name==='torso'?avatar.torso:avatar.joints[name];if(!joint)continue;
  let restPose=armedPose?.[remote?(name.endsWith('L')?name.slice(0,-1)+'R':name.endsWith('R')?name.slice(0,-1)+'L':name):name];
  if(restPose&&remote)restPose=[restPose[0],-restPose[1],-restPose[2]];
  for(let i=0;i<3;i++){
   const axis=['x','y','z'][i],current=joint[property][axis];
   // Keep authored reload/fire arm offsets on top of the prone support pose.
   const residual=property==='rotation'&&/^(arm|elbow|hand)/.test(name)?current-(restPose?.[i]||0):property==='rotation'&&name==='torso'?current:0;
   const target=value[i]*(property==='position'?scale:1)+residual;
   joint[property][axis]=mix(current,target,blend);
  }
  state.touched.add(channel);
 }
}
export function samplePresentationClip(clip,time){
 const t=Math.max(0,Math.min(clip.duration,time)),values={};
 for(const [channel,frames]of Object.entries(clip.channels||{})){
  let a=frames[0],b=frames.at(-1);for(let i=1;i<frames.length;i++){if(t<=frames[i].t){a=frames[i-1];b=frames[i];break;}}
  let f=b.t===a.t?0:Math.max(0,Math.min(1,(t-a.t)/(b.t-a.t)));f=f*f*(3-2*f);values[channel]=a.value.map((v,i)=>mix(v,b.value[i],f));
 }return values;
}
export function applyPresentationPose(avatar,pose,clip,time,{remote=false,strength=1}={}){
 if(!states.has(avatar))capturePresentationRig(avatar);const state=states.get(avatar);
 const jointName=name=>remote?name.endsWith('L')?name.slice(0,-1)+'R':name.endsWith('R')?name.slice(0,-1)+'L':name:name;
 const mirrored=value=>remote?[value[0],-value[1],-value[2]]:value;
 for(const [name,value]of Object.entries(pose||{})){const n=jointName(name),joint=avatar.joints[n];if(joint){joint.rotation.set(...mirrored(value));state.touched.add(n+'.rotation');}}
 const sampled=clip?samplePresentationClip(clip,time):{};
 for(const [channel,original]of Object.entries(sampled)){const [name,property]=channel.split('.');if(name==='weapon')continue;const n=jointName(name),joint=n==='torso'?avatar.torso:avatar.joints[n];if(!joint||!['rotation','position'].includes(property))continue;const value=property==='rotation'?mirrored(original):original;for(let i=0;i<3;i++)joint[property][['x','y','z'][i]]+=value[i]*strength;state.touched.add(n+'.'+property);}
 return {weaponPosition:sampled['weapon.position']||[0,0,0],visualHidden:clip?.name==='eliminate'&&time>=.52};
}
