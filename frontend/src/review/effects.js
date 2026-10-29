import * as THREE from 'three';
import {ASSET_BASE,readAsset} from './world.js';
import {positionAudioVoice} from '../game/minigames/battleSpatialAudio.js';

export class ReviewAudio{
 constructor(manifest){this.manifest=manifest;this.records=new Map(manifest.sounds.map(s=>[s.id,s]));this.buffers=new Map();this.voices=new Set();this.enabled=false;this.master=.35;this.variation=0;this.generation=0;this.tags=new Map();}
 async enable(){this.context??=new AudioContext();await this.context.resume();this.enabled=true;}
 mute(){this.enabled=false;this.stop();}
 async buffer(id){if(!this.buffers.has(id)){const record=this.records.get(id);if(!record)throw new Error('Unknown sound '+id);const file=record.wav||record.mp3;const pending=fetch(ASSET_BASE+file).then(r=>{if(!r.ok)throw new Error(file);return r.arrayBuffer();}).then(bytes=>this.context.decodeAudioData(bytes));this.buffers.set(id,pending);pending.catch(()=>{if(this.buffers.get(id)===pending)this.buffers.delete(id);});}return this.buffers.get(id);}
 setYaw(yaw){this.yaw=yaw;for(const voice of this.voices)positionAudioVoice(voice,yaw,this.context?.currentTime||0);}
 async play(id,{tag=id,delay=0,gain=1,bearing,occluded=false,loop=false}={}){
  if(!this.enabled)return;const generation=this.generation,tagGeneration=this.tags.get(tag)||0;const buffer=await this.buffer(id);if(!this.enabled||generation!==this.generation||tagGeneration!==(this.tags.get(tag)||0))return;
  if(this.voices.size>=16){const oldest=this.voices.values().next().value;oldest.source.stop();this.voices.delete(oldest);}
  const source=this.context.createBufferSource(),volume=this.context.createGain(),record=this.records.get(id);source.buffer=buffer;source.loop=loop;if(loop){source.loopStart=record?.loopStart??record?.offset??0;source.loopEnd=record?.loopEnd??buffer.duration;}volume.gain.value=this.master*(record?.gain??.4)*Math.max(0,Math.min(1,Number.isFinite(gain)?gain:1));
  const voice={source,tag,bearing};let tail=source;
  if(occluded&&this.context.createBiquadFilter){voice.filter=this.context.createBiquadFilter();voice.filter.type='lowpass';voice.filter.frequency.value=1400;tail.connect(voice.filter);tail=voice.filter;}
  if(Number.isFinite(bearing)){
   voice.panner=this.context.createPanner?.()||this.context.createStereoPanner?.();
   if(voice.panner){if('panningModel' in voice.panner){voice.panner.panningModel='HRTF';voice.panner.rolloffFactor=0;}positionAudioVoice(voice,this.yaw||0,this.context.currentTime);tail.connect(voice.panner);tail=voice.panner;}
  }
  tail.connect(volume).connect(this.context.destination);
  this.voices.add(voice);source.onended=()=>{this.voices.delete(voice);source.disconnect();voice.filter?.disconnect();voice.panner?.disconnect();volume.disconnect();};source.start(this.context.currentTime+delay,record?.offset??0);return voice;
 }
 stop(tag){if(tag)this.tags.set(tag,(this.tags.get(tag)||0)+1);else this.generation++;for(const voice of [...this.voices])if(!tag||voice.tag===tag){voice.source.stop();this.voices.delete(voice);}}
 fire(category,options={}){return this.play(`fire_${category}_0${this.variation++%3+1}`,{...options,tag:'fire'});}
}

