import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {WEAPONS,WEAPON_IDS} from '../src/game/fps/weapons.js';
import {createRifleAsset} from '../src/game/fps/rifle-view.js';
import {getFirearmAppearance} from '../src/game/fps/firearm-appearance.js';
// @covers assets/fps/arsenal-manifest.json
// @covers assets/fps/playful-v2-manifest.json
// @covers assets/fps/pocket-v3-manifest.json
// @covers frontend/public/fps-assets/
// @covers tools/fps/build_rifle.py
const balance = { sniper: { magazineSize: 3 }, flamethrower: { damage: 6 }, dmr: { magazineSize: 5 }, lmg: { magazineSize: 100, damage: 11.2, wallDamage: 28, penetration: { maxThickness: 1.25, damageScale: .65 } }, auto_shotgun: { magazineSize: 10 } };
const baselineWeaponMagazine = (id, current) => ({ dmr: 10, lmg: 60, auto_shotgun: 12 })[id] ?? current;
const baseline=JSON.parse(await readFile(new URL('./fixtures/fps-original-eight.json',import.meta.url)));
const frozen=JSON.parse(await readFile(new URL('../../assets/fps/blueprint-inventory.json',import.meta.url)));
const manifest=JSON.parse(await readFile(new URL('../../assets/fps/arsenal-manifest.json',import.meta.url)));
const playful=JSON.parse(await readFile(new URL('../../assets/fps/playful-v2-manifest.json',import.meta.url)));
const pocket=JSON.parse(await readFile(new URL('../../assets/fps/pocket-v3-manifest.json',import.meta.url)));
const allWeapons=[...manifest.weapons,...playful.weapons.map(entry=>pocket.weapons.find(item=>item.id===entry.id)||entry)];
const added=['carbine','ak_rifle','bullpup','dmr','lmg','micro_smg','pdw','heavy_pistol','revolver','auto_shotgun'];
async function asset(id){const bytes=await readFile(new URL('../public'+WEAPONS[id].assetUrl,import.meta.url));return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');}
const snapshot=(id,phase='ready',reloadProgress=0,transition=null)=>({player:{vx:0,vz:0,yaw:0,pitch:0,grounded:true},rifle:{weaponId:id,phase,reloadProgress,transition,magazine:phase==='reloading'?0:WEAPONS[id].magazineSize,reserve:WEAPONS[id].reserve}});
test('the original eight weapon profiles, GLBs and manifest entries remain exactly unchanged',async()=>{
 for(const[id,definition]of Object.entries(baseline.definitions)){
  assert.deepEqual({...WEAPONS[id],assetUrl:definition.assetUrl},{...definition,...(balance[id]||{})},id);
  const bytes=await readFile(new URL('../public'+definition.assetUrl,import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),baseline.assets[id].sha256,id);
  assert.deepEqual(manifest.weapons.find(w=>w.id===id),baseline.manifest.find(w=>w.id===id),id);
 }
});
test('historical manifests retain all 31 unique IDs and frozen original paths',()=>{
 assert.equal(allWeapons.length,WEAPON_IDS.length);assert.equal(new Set(allWeapons.map(w=>w.id)).size,WEAPON_IDS.length);
 assert.deepEqual(allWeapons.map(w=>w.id),WEAPON_IDS);
 for(const entry of allWeapons)assert.equal(entry.path,frozen.records.find(record=>record.id===entry.id).url,entry.id);
 for(const id of added){const entry=manifest.weapons.find(w=>w.id===id),rule=WEAPONS[id];assert.equal(entry.magazine_capacity,balance[id] ? baselineWeaponMagazine(id, rule.magazineSize) : rule.magazineSize);assert.equal(entry.reserve_ammo,rule.reserve);assert.equal(entry.reload_seconds,rule.reloadSeconds);}
});
test('new compact and heavy firearm feedback follows their roles while old effects stay separate',()=>{
 assert.ok(WEAPONS.micro_smg.visualRecoil<WEAPONS.revolver.visualRecoil);
 assert.ok(WEAPONS.pdw.cameraRecoil<WEAPONS.heavy_pistol.cameraRecoil);
 assert.ok(getFirearmAppearance('micro_smg').casing[1]<getFirearmAppearance('ak_rifle').casing[1]);
 assert.equal(getFirearmAppearance('auto_shotgun').casingColor,getFirearmAppearance('shotgun').casingColor);
 assert.equal(getFirearmAppearance('revolver').casing,null);
});
for(const id of added)test(`${id} has real geometry, centered sights and compatible authored reload/switch clips`,async()=>{
 const gltf=await asset(id),clips=gltf.animations;
 assert.deepEqual(clips.map(c=>c.name).sort(),['Equip','Holster','Reload']);
 assert.ok(Math.abs(clips.find(c=>c.name==='Reload').duration-WEAPONS[id].reloadSeconds)<1e-5);
 for(const name of ['Equip','Holster']){const clip=clips.find(c=>c.name===name);assert.ok(Math.abs(clip.duration-.25)<1e-5);assert.ok(clip.tracks.every(t=>t.name.startsWith('equip_pivot.')));}
 const meshes=[];gltf.scene.traverse(n=>{if(n.isMesh)meshes.push(n);assert.ok(!/hand_right|hand_support|finger|wrist|sleeve/i.test(n.name));});assert.ok(meshes.length>=10);
 gltf.scene.updateMatrixWorld(true);
 const visible=meshes.filter(mesh=>new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3()).length()>1e-8);
 const boxes=visible.map(mesh=>new THREE.Box3().setFromObject(mesh));
 const volumes=boxes.map(box=>{const size=box.getSize(new THREE.Vector3());return size.x*size.y*size.z;});
 const seed=volumes.indexOf(Math.max(...volumes)),connected=new Set([seed]),frontier=[seed];
 for(let i=0;i<frontier.length;i++){
  const contact=boxes[frontier[i]].clone().expandByScalar(.006);
  for(let j=0;j<boxes.length;j++)if(!connected.has(j)&&contact.intersectsBox(boxes[j])){connected.add(j);frontier.push(j);}
 }
 assert.equal(connected.size,visible.length,`${id} ready parts must join the assembly within 6 mm: ${visible.filter((_,i)=>!connected.has(i)).map(n=>n.name).join(', ')}`);
 const factory=createRifleAsset(gltf),view=factory.create({weaponId:id}),camera=new THREE.PerspectiveCamera(62,16/9,.01,10);camera.add(view.root);
 for(let i=0;i<20;i++)view.update(snapshot(id),{aimHeld:true},.05);
 const ready=view.inspect(camera);assert.equal(ready.ads,1);assert.ok(ready.sights.every(p=>Math.abs(p[0])<1e-6&&Math.abs(p[1])<1e-6));
 const base=ready.parts.magazine.position;
 view.update(snapshot(id,'reloading',.45),{},0);
 const moving=view.inspect(camera).parts.magazine.position;assert.ok(new THREE.Vector3(...base).distanceTo(new THREE.Vector3(...moving))>.02);
 if(id==='pdw')assert.ok(moving[1]>base[1]+.04,'top magazine lifts');
 if(id==='lmg')assert.ok(Math.abs(moving[0]-base[0])>.04,'side box moves sideways');
 view.update(snapshot(id,'reloading',1),{},0);assert.ok(new THREE.Vector3(...base).distanceTo(new THREE.Vector3(...view.inspect(camera).parts.magazine.position))<1e-5);
 for(const[phase,progress]of [['Holster',.5],['Equip',.5]]){
  const other=id==='carbine'?'rifle':'carbine',transition=phase==='Holster'?{fromId:id,toId:other,progress}:{fromId:other,toId:id,progress};
  view.update(snapshot(id,'switching',0,transition),{},0);view.root.updateWorldMatrix(true,true);
  let highest=-Infinity;
  view.root.traverse(n=>{if(n.isMesh&&n.visible&&n.name!=='fps-muzzle-flash'){const box=new THREE.Box3().setFromObject(n);for(const x of[box.min.x,box.max.x])for(const y of[box.min.y,box.max.y])for(const z of[box.min.z,box.max.z])highest=Math.max(highest,new THREE.Vector3(x,y,z).project(camera).y);}});
  assert.ok(highest < -1,`${id} ${phase} completely below frame, highest ${highest}`);
 }
 view.dispose();
});
