import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {buildDrawnBlaster} from '../game/minigames/drawnBlaster.js';
import {setBattleTerrain} from '../game/minigames/battleTerrain.js';
import {battlePositionBlocked} from '../game/minigames/battleObstacles.js';

export const ASSET_BASE='/battle-assets/';
export async function readAsset(path){const response=await fetch(ASSET_BASE+path);if(!response.ok)throw new Error(`${path} (${response.status})`);return response.json();}
const UP=new THREE.Vector3(0,1,0);
const matrix=new THREE.Matrix4();
const quaternion=new THREE.Quaternion();
const tmpPosition=new THREE.Vector3(),tmpScale=new THREE.Vector3(),tmpColor=new THREE.Color();

export function createHeightSampler(data){
 const {grid,step_m,origin_xz,heights}=data;
 const sample=(x,z,values=heights)=>{
  const gx=THREE.MathUtils.clamp((x-origin_xz[0])/step_m,0,grid-1.00001),gz=THREE.MathUtils.clamp((z-origin_xz[1])/step_m,0,grid-1.00001);
  const ix=Math.floor(gx),iz=Math.floor(gz),fx=gx-ix,fz=gz-iz,a=iz*grid+ix;
  const h00=values[a],h10=values[a+grid],h01=values[a+1],h11=values[a+grid+1];
  return fz>=fx?h00+(h10-h00)*fz+(h11-h10)*fx:h00+(h01-h00)*fx+(h11-h01)*fz;
 };
 return {heightAt:(x,z)=>sample(x,z),roadAt:(x,z)=>sample(x,z,data.road),normalAt:(x,z)=>new THREE.Vector3(-(sample(x+.25,z)-sample(x-.25,z))/.5,1,-(sample(x,z+.25)-sample(x,z-.25))/.5).normalize()};
}

export function terrainGeometry(data){
 const n=data.grid,total=n*n,positions=new Float32Array(total*3),uvs=new Float32Array(total*2),weights=new Float32Array(total*2);
 for(let r=0;r<n;r++)for(let c=0;c<n;c++){
  const i=r*n+c,x=data.origin_xz[0]+c*data.step_m,z=data.origin_xz[1]+r*data.step_m;
  positions.set([x,data.heights[i],z],i*3);uvs.set([x,-z],i*2);weights.set([data.road[i],data.wet[i]],i*2);
 }
 const indices=new Uint32Array((n-1)*(n-1)*6);let index=0;
 for(let r=0;r<n-1;r++)for(let c=0;c<n-1;c++){const a=r*n+c;indices.set([a,a+n,a+n+1,a,a+n+1,a+1],index);index+=6;}
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setAttribute('uv',new THREE.BufferAttribute(uvs,2));geometry.setAttribute('aGroundWeights',new THREE.BufferAttribute(weights,2));geometry.setIndex(new THREE.BufferAttribute(indices,1));geometry.computeVertexNormals();geometry.computeBoundingSphere();return geometry;
}

