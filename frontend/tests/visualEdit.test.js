import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { instantiateVehicleModel, applyVehicleAppearance, readAppView, getVehiclePaintCapability,disposeVehicleSourceMaterials } from '../src/game/vehicleAppearance.js';
import { RemoteCar } from '../src/game/remoteCars.js';
import { bodyTop } from '../src/game/driverSeat.js';
import { toonify, fitBody } from '../src/game/myVehicle.js';
import { createSeatSession, seatAnchor } from '../src/game/seatEdit.js';
import { validateVisual, readVisual, visualCommandValue } from '../src/game/visualEdit.js';
import { surfaceVisible } from '../src/game/visualModel.js';
import { saveVehicleSeat } from '../src/api/vehicleApi.js';
import { invalidateSession } from '../src/api/v1.js';

const seat={schemaVersion:1,position:[0,1,0],yawDegrees:0,avatarScale:1};
const capability={schemaVersion:1,primaryPaint:'material-role-v1',visual:{bodyMaterials:['main-body'],wheelNodes:['front-wheel'],parts:{'roof-antenna':'지붕 안테나'}}};
const original={schemaVersion:1,paint:{primary:null},seat};
async function model(){const bytes=readFileSync(new URL('./fixtures/vehicle-explicit-parts.glb',import.meta.url));return new Promise((ok,no)=>new GLTFLoader().parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'',g=>ok(fitBody(toonify(g.scene))),no));}
function tagged(root,role){let result;root.traverse(n=>{if(n.userData.seoulislandEdit?.role===role)result=n;});return result;}
const color={type:'bodyColor',value:'#FF0000'}, wheel={type:'wheelScale',value:1.3,relative:false}, hide={type:'partVisibility',part:'roof-antenna',visible:false};

test('real GLB body paint leaves the window and other instances unchanged; reset restores original',async()=>{
  const source=await model(), a=instantiateVehicleModel(source),b=instantiateVehicleModel(source);
  assert.equal(getVehiclePaintCapability(source),'material-role-v1');
  const sourceMaterials=[],windowMaterials=[];source.traverse(n=>{if(n.isMesh)sourceMaterials.push(n.material);});
  a.traverse(n=>{if(n.isMesh && !n.material.userData.seoulislandOwnedMaterial)windowMaterials.push(n.material);});
  assert.ok(windowMaterials.length>=2);
  applyVehicleAppearance(a,{...original,paint:{primary:'#FF0000'}});
  let changed=0;a.traverse(n=>{const u=n.material?.userData.seoulislandPaint;if(u){changed++;assert.equal(u.uSiPaintEnabled.value,1);assert.deepEqual(u.uSiPrimary.value.toArray(),[1,0,0]);}});
  assert.equal(changed,1);
  for(const material of windowMaterials)assert.ok(sourceMaterials.includes(material));
  b.traverse(n=>{if(n.material?.userData.seoulislandPaint)assert.equal(n.material.userData.seoulislandPaint.uSiPaintEnabled.value,0);});
  applyVehicleAppearance(a,original);a.traverse(n=>{if(n.material?.userData.seoulislandPaint)assert.equal(n.material.userData.seoulislandPaint.uSiPaintEnabled.value,0);});
});

test('wheel scales around its actual mesh center without drifting seat, hidden parts or source instances',async()=>{
  const source=await model(), a=instantiateVehicleModel(source),b=instantiateVehicleModel(source);
  const target=tagged(a,'wheel'), other=tagged(b,'wheel'), part=tagged(a,'part');
  const initialPosition=target.position.clone(),initialScale=target.scale.clone();
  target.geometry.computeBoundingBox();const center=target.geometry.boundingBox.getCenter(new THREE.Vector3());
  a.updateWorldMatrix(true,true);const before=target.localToWorld(center.clone()), anchor=seatAnchor(a,seat).clone();
  const visual={schemaVersion:1,wheelScale:1.3,hiddenParts:['roof-antenna']};
  applyVehicleAppearance(a,{...original,visual});a.updateWorldMatrix(true,true);
  assert.ok(target.localToWorld(center.clone()).distanceTo(before)<1e-9);
  assert.ok(target.scale.distanceTo(initialScale.clone().multiplyScalar(1.3))<1e-9);
  assert.equal(part.visible,false);assert.equal(surfaceVisible(part,a),false);assert.equal(surfaceVisible(target,a),true);
  assert.ok(seatAnchor(a,seat).distanceTo(anchor)<1e-9);assert.ok(other.position.distanceTo(initialPosition)<1e-9);
  applyVehicleAppearance(a,{...original,visual});assert.ok(target.localToWorld(center.clone()).distanceTo(before)<1e-9);
  applyVehicleAppearance(a,original);assert.ok(target.position.distanceTo(initialPosition)<1e-9);assert.ok(target.scale.distanceTo(initialScale)<1e-9);assert.equal(part.visible,true);
});

