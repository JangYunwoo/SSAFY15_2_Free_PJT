import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PerspectiveCamera, Box3, Vector3 } from 'three';
import { createRifleAsset, createWeaponViews } from '../src/game/fps/rifle-view.js';
import { WEAPONS, WEAPON_IDS } from '../src/game/fps/weapons.js';
// @covers tools/fps/build_rifle.py

async function source(id = 'rifle') {
  const data = await readFile(new URL(`../public${WEAPONS[id].assetUrl}`, import.meta.url));
  return new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
}
const frame = (progress = 0, phase = 'reloading') => ({
  player: { vx: 0, vz: 0, yaw: 0, pitch: 0, grounded: true },
  rifle: { phase, reloadProgress: progress, magazine: 29, reserve: 150 },
});

test('a loaded weapon switches between animated and static reload poses immediately',async()=>{
  const view=createRifleAsset(await source()).create();
  try{
    const state=frame(.4);
    view.update(state,{},.01);
    const animated=view.inspect().parts.reload_pivot;
    view.setReducedMotion(true);view.update(state,{},.01);
    const still=view.inspect().parts.reload_pivot;
    assert.notDeepEqual(animated,still);
    view.setReducedMotion(false);view.update(state,{},.01);
    const restored=view.inspect().parts.reload_pivot;
    assert.deepEqual(restored.position,animated.position);assert.deepEqual(restored.quaternion,animated.quaternion);
  }finally{view.dispose();}
});
function samePose(actual, expected, tolerance = 1e-8) {
  for (const name of Object.keys(expected)) for (const field of Object.keys(expected[name])) {
    actual[name][field].forEach((value, index) => assert.ok(Math.abs(value - expected[name][field][index]) < tolerance));
  }
}

test('the shipped rifle contains a 1.8 second reload and validates required bindings', async () => {
  const gltf = await source();
  assert.equal(gltf.animations.length, 3);
  assert.ok(Math.abs(gltf.animations.find(c=>c.name==='Reload').duration - 1.8) < 0.00001);
  const receiver = gltf.scene.getObjectByName('receiver');
  const size = new Box3().setFromObject(receiver).getSize(new Vector3());
  assert.ok(size.toArray().every(Number.isFinite));
  assert.ok(size.x > .04 && size.y > .04 && size.z > .1, 'receiver contains usable 3D solids');
  const asset = createRifleAsset(gltf);
  asset.create().dispose();
  gltf.scene.getObjectByName('magazine').name = 'missing';
  assert.throws(() => createRifleAsset(gltf), /magazine/);
  const fresh = await source();
  assert.throws(() => createRifleAsset({ scene: fresh.scene, animations: [] }), /애니메이션/);
  const missing=await source();missing.animations=missing.animations.filter(c=>c.name!=='Holster');
  assert.throws(()=>createRifleAsset(missing),/전환/);
  const empty=await source();empty.animations.find(c=>c.name==='Equip').tracks=[];
  assert.throws(()=>createRifleAsset(empty),/전환/);
});

test('reload sampling survives endpoints, backward corrections, cancellation and inactive time', async () => {
  const model = createRifleAsset(await source()).create();
  model.update(frame(.5), {}, 0);
  const middle = model.inspect().parts;
  model.update(frame(1), {}, 0);
  model.update(frame(.5), {}, 0);
  samePose(model.inspect().parts, middle);
  for (const progress of [1, 1, .25, 0]) model.update(frame(progress), {}, 0);
  const rest = model.inspect().parts;
  model.update(frame(.5), {}, 0, false);
  const frozen = model.inspect().parts;
  model.update(frame(.5), {}, 10, false);
  samePose(model.inspect().parts, frozen);
  assert.notDeepEqual(rest.magazine.position, frozen.magazine.position);
  model.update(frame(.5, 'ready'), {}, 0);
  samePose(model.inspect().parts, rest);
  model.dispose();
});

