import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {twoBoneElbow,ViewmodelArm,dampViewmodel,viewmodelAimPosition} from '../src/game/minigames/battleViewmodelMotion.js';
import {damageMaskFrame} from '../src/game/minigames/battleDamageOverlay.js';
import {normalizeBattleControls,battleLook} from '../src/game/minigames/battleControls.js';
import {viewmodelFingerRotation} from '../src/game/minigames/battleViewmodelProfiles.js';

test('two-bone elbow preserves lengths, chooses the supplied bend side and handles unreachable targets',()=>{
  const root=new THREE.Vector3(),target=new THREE.Vector3(0,0,-.4),pole=new THREE.Vector3(-1,-1,0);
  const elbow=twoBoneElbow(root,target,pole,.3,.25);
  assert.ok(Math.abs(elbow.length()-.3)<1e-10);assert.ok(Math.abs(elbow.distanceTo(target)-.25)<1e-10);
  assert.ok(elbow.x<0&&elbow.y<0);
  for(const end of [new THREE.Vector3(),new THREE.Vector3(0,0,-20),new THREE.Vector3(1,0,0)]){
    const result=twoBoneElbow(root,end,new THREE.Vector3(1,0,0),.3,.25);
    assert.ok(result.toArray().every(Number.isFinite));assert.ok(Math.abs(result.length()-.3)<1e-9);
  }
});

test('ADS time is frame independent and the sight aligns exactly after the weapon forward-axis conversion',()=>{
  const values=[30,60,144].map(fps=>{let value=0;for(let i=0;i<fps/2;i++)value=dampViewmodel(value,1,.2,1/fps);return value;});
  assert.ok(Math.max(...values)-Math.min(...values)<1e-12);
  const sight=new THREE.Vector3(0,.56,-.045),scale=.4756,root=viewmodelAimPosition(sight,scale,1);
  const position=sight.clone().multiplyScalar(scale).applyAxisAngle(new THREE.Vector3(0,1,0),Math.PI).add(root);
  assert.ok(Math.abs(position.x)<1e-12&&Math.abs(position.y)<1e-12);assert.ok(Math.abs(position.z+.55)<1e-12);
});

test('real shipped skinned arms load, reach both grip sockets and clone without moving another player',async()=>{
  const bytes=await readFile(new URL('../public/battle-assets/models/arms/resident-arms.glb',import.meta.url));
  const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
  const original=gltf.scene,model=clone(original),root=new THREE.Group(),camera=new THREE.PerspectiveCamera();
  root.position.set(0,-.27,-.38);root.scale.setScalar(.115);root.add(model);root.updateMatrixWorld(true);
  const arms={};
  for(const side of ['r','l'])arms[side]=new ViewmodelArm(...['bicep','forearm','wrist','socket'].map(name=>model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name+'.'+side))));
  camera.add(root);camera.position.set(16,2.5,-25);camera.rotation.set(.15,.7,0);camera.updateMatrixWorld(true);
  const unchanged=original.getObjectByName('wristr').quaternion.clone();
  for(const side of ['r','l']){
    const arm=arms[side],local=new THREE.Vector3(side==='r'?.22:.18,side==='r'?-.30:-.20,side==='r'?-.58:-.76);
    const grip=camera.localToWorld(local.clone()),pole=camera.localToWorld(new THREE.Vector3(side==='r'?.65:-.65,-.65,-.03));
    const orientation=camera.quaternion.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-.6,0,0))).multiply(arm.bindWrist);
    arm.solve(grip,pole,orientation);
    assert.ok(arm.socket.getWorldPosition(new THREE.Vector3()).distanceTo(grip)<.0001,side+' reaches its grip');
  }
  assert.ok(original.getObjectByName('wristr').quaternion.equals(unchanged));
  for(const side of ['l','r'])for(const finger of ['thumb','index','middle','ring','pinky']){
    const socket=original.getObjectByName('socket'+side),joints=[1,2,3].map(n=>original.getObjectByName('finger_'+finger+n+side));
    original.updateMatrixWorld(true);const grip=socket.getWorldPosition(new THREE.Vector3()),before=joints[2].getWorldPosition(new THREE.Vector3()).distanceTo(grip);
    for(const joint of joints)joint.quaternion.multiply(viewmodelFingerRotation(joint.name));
    original.updateMatrixWorld(true);assert.ok(joints[2].getWorldPosition(new THREE.Vector3()).distanceTo(grip)<before,side+' '+finger+' closes toward its grip');
  }
  const audit=JSON.parse(await readFile(new URL('../public/battle-assets/models/arms/manifest.json',import.meta.url)));
  assert.ok(audit.triangles<=6000&&audit.materials<=2&&audit.bytes<2e6);assert.equal(audit.remainingOpenEdges,0);assert.equal(audit.license,'CC0-1.0');
  assert.match(await readFile(new URL('../public/battle-assets/models/arms/LICENSE.txt',import.meta.url),'utf8'),/CC0 1.0 Universal/);
});

test('damage mask obeys authoritative bearing, expires, separates zone damage and respects zero/reduced motion',()=>{
  const hit={at:100,kind:'combat',damage:30,bearing:Math.PI/2};
  const frame=damageMaskFrame(hit,0,100);assert.ok(frame.opacity>0&&frame.opacity<=.3);assert.equal(frame.x,100);
  assert.equal(damageMaskFrame(hit,0,321).opacity,0);assert.equal(damageMaskFrame(hit,0,100,0).opacity,0);
  assert.equal(damageMaskFrame(hit,0,241,1,true).opacity,0);
  assert.equal(damageMaskFrame({...hit,kind:'zone'},0,110).zone,true);
  const settings=normalizeBattleControls({weaponSway:0,cameraShake:-2,damageMask:NaN});
  assert.equal(settings.weaponSway,0);assert.equal(settings.cameraShake,0);assert.equal(settings.damageMask,1);
  assert.deepEqual(battleLook(0,0,20,10,settings),battleLook(0,0,20,10,normalizeBattleControls()));
});