export class ReviewEffects{
 constructor(scene,definitions){this.scene=scene;this.definitions=definitions;this.active=[];this.tracers=[];this.effectPools=new Map();this.effectPoolSize=0;this.tracerPool=[];this.maxActive=16;this.maxTracers=64;this.serial=0;this.reduced=false;this.geometry=new THREE.PlaneGeometry(1,1);this.tracerMaterial=new THREE.MeshBasicMaterial({map:definitions.bullet_streak.texture,transparent:true,depthWrite:false,side:THREE.DoubleSide,toneMapped:false});this.scratch={center:new THREE.Vector3(),normal:new THREE.Vector3(),across:new THREE.Vector3(),binormal:new THREE.Vector3(),scale:new THREE.Vector3()};}
 createEffect(name,def){const texture=def.texture.clone();texture.needsUpdate=true;texture.repeat.set(1/def.columns,1/def.rows);const material=new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,depthTest:true,side:THREE.DoubleSide,toneMapped:false});return {name,def,texture,material,mesh:new THREE.Mesh(this.geometry,material)};}
 acquireEffect(name,def){const item=this.effectPools.get(name)?.pop();if(item){this.effectPoolSize--;return item;}return this.createEffect(name,def);}
 spawn(name,position,{size=.35,tag=name,loop=false,duration,follow,ground=false}={}){
  const def=this.definitions[name];if(!def)return;
  if(this.active.length>=this.maxActive)this.remove(this.active[0]);
  const item=this.acquireEffect(name,def),{texture,material,mesh}=item;texture.offset.set(0,1-1/def.rows);material.opacity=this.reduced?.45:1;mesh.position.copy(position);mesh.rotation.set(ground?-Math.PI/2:0,0,0);mesh.scale.setScalar(size*(this.reduced?.7:1));mesh.renderOrder=2;this.scene.add(mesh);
  Object.assign(item,{id:++this.serial,tag,loop,follow,ground,start:performance.now(),duration:duration??def.durationMs});this.active.push(item);return item;
 }
 remove(item,index=this.active.indexOf(item)){item.mesh.removeFromParent();if(index>=0)this.active.splice(index,1);if(this.effectPoolSize<16){const pool=this.effectPools.get(item.name)||[];pool.push(item);this.effectPools.set(item.name,pool);this.effectPoolSize++;}else{item.texture.dispose();item.material.dispose();}}
 tracer(position,direction,{speed=110,maxDistance=12,width=.025,length=.6}={}){
  if(this.tracers.length>=this.maxTracers)this.removeTracer(this.tracers[0]);
  const item=this.tracerPool.pop()||{mesh:new THREE.Mesh(this.geometry,this.tracerMaterial),position:new THREE.Vector3(),direction:new THREE.Vector3()};item.mesh.matrixAutoUpdate=false;this.scene.add(item.mesh);item.position.copy(position);item.direction.copy(direction).normalize();Object.assign(item,{speed,maxDistance,width,length,start:performance.now()});this.tracers.push(item);
 }
 removeTracer(item,index=this.tracers.indexOf(item)){item.mesh.removeFromParent();if(index>=0)this.tracers.splice(index,1);if(this.tracerPool.length<64)this.tracerPool.push(item);}
 cancel(tag){for(let i=this.active.length-1;i>=0;i--)if(!tag||this.active[i].tag===tag)this.remove(this.active[i],i);if(!tag)while(this.tracers.length)this.removeTracer(this.tracers[this.tracers.length-1],this.tracers.length-1);}
 update(now,camera){for(let i=this.active.length-1;i>=0;i--){const item=this.active[i],elapsed=now-item.start;if(elapsed>=item.duration){this.remove(item,i);continue;}const phase=item.loop?(elapsed%item.def.durationMs)/item.def.durationMs:elapsed/item.duration,frame=Math.min(item.def.frames-1,Math.floor(phase*item.def.frames));item.texture.offset.set((frame%item.def.columns)/item.def.columns,1-(Math.floor(frame/item.def.columns)+1)/item.def.rows);if(!item.ground)item.mesh.quaternion.copy(camera.quaternion);if(item.follow)item.mesh.position.copy(item.follow());}
  const {center,normal,across,binormal,scale}=this.scratch;for(let i=this.tracers.length-1;i>=0;i--){const item=this.tracers[i],travelled=(now-item.start)/1000*item.speed;if(travelled>=item.maxDistance){this.removeTracer(item,i);continue;}const length=Math.min(item.length,Math.max(.01,travelled));center.copy(item.position).addScaledVector(item.direction,travelled-length/2);normal.copy(camera.position).sub(center).normalize();across.copy(normal).cross(item.direction).normalize();binormal.copy(item.direction).cross(across);item.mesh.matrix.makeBasis(item.direction,across,binormal).scale(scale.set(length,item.width,1)).setPosition(center);item.mesh.matrixWorldNeedsUpdate=true;}
 }
 setBudget(scale=1){this.maxActive=Math.max(6,Math.round(16*scale));this.maxTracers=Math.max(16,Math.round(64*scale));while(this.active.length>this.maxActive)this.remove(this.active[0]);while(this.tracers.length>this.maxTracers)this.removeTracer(this.tracers[0]);}
 dispose(){this.cancel();for(const pool of this.effectPools.values())for(const item of pool){item.texture.dispose();item.material.dispose();}this.effectPools.clear();this.effectPoolSize=0;this.tracerPool.length=0;this.tracerMaterial.dispose();this.geometry.dispose();}
}