test('full ADS aligns both authored sight anchors across aspect ratios and shot impulses', async () => {
  const model = createRifleAsset(await source()).create();
  const camera = new PerspectiveCamera(62, 1, .01, 10);
  camera.add(model.root);
  for (let i = 0; i < 120; i++) model.update(frame(0, 'ready'), { aimHeld: true }, 1/120);
  for (const aspect of [1280/720, 2560/1080, 390/844, 844/390]) {
    camera.aspect = aspect; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    model.consume([{ type: 'shot' }, { type: 'land' }]);
    model.update(frame(0, 'ready'), { aimHeld: true }, 1/120);
    assert.equal(model.inspect(camera).ads, 1);
    for (const sight of model.inspect(camera).sights) {
      assert.ok(Math.abs(sight[0]) < 0.00001);
      assert.ok(Math.abs(sight[1]) < 0.00001);
    }
  }
  model.dispose();
});

test('neutral remote clones and their resource lifetime stay independent of local reloads', async () => {
  const gltf = await source();
  let released = 0, disposed = 0;
  const asset = createRifleAsset(gltf, () => { released++; });
  const geometry = gltf.scene.getObjectByProperty('isMesh', true).geometry;
  geometry.addEventListener('dispose', () => { disposed++; });
  const local = asset.create();
  local.update(frame(.5), {}, 0);
  const remote = asset.create({ world: true });
  const neutral = remote.inspect().parts;
  assert.notDeepEqual(neutral.magazine.position, local.inspect().parts.magazine.position);
  assert.equal(remote.root.getObjectByName('hand_support'), undefined);
  local.dispose();
  assert.equal(disposed, 0);
  remote.update(frame(0, 'ready'), {}, 0);
  samePose(remote.inspect().parts, neutral);
  remote.dispose(); remote.dispose();
  assert.equal(disposed, 1);
  assert.equal(released, 1);
  assert.throws(() => asset.create(), /해제/);
});

test('all shipped weapons have no hand or arm meshes and match their authoritative animation duration', async () => {
  for (const id of WEAPON_IDS) {
    const gltf = await source(id);
    gltf.scene.traverse(node => assert.doesNotMatch(node.name, /hand_|arm_|finger|wrist|sleeve/i));
    const melee = WEAPONS[id].attackType === 'melee';
    const clip = gltf.animations.find(clip=>clip.name === (melee ? 'Attack' : 'Reload'));
    if (WEAPONS[id].ammoMode !== 'reserve') assert.ok(Math.abs(clip.duration - (melee ? WEAPONS[id].attackSeconds : WEAPONS[id].reloadSeconds)) < 1e-5, id);
    const view = createRifleAsset(gltf).create();
    const camera = new PerspectiveCamera(62, 16/9, .01, 10);
    camera.add(view.root);
    const snapshot = frame(0, 'ready'); snapshot.rifle.weaponId = id;
    for (let n = 0; n < 120; n++) view.update(snapshot, { aimHeld: true }, 1/120);
    camera.updateMatrixWorld(true);
    if (WEAPONS[id].aimMode !== 'none') {
      for (const sight of view.inspect(camera).sights) assert.ok(Math.abs(sight[0]) < 1e-5 && Math.abs(sight[1]) < 1e-5);
    } else assert.equal(view.inspect().ads, 0);
    view.dispose();
  }
});