test('names and fused mesh do not create edit capabilities; bad values, unknown ids and commands fail closed',()=>{
  const scene=new THREE.Group();const mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());mesh.name='body-wheel';scene.add(mesh);
  assert.equal(getVehiclePaintCapability(scene),'unsupported');
  for(const command of [color,wheel,hide])assert.throws(()=>visualCommandValue(command,null,null,{primaryPaint:'unsupported'}));
  for(const command of [{...color,value:'red'},{...color,vehicleId:'other'},{...wheel,value:NaN},{...wheel,value:Infinity},{...wheel,value:2},{...wheel,relative:'true'},{...hide,part:'other'},{...hide,visible:'false'},{type:'newPart'}])assert.throws(()=>visualCommandValue(command,null,null,capability));
  for(const value of [{schemaVersion:1,wheelScale:1e99,hiddenParts:[]},{schemaVersion:2,wheelScale:1,hiddenParts:[]},{schemaVersion:1,wheelScale:1,hiddenParts:['x','x']}]){assert.throws(()=>validateVisual(value));assert.equal(readVisual(value),null);}
});

test('seat and appearance share ordered history, explicit save, cancel/reset and persisted reconnect',async()=>{
  let writes=0,stored;
  const save=async(id,r,s,a)=>{writes++;stored=a;return{vehicleAssetId:id,appearanceRevision:r+1,appearance:a};};
  const session=createSeatSession({assetId:'a',revision:0,seat,appearance:original,editCapability:capability},save);
  session.command(color);session.command(wheel);session.command(hide);session.command({type:'yaw',value:0,relative:false});
  assert.equal(writes,0);assert.equal(session.get().primaryDraft,'#FF0000');assert.equal(session.get().visualDraft.hiddenParts[0],'roof-antenna');
  session.undo();assert.deepEqual(session.get().visualDraft.hiddenParts,[]);session.redo();assert.equal(session.get().visualDraft.hiddenParts.length,1);
  session.command({type:'visualReset'});assert.equal(session.get().primaryDraft,null);assert.equal(session.get().visualDraft,null);session.undo();
  await session.save();assert.equal(writes,1);assert.equal(session.get().past.length,0);assert.equal(session.dirty(),false);
  const again=createSeatSession({assetId:'a',revision:1,seat:stored.seat,appearance:stored,editCapability:capability},save);
  assert.equal(again.get().primaryDraft,'#FF0000');assert.equal(again.get().visualDraft.wheelScale,1.3);
  again.reset();again.command({type:'visualReset'});again.cancel();assert.deepEqual(again.appearance(),stored);
  assert.deepEqual(readAppView({v:1,r:1,p:stored.paint.primary,s:stored.seat,e:stored.visual}).appearance,stored);
});

test('late/duplicate responses, manual competition, reset/undo and vehicle or account switch never apply stale appearance',async()=>{
  for(const action of ['manual','undo','cancel','switch','logout']){
    let release,active=true,calls=0;
    const session=createSeatSession({assetId:'a',revision:0,seat,appearance:original,editCapability:capability},async()=>{},()=>active);
    session.command(wheel);
    const interpret=(id,body)=>{calls++;assert.equal(body.appearance.visual.wheelScale,1.3);return new Promise(resolve=>release=()=>resolve({vehicleAssetId:id,requestId:body.requestId,status:'ok',command:color}));};
    const pending=session.chat('차체 빨강',interpret);await session.chat('차체 빨강',interpret);assert.equal(calls,1);
    if(action==='manual')session.command(hide);if(action==='undo')session.undo();if(action==='cancel')session.cancel();if(action==='switch')session.dispose();if(action==='logout')active=false;
    const before=session.appearance();release();assert.equal(await pending,null);assert.deepEqual(session.appearance(),before);
  }
});