export async function loadEffects(scene){
 const names=['muzzle_flash','impact_environment','impact_character','eliminate_puff','loot_collect','upgrade_apply','heal_loop','heal_complete','supply_beacon'];
 const loader=new THREE.TextureLoader(),defs={};
 await Promise.all(names.map(async name=>{const meta=await readAsset('vfx/'+name+'.json'),texture=await loader.loadAsync(ASSET_BASE+meta.texture);texture.colorSpace=THREE.SRGBColorSpace;defs[name]={...meta,texture};}));const streak=await loader.loadAsync(ASSET_BASE+'vfx/bullet_streak.png');streak.colorSpace=THREE.SRGBColorSpace;defs.bullet_streak={texture:streak};return new ReviewEffects(scene,defs);
}

function ringGeometry(segments=512){const p=[],uv=[],indices=[];for(let i=0;i<=segments;i++){const a=i/segments*Math.PI*2;for(const side of [0,1]){p.push(Math.cos(a),0,Math.sin(a));uv.push(i/segments,side);}if(i<segments){const s=i*2;indices.push(s,s+2,s+3,s,s+3,s+1);}}const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setAttribute('groundHeight',new THREE.Float32BufferAttribute(new Float32Array(p.length/3),1));g.setIndex(indices);return g;}

export async function createZones(heightAt){
 const text=async path=>{const r=await fetch(ASSET_BASE+path);if(!r.ok)throw new Error(path);return r.text();};
 const [cv,cf,nv,nf]=await Promise.all(['zone_current/vertex.glsl','zone_current/fragment.glsl','zone_next/vertex.glsl','zone_next/fragment.glsl'].map(p=>text('vfx/'+p)));
 const root=new THREE.Group();root.visible=false;
 const currentUniforms={centerXZ:{value:new THREE.Vector2()},radius:{value:110},wallHeight:{value:6},time:{value:0},opacity:{value:.20},effectStrength:{value:1}};
 const wallGeometry=new THREE.CylinderGeometry(1,1,1,256,1,true);wallGeometry.setAttribute('groundHeight',new THREE.Float32BufferAttribute(new Float32Array(wallGeometry.attributes.position.count),1));
 const wall=new THREE.Mesh(wallGeometry,new THREE.ShaderMaterial({vertexShader:cv,fragmentShader:cf,uniforms:currentUniforms,side:THREE.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true}));wall.frustumCulled=false;root.add(wall);
 const nextUniforms={nextCenterXZ:{value:new THREE.Vector2()},nextRadius:{value:75},lineWidth:{value:.24},dashLength:{value:1.2},gapLength:{value:.8},opacity:{value:.92}};
 const next=new THREE.Mesh(ringGeometry(),new THREE.ShaderMaterial({vertexShader:nv,fragmentShader:nf,uniforms:nextUniforms,transparent:true,depthWrite:false,side:THREE.DoubleSide}));next.frustumCulled=false;root.add(next);
 const linePositions=new Float32Array(512*3),lineGeometry=new THREE.BufferGeometry(),linePositionAttribute=new THREE.BufferAttribute(linePositions,3).setUsage(THREE.DynamicDrawUsage);lineGeometry.setAttribute('position',linePositionAttribute);
 const line=new THREE.LineLoop(lineGeometry,new THREE.LineBasicMaterial({color:'#76a7b2',transparent:true,opacity:.85}));line.frustumCulled=false;root.add(line);
 const update=(radius,nextRadius,center=[0,0],nextCenter=[0,0])=>{
  currentUniforms.radius.value=Math.max(.05,radius);currentUniforms.centerXZ.value.set(...center);nextUniforms.nextRadius.value=Math.max(.05,nextRadius);nextUniforms.nextCenterXZ.value.set(...nextCenter);wall.visible=line.visible=radius>.1;next.visible=nextRadius>.1;
  for(const [mesh,r,c,width]of [[wall,radius,center,0],[next,nextRadius,nextCenter,.24]]){const pos=mesh.geometry.attributes.position,uv=mesh.geometry.attributes.uv,attr=mesh.geometry.attributes.groundHeight;for(let i=0;i<pos.count;i++){const rr=r+(width?(uv.getY(i)-.5)*width:0);attr.setX(i,heightAt(c[0]+pos.getX(i)*rr,c[1]+pos.getZ(i)*rr));}attr.needsUpdate=true;}
  for(let i=0;i<512;i++){const a=i/512*Math.PI*2,x=center[0]+Math.cos(a)*radius,z=center[1]+Math.sin(a)*radius,o=i*3;linePositions[o]=x;linePositions[o+1]=heightAt(x,z)+.035;linePositions[o+2]=z;}linePositionAttribute.needsUpdate=true;
 };
 update(110,75);return {root,update,tick:time=>{currentUniforms.time.value=time;},reduced:value=>{currentUniforms.effectStrength.value=value?.15:1;}};
}