test('all weapon switches follow authoritative holster and draw through repeated snapshots', async () => {
  const assets=Object.fromEntries(await Promise.all(WEAPON_IDS.map(async id=>[id,createRifleAsset(await source(id))])));
  const view=createWeaponViews(assets).create();
  for(const toId of WEAPON_IDS) {
    const fromId=toId==='rifle'?'smg':'rifle';
    const snapshot=frame(0,'switching');
    Object.assign(snapshot.rifle,{weaponId:fromId,transition:{fromId,toId,progress:0}});
    view.update(snapshot,{},0);assert.equal(view.inspect().motionPhase,'holstering');
    snapshot.rifle.transition.progress=.25;view.update(snapshot,{},0);
    const middle=view.inspect().parts.equip_pivot;assert.ok(middle.position[1]<-.01);
    view.update(snapshot,{},100,false);assert.deepEqual(view.inspect().parts.equip_pivot,middle);
    snapshot.rifle.weaponId=toId;snapshot.rifle.transition.progress=.5;view.update(snapshot,{},0,false);
    assert.equal(view.inspect().weaponId,toId);assert.equal(view.inspect().motionPhase,'equipping');
    assert.ok(view.inspect().parts.equip_pivot.position[1]<-.7);
    assert.equal(view.root.children.filter(n=>n.visible).length,1);
    snapshot.rifle.transition.progress=.75;view.update(snapshot,{},0);
    const forward=view.inspect().parts.equip_pivot.position;
    snapshot.rifle.transition.progress=.6;view.update(snapshot,{},0);
    assert.ok(view.inspect().parts.equip_pivot.position[1]<forward[1]);
    snapshot.rifle.phase='ready';snapshot.rifle.transition=null;view.update(snapshot,{},0);
    assert.ok(view.inspect().parts.equip_pivot.position.every(x=>Math.abs(x)<1e-6));
    assert.equal(view.inspect().motionPhase,'ready');view.reset();assert.equal(view.inspect().motionPhase,'ready');
  }
  view.dispose();
});

test('switch clips stay independent across world and reduced-motion clones', async () => {
  for(const options of [{world:true},{reducedMotion:true},{}]) {
    const asset=createRifleAsset(await source('whip'));const a=asset.create(options),b=asset.create();
    const snapshot=frame(0,'switching');
    Object.assign(snapshot.rifle,{weaponId:'whip',transition:{fromId:'rifle',toId:'whip',progress:.65}});
    a.update(snapshot,{},0);const pose=a.inspect().parts.equip_pivot.position;
    if(options.reducedMotion)assert.ok(pose.every(x=>Math.abs(x)<1e-6));else assert.ok(pose[1]<-.05);
    assert.ok(b.inspect().parts.equip_pivot.position.every(x=>Math.abs(x)<1e-6));
    a.reset();assert.equal(a.inspect().motionPhase,'ready');
    snapshot.rifle.phase='attacking';snapshot.rifle.transition=null;snapshot.rifle.attackProgress=.2;a.update(snapshot,{},0);
    assert.equal(a.inspect().motionPhase,'attacking');
    if(options.reducedMotion)assert.deepEqual(a.inspect().parts.reload_pivot.quaternion,b.inspect().parts.reload_pivot.quaternion);
    else assert.notDeepEqual(a.inspect().parts.reload_pivot.quaternion,b.inspect().parts.reload_pivot.quaternion);
    a.dispose();b.dispose();
  }
});

