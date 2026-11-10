import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {WEAPONS,WEAPON_IDS} from '../src/game/fps/weapons.js';
import {getFirearmAppearance} from '../src/game/fps/firearm-appearance.js';
import {createRifleAsset} from '../src/game/fps/rifle-view.js';
// @covers assets/fps/arsenal-manifest.json
// @covers frontend/public/fps-assets/
// @covers tools/fps/build_lasers.py
const balance = { sniper: { magazineSize: 3 }, flamethrower: { damage: 6 }, dmr: { magazineSize: 5 }, lmg: { magazineSize: 100, damage: 11.2, wallDamage: 28, penetration: { maxThickness: 1.25, damageScale: .65 } }, auto_shotgun: { magazineSize: 10 } };
const baseline=JSON.parse(await readFile(new URL('./fixtures/fps-original-eighteen.json',import.meta.url)));
const manifest=JSON.parse(await readFile(new URL('../../assets/fps/arsenal-manifest.json',import.meta.url)));
const added=['laser_pistol','laser_smg','laser_carbine','laser_rifle','laser_marksman','laser_sniper','laser_scattergun','laser_lmg','laser_lance','laser_repeater'];
const snapshot=(id,phase='ready',reloadProgress=0,transition=null)=>({player:{vx:0,vz:0,yaw:0,pitch:0,grounded:true},rifle:{weaponId:id,phase,reloadProgress,transition,magazine:phase==='reloading'?0:WEAPONS[id].magazineSize,reserve:WEAPONS[id].reserve}});
async function asset(id){const bytes=await readFile(new URL('../public'+WEAPONS[id].assetUrl,import.meta.url));return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');}
test('eighteen existing profiles retain prior fields alongside machine gun penetration',async()=>{
 assert.deepEqual(WEAPON_IDS.slice(0,18),baseline.ids);
 for(const id of baseline.ids){
  assert.deepEqual({...WEAPONS[id],assetUrl:baseline.definitions[id].assetUrl},{...baseline.definitions[id],...(balance[id]||{})},id);
  assert.deepEqual(getFirearmAppearance(id)??null,baseline.appearances[id],id);
  const bytes=await readFile(new URL('../public'+baseline.definitions[id].assetUrl,import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),baseline.assets[id].sha256,id);
  assert.deepEqual(manifest.weapons.find(w=>w.id===id),baseline.manifest.find(w=>w.id===id),id);
 }
});
test('exactly ten laser assets extend the complete twenty-eight weapon registry',()=>{
 assert.equal(WEAPON_IDS.length,31);assert.deepEqual(WEAPON_IDS.slice(18,28),added);
 assert.deepEqual(manifest.weapons.map(w=>w.id),WEAPON_IDS.slice(0,28));
 assert.equal(new Set(manifest.weapons.map(w=>w.id)).size,28);
 for(const id of added){const e=manifest.weapons.find(w=>w.id===id),w=WEAPONS[id];assert.equal(e.path,`/fps-assets/dongle-${id}-v1.glb`);assert.equal(e.magazine_capacity,w.magazineSize);assert.equal(e.reserve_ammo,w.reserve);assert.equal(e.reload_seconds,w.reloadSeconds);}
});
for(const id of added)test(`${id} has connected luminous geometry, cell reload, aligned ADS and complete switch clips`,async()=>{
 const gltf=await asset(id),meshes=[];
 assert.deepEqual(gltf.animations.map(c=>c.name).sort(),['Equip','Holster','Reload']);
 for(const name of ['Equip','Holster']){const c=gltf.animations.find(c=>c.name===name);assert.ok(Math.abs(c.duration-.25)<1e-5);assert.ok(c.tracks.every(t=>t.name.startsWith('equip_pivot.')));}
 assert.ok(Math.abs(gltf.animations.find(c=>c.name==='Reload').duration-WEAPONS[id].reloadSeconds)<1e-5);
 gltf.scene.traverse(n=>{if(n.isMesh)meshes.push(n);assert.ok(!/hand_right|hand_support|finger|wrist|sleeve/i.test(n.name));});assert.ok(meshes.length>=12);
 assert.ok(meshes.some(m=>[].concat(m.material).some(mat=>mat.emissive&&mat.emissive.getHex()!==0)),id+' luminous emitter');
 gltf.scene.updateMatrixWorld(true);
 const visible=meshes.filter(mesh=>new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3()).length()>1e-8);
 const boxes=visible.map(m=>new THREE.Box3().setFromObject(m)),volumes=boxes.map(b=>{const s=b.getSize(new THREE.Vector3());return s.x*s.y*s.z;});
 const seed=volumes.indexOf(Math.max(...volumes)),connected=new Set([seed]),queue=[seed];
 for(let i=0;i<queue.length;i++){const box=boxes[queue[i]].clone().expandByScalar(.006);for(let j=0;j<boxes.length;j++)if(!connected.has(j)&&box.intersectsBox(boxes[j])){connected.add(j);queue.push(j);}}
 assert.equal(connected.size,visible.length,`${id} disconnected ready parts: ${visible.filter((_,i)=>!connected.has(i)).map(m=>m.name).join(', ')}`);
 const view=createRifleAsset(gltf).create({weaponId:id}),camera=new THREE.PerspectiveCamera(62,16/9,.01,10);camera.add(view.root);
 for(let i=0;i<20;i++)view.update(snapshot(id),{aimHeld:true},.05);
 const ready=view.inspect(camera);assert.equal(ready.ads,1);assert.ok(ready.sights.every(p=>Math.abs(p[0])<1e-6&&Math.abs(p[1])<1e-6));
 const base=ready.parts.magazine.position;
 view.update(snapshot(id,'reloading',.45),{},0);assert.ok(new THREE.Vector3(...base).distanceTo(new THREE.Vector3(...view.inspect(camera).parts.magazine.position))>.035);
 view.update(snapshot(id,'reloading',1),{},0);assert.ok(new THREE.Vector3(...base).distanceTo(new THREE.Vector3(...view.inspect(camera).parts.magazine.position))<1e-5);
 for(const phase of ['Holster','Equip']){
  const transition=phase==='Holster'?{fromId:id,toId:'rifle',progress:.5}:{fromId:'rifle',toId:id,progress:.5};
  view.update(snapshot(id,'switching',0,transition),{},0);view.root.updateWorldMatrix(true,true);
  let highest=-Infinity;
  view.root.traverse(n=>{if(n.isMesh&&n.visible&&n.name!=='fps-muzzle-flash'){const b=new THREE.Box3().setFromObject(n);for(const x of[b.min.x,b.max.x])for(const y of[b.min.y,b.max.y])for(const z of[b.min.z,b.max.z])highest=Math.max(highest,new THREE.Vector3(x,y,z).project(camera).y);}});
  assert.ok(highest< -1,`${id} ${phase} hidden, highest ${highest}`);
 }
 view.dispose();
});