export async function terrainMaterial(renderer){
 const loader=new THREE.TextureLoader(),maps={},terrainDetail={value:1};
 await Promise.all(['grass','gravel','mud'].flatMap(kind=>['basecolor','roughness','normal'].map(async channel=>{
  const tex=await loader.loadAsync(ASSET_BASE+`terrain/${kind}_${channel}.jpg`);
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.anisotropy=Math.min(8,renderer?.capabilities.getMaxAnisotropy()??4);
  tex.colorSpace=channel==='basecolor'?THREE.SRGBColorSpace:THREE.NoColorSpace;
  maps[kind+'_'+channel]=tex;
 })));
 const material=new THREE.MeshStandardMaterial({map:maps.grass_basecolor,normalMap:maps.grass_normal,normalScale:new THREE.Vector2(.38,.38),roughness:1});
 material.name='Arena shared metre-scale layered PBR';
 material.onBeforeCompile=shader=>{
  for(const [key,value]of Object.entries(maps))shader.uniforms['u_'+key]={value};shader.uniforms.u_terrain_detail=terrainDetail;
  const common='varying vec2 vArenaUV; varying vec2 vArenaWeights;';
  shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>\nattribute vec2 aGroundWeights; ${common}`).replace('#include <begin_vertex>',`#include <begin_vertex>\nvArenaUV=vec2(position.x,-position.z);vArenaUV+=1.8*vec2(sin(vArenaUV.y*.17+sin(vArenaUV.x*.11)),cos(vArenaUV.x*.13+sin(vArenaUV.y*.09)));vNormalMapUv=vArenaUV/2.51;vArenaWeights=aGroundWeights;`);
  const uniforms=Object.keys(maps).map(key=>'uniform sampler2D u_'+key+';').join('\n')+'\nuniform float u_terrain_detail;';
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>\n${common}\n${uniforms}`);
  const sampler=channel=>`mix(mix(texture2D(u_grass_${channel},vArenaUV/2.51),texture2D(u_gravel_${channel},vArenaUV/3.0),vArenaWeights.x),texture2D(u_mud_${channel},vArenaUV/1.3),vArenaWeights.y)`;
  shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`vec4 arenaColor;if(u_terrain_detail<.5){arenaColor=texture2D(u_grass_basecolor,vArenaUV/2.51);arenaColor.rgb*=mix(mix(vec3(1.0),vec3(.74,.72,.67),vArenaWeights.x),vec3(.58,.50,.42),vArenaWeights.y);}else{arenaColor=${sampler('basecolor')};}diffuseColor *= arenaColor;float macroTone=.93+.08*sin(vArenaUV.x*.035+sin(vArenaUV.y*.04))+.045*sin(vArenaUV.y*.075+vArenaUV.x*.025);diffuseColor.rgb*=mix(1.0,.70,vArenaWeights.y)*macroTone;`);
  shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`float roughnessFactor=1.0;if(u_terrain_detail>=.5)roughnessFactor=mix(${sampler('roughness')}.g,.28,vArenaWeights.y*.65);`);
  shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`if(u_terrain_detail>=.5){vec3 mapN=${sampler('normal')}.xyz*2.0-1.0;mapN.xy*=normalScale;normal=normalize(tbn*normalize(mapN));}`);
 };
 material.customProgramCacheKey=()=> 'arena-layered-pbr-2';
 material.userData.terrainMaps=Object.values(maps);material.userData.terrainDetail=terrainDetail;
 return material;
}

export function applyTerrainDetail(material,detail=1){const uniform=material?.userData?.terrainDetail;if(uniform)uniform.value=detail>=.5?1:0;}

function instances(group,prototype,placements,name){
 prototype.updateMatrixWorld(true);
 const parts=[];
 prototype.traverse(part=>{
  if(!part.isMesh)return;
  const instanced=new THREE.InstancedMesh(part.geometry,part.material,placements.length);instanced.name=name+'/'+part.name;
  const mats=Array.isArray(part.material)?part.material:[part.material];instanced.castShadow=!mats.some(m=>m.transparent);instanced.receiveShadow=true;
  placements.forEach((p,i)=>{
   quaternion.setFromAxisAngle(UP,p.rotationY||0);tmpPosition.set(p.x,p.y,p.z);tmpScale.setScalar(p.scale||1);
   matrix.compose(tmpPosition,quaternion,tmpScale).multiply(part.matrixWorld);instanced.setMatrixAt(i,matrix);
  });instanced.userData.sourceMatrix=part.matrixWorld.clone();instanced.instanceMatrix.needsUpdate=true;instanced.computeBoundingSphere();group.add(instanced);parts.push(instanced);
 });return parts;
}

export function spatialChunks(placements,cellSize=48){
 const cells=new Map();
 for(const placement of placements){const x=Math.floor(placement.x/cellSize),z=Math.floor(placement.z/cellSize),key=x+':'+z;let cell=cells.get(key);if(!cell){cell={key,center:{x:(x+.5)*cellSize,z:(z+.5)*cellSize},placements:[]};cells.set(key,cell);}cell.placements.push(placement);}
 return [...cells.values()];
}

export function treeLodChanges(placements,states,camera,distance=38,changed=[]){
 changed.length=0;for(let i=0;i<placements.length;i++){const p=placements[i],distant=Math.hypot(camera.position.x-p.x,camera.position.z-p.z)>distance?1:0;if(states[i]===distant)continue;states[i]=distant;changed.push(i);}return changed;
}

export function scatterChunks(group,geometry,material,placements,name){
 const meshes=[];
 for(const cell of spatialChunks(placements)){const mesh=new THREE.InstancedMesh(geometry,material,cell.placements.length);mesh.name=`${name}/cell-${cell.key}`;mesh.userData.spatialChunk=cell.key;
  cell.placements.forEach((p,i)=>{quaternion.setFromAxisAngle(UP,p.rotationY||0);tmpScale.set(...(Array.isArray(p.scale)?p.scale:[p.scale,p.scale,p.scale]));matrix.compose(tmpPosition.set(p.x,p.y,p.z),quaternion,tmpScale);mesh.setMatrixAt(i,matrix);if(p.color)mesh.setColorAt(i,tmpColor.setHSL(...p.color));});mesh.userData.fullCount=cell.placements.length;mesh.computeBoundingSphere();group.add(mesh);meshes.push(mesh);
 }return meshes;
}

export function applyScatterDensity(meshes,density=1){for(const mesh of meshes)mesh.count=Math.max(0,Math.min(mesh.userData.fullCount,Math.ceil(mesh.userData.fullCount*density)));}

async function stamp(group,texture,x,z,width,depth,heightAt){
 const geometry=new THREE.PlaneGeometry(width,depth,12,12);geometry.rotateX(-Math.PI/2);
 const pos=geometry.attributes.position;for(let i=0;i<pos.count;i++){const px=pos.getX(i)+x,pz=pos.getZ(i)+z;pos.setXYZ(i,px,heightAt(px,pz)+.023,pz);}geometry.computeVertexNormals();
 const map=await new THREE.TextureLoader().loadAsync(ASSET_BASE+texture);map.colorSpace=THREE.SRGBColorSpace;
 const material=new THREE.MeshStandardMaterial({map,transparent:true,opacity:.72,depthWrite:false,roughness:1,polygonOffset:true,polygonOffsetFactor:-1});
 const mesh=new THREE.Mesh(geometry,material);mesh.name=texture;mesh.receiveShadow=true;group.add(mesh);
}

function makeScatter(group,layout,heights){
 let state=71243;const rand=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
 const grassGeometry=new THREE.BufferGeometry();const positions=[];
 for(let blade=0;blade<3;blade++){
  const angle=blade*Math.PI/3,cs=Math.cos(angle),sn=Math.sin(angle),w=.010,h=.23;
  const points=[[-w,0,0],[w,0,0],[-w*.45,h*.55,.035],[w*.45,h*.55,.035],[.035,h,.085]];
  for(const index of [0,1,3,0,3,2,2,3,4]){const [x,y,z]=points[index];positions.push(x*cs-z*sn,y,x*sn+z*cs);}
 }
 grassGeometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));grassGeometry.computeVertexNormals();
 const accepted=[];
 for(let i=0;i<5500;i++){
  const x=(rand()-.5)*214,z=(rand()-.5)*214;if(heights.roadAt(x,z)>.25||Math.sin(x/7)*Math.cos(z/9)<-.1)continue;
  if(battlePositionBlocked(x,z)||(layout.environment?.pois||[]).some(p=>Math.abs(x-p.x)<p.width/2+.5&&Math.abs(z-p.z)<p.depth/2+.5))continue;
  accepted.push({x,z,y:heights.heightAt(x,z),rotationY:rand()*Math.PI,scale:.4+rand()*.8});
 }
 for(const p of accepted)p.color=[.17+rand()*.05,.12+rand()*.13,.20+rand()*.12];
 const grass=scatterChunks(group,grassGeometry,new THREE.MeshStandardMaterial({color:'#72734c',roughness:.97,side:THREE.DoubleSide}),accepted,'Display-only shoulder grass');
 const rocks=[];for(let i=0;i<500;i++){const x=(rand()-.5)*212,z=(rand()-.5)*212,s=(layout.environment?.pois||[]).some(p=>Math.abs(x-p.x)<p.width/2&&Math.abs(z-p.z)<p.depth/2)?0:.025+rand()*.09;rocks.push({x,z,y:heights.heightAt(x,z)+s*.35,rotationY:rand()*6.28,scale:[s,s*.55,s*.8]});}
 const gravel=scatterChunks(group,new THREE.IcosahedronGeometry(1,0),new THREE.MeshStandardMaterial({color:'#888373',roughness:.95}),rocks,'Display-only loose gravel');return [...grass,...gravel];
}

export async function createWorld(renderer,onProgress=()=>{},{populateLoot=true}={}){
 const [layout,field,arts,pickups,manifest]=await Promise.all(['exports/arena_layout.json','exports/arena_heightfield.json','exports/default_guns.json','exports/pickup_guns.json','manifest.json'].map(readAsset));
 onProgress('지형과 실제 배치 읽음');
 setBattleTerrain(field);
 const heights=createHeightSampler(field),group=new THREE.Group(),loader=new GLTFLoader();group.name='Whole arena';
 const names={wood:'cover_wood_01',metal:'cover_metal_01',concrete:'cover_concrete_01',materials:'cover_materials_01',boundary_panel:'boundary_panel_01',boundary_post:'boundary_post_01',boundary_corner:'boundary_corner_01',ammo:'ammo_box_01',heal:'heal_pack_01',chip:'upgrade_chip_01',supply:'supply_crate_01'};
 const prototypes={},materialPool=new Map();let loaded=0;
 const environmentKit=layout.environment?await readAsset(layout.environment.kit):null;
 if(environmentKit)for(const name of Object.keys(environmentKit.models))names['env_'+name]='env_'+name;
 await Promise.all(Object.entries(names).map(async([key,name])=>{const file=environmentKit?.models[key.slice(4)]?.runtimeFile||'exports/'+name+'.glb';const prototype=(await loader.loadAsync(ASSET_BASE+file)).scene;prototype.traverse(o=>{if(!o.isMesh)return;const pooled=[].concat(o.material).map(material=>{if(material.name.startsWith('MAT_P3_')){const existing=materialPool.get(material.name);if(existing&&existing!==material){for(const value of new Set(Object.values(material)))if(value?.isTexture)value.dispose();material.dispose();return existing;}materialPool.set(material.name,material);}for(const value of Object.values(material))if(value?.isTexture)value.anisotropy=Math.min(8,renderer?.capabilities.getMaxAnisotropy()??4);if(material.alphaTest>0){material.alphaToCoverage=true;material.shadowSide=THREE.DoubleSide;}return material;});o.material=Array.isArray(o.material)?pooled:pooled[0];});prototypes[key]=prototype;onProgress(`모델 ${++loaded}/${Object.keys(names).length}`);}));
 const terrain=new THREE.Mesh(terrainGeometry(field),await terrainMaterial(renderer));terrain.name='Actual display height surface';terrain.receiveShadow=true;group.add(terrain);
 const coverMeshes=[];for(const kind of ['wood','metal','concrete','materials'])coverMeshes.push(...instances(group,prototypes[kind],layout.covers.filter(c=>c.variant===kind),'cover-'+kind));
 for(const [key,kind]of [['panels','boundary_panel'],['posts','boundary_post'],['corners','boundary_corner']])instances(group,prototypes[kind],layout.boundary[key],kind);
 const treeLayers=[];
 if(environmentKit)for(const name of Object.keys(environmentKit.models).filter(n=>!n.endsWith('_lod1'))){
  const placed=layout.environment.placements.filter(p=>p.model===name);if(!placed.length)continue;
  const parts=instances(group,prototypes['env_'+name],placed,'environment/'+name);coverMeshes.push(...parts.filter(p=>!p.name.includes('leaves')));
  if(name.endsWith('_tree')){const far=instances(group,prototypes['env_'+name+'_lod1'],placed,'environment/'+name+'/lod1'),states=new Int8Array(placed.length);states.fill(-1);treeLayers.push({placed,near:parts,far,states,changed:[]});}
 }
 let lastEnvironmentUpdate=-Infinity;
 function updateEnvironment(camera){const now=performance.now();if(now-lastEnvironmentUpdate<350)return;lastEnvironmentUpdate=now;
  for(const layer of treeLayers){const changed=treeLodChanges(layer.placed,layer.states,camera,38,layer.changed);if(!changed.length)continue;const partial=changed.length<=8;for(const [parts,far]of [[layer.near,false],[layer.far,true]])for(const mesh of parts){mesh.instanceMatrix.clearUpdateRanges();for(const i of changed){const p=layer.placed[i];quaternion.setFromAxisAngle(UP,p.rotationY);matrix.compose(tmpPosition.set(p.x,p.y,p.z),quaternion,tmpScale.setScalar(layer.states[i]===(far?1:0)?(p.scale||1):0)).multiply(mesh.userData.sourceMatrix);mesh.setMatrixAt(i,matrix);if(partial)mesh.instanceMatrix.addUpdateRange(i*16,16);}mesh.instanceMatrix.needsUpdate=true;}}
 }
 const guns={};
 for(const category of ['pistol','rifle','shotgun']){
  const built=buildDrawnBlaster(arts[category]);guns[category]=built;
  const display=built.mesh.clone();display.geometry=built.mesh.geometry.clone();display.rotation.z=Math.PI/2;display.updateMatrix();display.geometry.applyMatrix4(display.matrix);display.rotation.set(0,0,0);display.updateMatrix();
  display.geometry.computeBoundingBox();const box=display.geometry.boundingBox,center=box.getCenter(new THREE.Vector3()),span=Math.max(box.max.x-box.min.x,box.max.z-box.min.z);const scale=pickups.presets[category].targetSpanM/span;
  display.geometry.translate(-center.x,-box.min.y,-center.z);display.geometry.scale(scale,scale,scale);
  const root=new THREE.Group();root.add(display);
  if(populateLoot)instances(group,root,layout.sampleLoot.filter(i=>i.type==='gun'&&i.category===category).map(i=>({...i,y:heights.heightAt(i.x,i.z)+.025,rotationY:.35})),'gun-'+category);
 }
 const ammoVariants={};
 for(const category of ['pistol','rifle','shotgun']){
  const root=prototypes.ammo.clone(true);const tex=await new THREE.TextureLoader().loadAsync(ASSET_BASE+`textures/ammo_${category}_basecolor.png`);tex.colorSpace=THREE.SRGBColorSpace;tex.flipY=false;
  root.traverse(obj=>{if(obj.isMesh){obj.material=obj.material.clone();obj.material.map=tex;}});ammoVariants[category]=root;
  if(populateLoot)instances(group,root,layout.sampleLoot.filter(i=>i.type==='ammo'&&i.category===category).map(i=>({...i,y:heights.heightAt(i.x,i.z)+.012})),'ammo-'+category);
 }
 if(populateLoot)for(const [type,kind]of [['heal','heal'],['chip','chip']])instances(group,prototypes[kind],layout.sampleLoot.filter(i=>i.type===type).map(i=>({...i,y:heights.heightAt(i.x,i.z)+.012})),kind);
 await Promise.all([...layout.spawns.map(p=>stamp(group,p.texture,p.positionXZ[0],p.positionXZ[1],2,2,heights.heightAt)),stamp(group,'textures/supply_pad_basecolor.png',0,8,4,4,heights.heightAt)]);
 const scatter=makeScatter(group,layout,heights);
 const colliders=new THREE.Group();colliders.name='Authoritative cover footprints, shown on display terrain';colliders.visible=false;
 for(const c of layout.covers){const helper=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(c.width,c.height,c.depth)),new THREE.LineBasicMaterial({color:'#e6b85c'}));helper.position.set(c.x,c.y+c.height/2,c.z);colliders.add(helper);}group.add(colliders);
 for(const c of layout.blockers||[]){const helper=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(c.width,c.height,c.depth)),new THREE.LineBasicMaterial({color:c.kind==='building'?'#dcaa67':'#76a7b2',transparent:true,opacity:.6}));helper.position.set(c.x,c.baseY+c.height/2,c.z);colliders.add(helper);}
 const supply=prototypes.supply.clone(true);supply.position.set(0,layout.supply.y+.02,8);supply.visible=false;
 supply.traverse(obj=>{if(obj.isMesh){obj.material=obj.material.clone();obj.material.transparent=true;obj.material.opacity=.45;obj.material.depthWrite=false;}});group.add(supply);
 return {group,terrain,prototypes,ammoVariants,guns,arts,layout,field,manifest,heights,colliders,supply,coverMeshes,updateEnvironment,setQuality:profile=>{applyScatterDensity(scatter,profile?.scatter??1);applyTerrainDetail(terrain.material,profile?.terrain??1);}};
}