test('switch presentation smooths repeated snapshots within a bounded stage without changing authority', async () => {
  const assets=Object.fromEntries(await Promise.all(WEAPON_IDS.map(async id=>[id,createRifleAsset(await source(id))])));
  const factory=createWeaponViews(assets),local=factory.create(),remote=factory.create({world:true}),reduced=factory.create({reducedMotion:true});
  const snapshot=frame(0,'switching');
  Object.assign(snapshot.rifle,{weaponId:'rifle',transition:{fromId:'rifle',toId:'smg',progress:.1}});
  const original=JSON.stringify(snapshot);
  local.update(snapshot,{},0);const first=local.inspect().parts.equip_pivot.position;
  local.update(snapshot,{},1/60);
  assert.notDeepEqual(local.inspect().parts.equip_pivot.position,first);
  for(let i=0;i<20;i++)local.update(snapshot,{},1/60);
  assert.ok(local.inspect().rifle.transition.progress<=.2+1e-9);
  assert.equal(local.inspect().rifle.transition.authoritativeProgress,.1);
  assert.equal(local.inspect().weaponId,'rifle');assert.equal(JSON.stringify(snapshot),original);
  const frozen=local.inspect().parts.equip_pivot;
  local.update(snapshot,{},100,false);samePose({pivot:local.inspect().parts.equip_pivot},{pivot:frozen});
  remote.update(snapshot,{},0);const remoteFirst=remote.inspect().parts.equip_pivot;
  remote.update(snapshot,{},0);samePose({pivot:remote.inspect().parts.equip_pivot},{pivot:remoteFirst});
  remote.update(snapshot,{},1/60);assert.notDeepEqual(remote.inspect().parts.equip_pivot.position,remoteFirst.position);
  reduced.update(snapshot,{},0);reduced.update(snapshot,{},1);
  assert.equal(reduced.inspect().rifle.transition.progress,.1);
  assert.ok(reduced.inspect().parts.equip_pivot.position.every(x=>Math.abs(x)<1e-6));
  snapshot.rifle.transition.progress=.49;local.update(snapshot,{},0);
  for(let i=0;i<10;i++)local.update(snapshot,{},.05);
  assert.equal(local.inspect().rifle.transition.progress,.5);assert.equal(local.inspect().weaponId,'rifle');
  snapshot.rifle.weaponId='smg';snapshot.rifle.transition.progress=.5;local.update(snapshot,{},.05,false);
  assert.equal(local.inspect().weaponId,'smg');assert.equal(local.inspect().rifle.transition.progress,.5);
  local.update(snapshot,{},.05);assert.ok(local.inspect().rifle.transition.progress>.5);
  snapshot.rifle.transition.progress=.8;local.update(snapshot,{},0);
  snapshot.rifle.transition.progress=.6;local.update(snapshot,{},.05);
  assert.equal(local.inspect().rifle.transition.progress,.6);
  local.reset();local.update(snapshot,{},NaN);assert.equal(local.inspect().rifle.transition.progress,.6);
  snapshot.rifle.phase='ready';snapshot.rifle.transition=null;local.update(snapshot,{},.05);
  assert.equal(local.inspect().rifle.transition,null);assert.equal(local.inspect().motionPhase,'ready');
  local.dispose();remote.dispose();reduced.dispose();
});

test('all switch clips hide the complete weapon at handoff and return to the original ready pose', async () => {
  for(const id of WEAPON_IDS) {
    const gltf=await source(id);
    for(const name of ['Equip','Holster']) {
      const clip=gltf.animations.find(c=>c.name===name);
      assert.ok(Math.abs(clip.duration-.25)<1e-5);
      assert.ok(clip.tracks.length && clip.tracks.every(t=>t.name.startsWith('equip_pivot.')));
    }
    const view=createRifleAsset(gltf).create();const camera=new PerspectiveCamera(62,16/9,.01,10);camera.add(view.root);
    const snapshot=frame(0,'ready');snapshot.rifle.weaponId=id;view.update(snapshot,{},0);const rest=view.inspect().parts;
    for(const outgoing of [true,false]) {
      snapshot.rifle.phase='switching';
      snapshot.rifle.transition={fromId:outgoing?id:'other',toId:outgoing?'other':id,progress:.5};
      view.update(snapshot,{},0);camera.updateMatrixWorld(true);
      view.root.traverse(node=>{
        if(!node.isMesh || !node.visible)return;
        const positions=node.geometry.attributes.position;
        for(let i=0;i<positions.count;i++) {
          const point=new Vector3().fromBufferAttribute(positions,i).applyMatrix4(node.matrixWorld);
          const local=point.clone().applyMatrix4(camera.matrixWorldInverse);
          if(local.z<-.01)assert.ok(point.project(camera).y< -1.02,`${id} must be below frame at handoff`);
        }
      });
    }
    snapshot.rifle.phase='ready';snapshot.rifle.transition=null;view.update(snapshot,{},0);samePose(view.inspect().parts,rest,1e-6);
    view.dispose();
  }
});