test('save failure/conflict preserves draft; requery does not discard it and successful retry establishes baseline',async()=>{
  let fail=true;
  const session=createSeatSession({assetId:'a',revision:0,seat,appearance:original,editCapability:capability},async(id,r,s,a)=>{if(fail)throw Object.assign(new Error('conflict'),{code:'APPEARANCE_REVISION_CONFLICT'});return{vehicleAssetId:id,appearanceRevision:r+1,appearance:a};});
  session.command(color);session.command(wheel);await session.save();assert.equal(session.get().conflict,true);assert.equal(session.get().primaryDraft,'#FF0000');
  session.rebase({vehicleAssetId:'a',appearanceRevision:2,appearance:{...original,paint:{primary:'#0000FF'},wheels:'generated'}});
  assert.equal(session.get().primaryDraft,'#FF0000');assert.equal(session.get().primaryBaseline,'#0000FF');fail=false;await session.save();assert.equal(session.get().revision,3);assert.equal(session.get().past.length,0);
});

test('server saves full edit only explicitly through the existing owned-seat API',async t=>{
  invalidateSession();let body,url;
  t.mock.method(globalThis,'fetch',async(u,o)=>{url=u;body=JSON.parse(o.body);return new Response('{}',{status:200});});
  await saveVehicleSeat('a',0,seat,original);assert.match(url,/\/me\/vehicles\/a\/seat$/);assert.equal(body.expectedRevision,0);assert.deepEqual(body.appearance,original);assert.equal(body.seat.yawDegrees,0);
});

test('actual remote appearance consumer replays edits, ignores stale/wrong vehicles and restores source',async()=>{
  const source=await model(), car=new RemoteCar(new THREE.Scene(),{get:async()=>source});
  car.setVehicle({vehicleAssetId:'a',glb:'fixture',app:{v:1,r:0,p:null,s:seat}});
  await new Promise(resolve=>setImmediate(resolve));
  car.setAppearance('a',{v:1,r:1,p:'#FF0000',s:seat,e:{schemaVersion:1,wheelScale:1.3,hiddenParts:['roof-antenna']}});
  assert.equal(tagged(car.body,'part').visible,false);assert.equal(car.app.appearance.visual.wheelScale,1.3);
  car.setAppearance('a',{v:1,r:0,p:null});car.setAppearance('other',{v:1,r:3,p:null});
  assert.equal(tagged(car.body,'part').visible,false);
  car.setAppearance('a',{v:1,r:2,p:null,s:seat});assert.equal(tagged(car.body,'part').visible,true);assert.equal(car.app.appearance.visual,undefined);
});

test('wheel-only display changes preserve automatic seating roof measurement',()=>{
  const source=new THREE.Group(),mesh=new THREE.Mesh(new THREE.BoxGeometry(1,2,1),new THREE.MeshStandardMaterial());
  mesh.position.y=2;mesh.userData.seoulislandEdit={schemaVersion:1,role:'wheel',id:'fixture-wheel'};source.add(mesh);
  const body=instantiateVehicleModel(source),root=new THREE.Group();root.scale.setScalar(2);root.add(body);root.updateWorldMatrix(true,true);
  assert.equal(bodyTop(body),6);applyVehicleAppearance(body,{schemaVersion:1,paint:{primary:null},visual:{schemaVersion:1,wheelScale:1.5,hiddenParts:[]}});
  assert.equal(bodyTop(body),6);
});

test('preview release disposes fresh photo resources exactly once while preserving global toon material',()=>{
  for(const kind of ['nativePhotoMaterial','seoulislandOwnedSourceMaterial']) {
    const root=new THREE.Group(),texture=new THREE.Texture(),owned=new THREE.MeshStandardMaterial({map:texture});owned.userData[kind]=true;
    const cached=new THREE.MeshToonMaterial();root.add(new THREE.Mesh(new THREE.BoxGeometry(),owned),new THREE.Mesh(new THREE.BoxGeometry(),owned),new THREE.Mesh(new THREE.BoxGeometry(),cached));
    let maps=0,materials=0,globals=0;texture.addEventListener('dispose',()=>maps++);owned.addEventListener('dispose',()=>materials++);cached.addEventListener('dispose',()=>globals++);
    assert.deepEqual(disposeVehicleSourceMaterials(root),{materials:1,textures:1});assert.equal(maps,1);assert.equal(materials,1);assert.equal(globals,0);
  }
});