test('melee export has separate draw tracks, a flexible single switch and matching attack endpoints', async () => {
  for(const id of ['whip','bat']) {
    const gltf=await source(id),equip=gltf.animations.find(c=>c.name==='Equip'),attack=gltf.animations.find(c=>c.name==='Attack');
    assert.equal(gltf.animations.length,3);
    assert.ok(Math.abs(equip.duration-.25)<1e-5);
    assert.ok(equip.tracks.every(t=>t.name.startsWith('equip_pivot.')));
    assert.ok(attack.tracks.every(t=>!t.name.startsWith('equip_pivot.')));
    const view=createRifleAsset(gltf).create();
    const snapshot=frame(0,'attacking');snapshot.rifle.weaponId=id;snapshot.rifle.attackProgress=0;
    view.update(snapshot,{},0);const start=view.inspect().parts;
    snapshot.rifle.attackProgress=WEAPONS[id].windupSeconds/WEAPONS[id].attackSeconds;
    view.update(snapshot,{},0);const contact=view.inspect().parts;
    assert.notDeepEqual(contact.reload_pivot.quaternion,start.reload_pivot.quaternion);
    if(id==='whip') {
      for(let i=0;i<5;i++)assert.ok(view.root.getObjectByName(`switch_segment_${i}`));
      snapshot.rifle.attackProgress=.4;view.update(snapshot,{},0);
      assert.notDeepEqual(view.inspect().parts.switch_segment_4.quaternion,start.switch_segment_4.quaternion);
      assert.equal(view.root.getObjectByName('bundle binding'),undefined);
    }
    snapshot.rifle.attackProgress=1;view.update(snapshot,{},0);samePose(view.inspect().parts,start,1e-6);
    view.dispose();
    const invalid=await source(id);invalid.scene.getObjectByName('equip_pivot').name='missing';
    assert.throws(()=>createRifleAsset(invalid),/전환/);
    const zero=await source(id);zero.animations.find(c=>c.name==='Equip').duration=0;
    assert.throws(()=>createRifleAsset(zero),/전환/);
    const conflicting=await source(id);conflicting.animations.find(c=>c.name==='Equip').tracks[0].name='weapon.position';
    assert.throws(()=>createRifleAsset(conflicting),/전환/);
  }
});

test('melee clips follow authoritative attack progress, freeze during pause and return to rest', async () => {
  for (const id of ['whip', 'bat']) {
    const view = createRifleAsset(await source(id)).create();
    const snapshot = frame(0, 'ready'); snapshot.rifle.weaponId = id;
    view.update(snapshot, {}, 0);
    const rest = view.inspect().parts;
    snapshot.rifle.phase = 'attacking'; snapshot.rifle.attackProgress = .2;
    view.update(snapshot, {}, 0);
    const contact = view.inspect().parts;
    assert.notDeepEqual(contact.reload_pivot.quaternion, rest.reload_pivot.quaternion);
    const root = view.inspect().root;
    view.consume([{type:'jump'}]);
    view.update(snapshot, {}, 10, false);
    samePose(view.inspect().parts, contact);
    snapshot.rifle.phase = 'ready';
    view.update(snapshot, {}, 0);
    samePose(view.inspect().parts, rest);
    assert.deepEqual(view.inspect().root,root);
    view.dispose();
  }
});

test('melee contact uses the distal wood while the grip stays behind and below the reticle', async () => {
  for (const id of ['whip','bat']) {
    const view=createRifleAsset(await source(id)).create();
    const camera=new PerspectiveCamera(62,16/9,.01,10);camera.add(view.root);
    const snapshot=frame(0,'attacking');snapshot.rifle.weaponId=id;
    function sample(seconds) {
      snapshot.rifle.attackProgress=seconds/WEAPONS[id].attackSeconds;
      view.update(snapshot,{},0);camera.updateMatrixWorld(true);
      const grip=view.root.getObjectByName(id==='whip'?'switch_segment_0':'wood_handle').getWorldPosition(new Vector3());
      const strike=id==='whip'
        ? view.root.getObjectByName('switch_segment_4').localToWorld(new Vector3(0,0,-.16))
        : view.root.getObjectByName('rounded_bat_barrel').getWorldPosition(new Vector3()).lerp(view.root.getObjectByName('rounded_barrel_tip').getWorldPosition(new Vector3()),.5);
      return {grip,strike,point:strike.clone().project(camera)};
    }
    const time=WEAPONS[id].windupSeconds;
    for (const aspect of [16/9,4/3,2560/1080,390/844,844/390]) {
      camera.aspect=aspect;camera.updateProjectionMatrix();
      const {grip,strike,point}=sample(time);
      assert.ok(Math.hypot(point.x,point.y)<.015,`${id} distal strike must meet the reticle`);
      assert.ok(grip.x>.12 && grip.y<-.1,`${id} grip must stay lower-right`);
      assert.ok(strike.z<grip.z-.2,`${id} distal wood must lead the grip toward the target`);
      const handle=grip.clone().project(camera);
      assert.ok(Math.hypot(handle.x,handle.y)>.2,`${id} grip must not occupy contact`);
      if(aspect>=1)assert.ok(Math.abs(handle.x)<.98 && Math.abs(handle.y)<.98,`${id} grip must remain framed in landscape`);
    }
    camera.aspect=16/9;camera.updateProjectionMatrix();
    const before=sample(time-.025),after=sample(time+.025);
    assert.ok(before.point.x>.015 && after.point.x<-.015,`${id} distal wood must cross contact right to left`);
    for(const aspect of [16/9,4/3,21/9]) {
      camera.aspect=aspect;camera.updateProjectionMatrix();
      let previous=Infinity;
      for(let n=0;n<=30;n++) {
        const {grip,strike,point}=sample(time-.025+n/600);
        const handle=grip.clone().project(camera);
        assert.ok(point.x<previous-1e-5,`${id} distal sweep must not reverse or pin at contact`);
        assert.ok(grip.x>.1 && grip.y<-.05,`${id} grip must stay below the swing`);
        assert.ok(strike.z<grip.z-.2,`${id} distal wood must lead throughout contact`);
        assert.ok(Math.hypot(handle.x,handle.y)>.2 && Math.abs(handle.x)<.98 && Math.abs(handle.y)<.98,`${id} grip must stay framed away from contact`);
        previous=point.x;
      }
    }
    view.dispose();
  }
});

test('switching models retains full ADS and independent magazine poses', async () => {
  const assets = Object.fromEntries(await Promise.all(WEAPON_IDS.map(async id => [id, createRifleAsset(await source(id))])));
  const view = createWeaponViews(assets).create();
  const camera = new PerspectiveCamera(62, 16/9, .01, 10);
  camera.add(view.root);
  const ready = frame(0, 'ready');
  for (let n = 0; n < 120; n++) view.update(ready, { aimHeld: true }, 1/120);
  for (const id of ['smg', 'pistol', 'rifle']) {
    ready.rifle.weaponId = id;
    view.update(ready, { aimHeld: true }, 1/120);
    camera.updateMatrixWorld(true);
    const pose = view.inspect(camera);
    assert.equal(pose.ads, 1);
    assert.equal(pose.weaponId, id);
    assert.deepEqual(pose.root, [0,-.12,-.68]);
    assert.equal(view.root.children.filter(node => node.visible).length, 1);
    for (const sight of pose.sights) assert.ok(Math.abs(sight[0]) < 1e-5 && Math.abs(sight[1]) < 1e-5);
  }
  view.reset();
  assert.equal(view.inspect().ads, 0);
  view.dispose();
});

test('only an empty magazine reload cycles the bolt while both reloads move the magazine', async () => {
  const model = createRifleAsset(await source()).create();
  const partial = frame(.89);
  model.update(partial, {}, 0);
  const seated = model.inspect().parts.bolt.position;
  const empty = frame(.89); empty.rifle.magazine = 0;
  model.update(empty, {}, 0);
  assert.ok(Math.abs(model.inspect().parts.bolt.position[2] - seated[2]) > .01);
  model.update(frame(.4), {}, 0);
  const partialMag = model.inspect().parts.magazine.position;
  const emptyMag = frame(.4); emptyMag.rifle.magazine = 0;
  model.update(emptyMag, {}, 0);
  assert.deepEqual(model.inspect().parts.magazine.position, partialMag);
  model.consume([{ type: 'shot' }]); model.update(frame(0, 'ready'), {}, .01);
  assert.ok(model.inspect().parts.bolt_recoil.position[2] > 0);
  model.reset(); assert.equal(model.inspect().parts.bolt_recoil.position[2], 0);
  model.dispose();
});

test('firearm emission sockets follow the authored muzzle and return independent visible poses', async () => {
  for (const id of ['rifle', 'smg', 'pistol', 'sniper', 'shotgun']) {
    const view = createRifleAsset(await source(id)).create({ weaponId: id });
    const camera = new PerspectiveCamera(62, 16 / 9, .01, 10); camera.add(view.root);
    const snapshot = frame(0, 'ready'); snapshot.rifle.weaponId = id;
    view.update(snapshot, {}, .01);
    const pose = view.emissionPose(id);
    assert.deepEqual(pose.muzzle.toArray(), view.root.getObjectByName('muzzle').getWorldPosition(new Vector3()).toArray());
    assert.ok(pose.eject.toArray().every(Number.isFinite)); assert.ok(pose.rotation.toArray().every(Number.isFinite));
    const before = pose.muzzle.toArray(); view.root.position.x += 1;
    assert.deepEqual(pose.muzzle.toArray(), before); assert.notDeepEqual(view.emissionPose(id).muzzle.toArray(), before);
    view.root.visible = false; assert.equal(view.emissionPose(id), null); view.root.visible = true;
    camera.visible = false; assert.equal(view.emissionPose(id), null); camera.visible = true;
    assert.equal(view.emissionPose('bat'), null); assert.equal(view.emissionPose(id === 'rifle' ? 'smg' : 'rifle'), null);
    view.dispose(); assert.equal(view.emissionPose(id), null);
  }
});

test('the multi-weapon socket facade suppresses hidden scoped rigs and inactive models', async () => {
  const assets = Object.fromEntries(await Promise.all(WEAPON_IDS.map(async id => [id, createRifleAsset(await source(id))])));
  const view = createWeaponViews(assets).create(), snapshot = frame(0, 'ready');
  snapshot.rifle.weaponId = 'sniper'; view.update(snapshot, { aimHeld: true }, .05);
  assert.ok(view.emissionPose('sniper')); assert.equal(view.emissionPose('rifle'), null);
  view.root.visible = false; assert.equal(view.emissionPose('sniper'), null);
  view.root.visible = true; snapshot.rifle.weaponId = 'bat'; view.update(snapshot, {}, .05);
  assert.equal(view.emissionPose('bat'), null); assert.equal(view.emissionPose('sniper'), null); view.dispose();
});


test('weapon views support a preloaded battle subset without constructing unavailable practice weapons',async()=>{
 const asset=createRifleAsset(await source()),views=createWeaponViews({rifle:asset}),view=views.create();
 try{assert.ok(view.root.children.length>0);assert.equal(view.inspect().weaponId,'rifle');view.update(frame(0,'ready'),{},.016);}finally{view.dispose();}
});
