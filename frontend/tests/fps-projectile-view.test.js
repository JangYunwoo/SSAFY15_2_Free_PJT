import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ProjectileViews } from '../src/game/fps/projectile-view.js';
import { createRifleAsset } from '../src/game/fps/rifle-view.js';
import { updateWeapon, chargeMarkup, weaponChoices } from '../src/game/fps/interface.js';
import { FpsPresentation } from '../src/game/fps/presentation.js';
import { FpsDuelClient } from '../src/game/fps/duel-client.js';
import { createFpsWorld } from '../src/game/fps/core.js';
const projectile = (id, kind) => ({ id, kind, position: { x: 1, y: 2, z: -3 }, velocity: { x: 0, y: 1, z: -10 }, ageTicks: 5, fuseRemaining: 1 });

test('flight renders distinct world meshes, orientation, spin and fuse with depth testing', () => {
 const scene = new THREE.Scene(), view = new ProjectileViews(scene);
 const shots = ['arrow', 'disc', 'bomb'].map((kind, id) => projectile(String(id), kind));
 view.sync(shots, 1); let inspection = view.inspect();
 assert.deepEqual(inspection.objects.map(p => p.kind), ['arrow', 'disc', 'bomb']);
 assert.ok(inspection.objects.every(p => p.meshes >= 3));
 assert.ok(inspection.objects.every(p => p.position.join(',') === '1,2,-3'));
 for (const child of scene.children) child.traverse(node => { if (node.material) assert.equal(node.material.depthTest, true); });
 const arrow = scene.getObjectByName('fps-projectile-arrow');
 const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(arrow.quaternion);
 assert.ok(direction.distanceTo(new THREE.Vector3(0, 1, -10).normalize()) < 1e-6);
 const discRotation = inspection.objects[1].rotation[1], fuse = scene.getObjectByName('fuse').position.y;
 shots.forEach(p => { p.ageTicks += 10; p.fuseRemaining = .2; }); view.sync(shots, 1);
 assert.notEqual(view.inspect().objects[1].rotation[1], discRotation); assert.ok(scene.getObjectByName('fuse').position.y < fuse);
 view.sync([shots[0]], 1); assert.equal(view.inspect().count, 1);
 view.sync([], 1); assert.equal(view.inspect().count, 0); view.dispose(); assert.equal(scene.children.length, 0);
});

test('projectile renderer bounds instances and transient feedback, resets epochs and disposes shared resources', () => {
 const scene = new THREE.Scene(), view = new ProjectileViews(scene);
 view.sync(Array.from({ length: 100 }, (_, i) => projectile(String(i), 'disc')), 1); assert.equal(view.inspect().count, 48);
 const events = ['bounce', 'impact', 'explosion'].flatMap(type => Array.from({ length: 20 }, () => ({ type: `projectile-${type}`, x: 0, y: 1, z: 0, radius: 3.5 })));
 view.consume(events); assert.equal(view.inspect().activeEffects, 16); assert.deepEqual(view.inspect().counts, { bounce: 20, impact: 20, explosion: 20 });
 for (let i = 0; i < 20; i++) view.update(.05); assert.equal(view.inspect().activeEffects, 0);
 view.consume(events.slice(-1)); view.sync([projectile('new', 'arrow')], 2);
 assert.equal(view.inspect().count, 1); assert.equal(view.inspect().activeEffects, 0);
 let released = 0; for (const resource of view.resources) resource.addEventListener('dispose', () => released++);
 const resourceCount = view.resources.size; view.dispose(); assert.equal(released, resourceCount); assert.equal(scene.children.length, 0);
});

test('local and remote projectile events share visible feedback without firearm traces or flashes', () => {
 const emitted = [], sounds = [], forbidden = () => assert.fail('projectile entered firearm effects');
 const local = { consume() {} }, remote = { rifleView: { consume() {} }, flashUntil: 99 };
 const presentation = { rifleView: local, projectiles: { consume: events => emitted.push(...events) }, duelActors: new Map([['peer', remote]]),
  penetrations: { consume() {} }, shots: { emit: forbidden }, blood: { emit() {} }, flames: { emit: forbidden }, targets: new Map(), sfx: { consume: events => sounds.push(...events) }, tone: forbidden, shotSound: forbidden };
 presentation.consume = (events, options) => FpsPresentation.prototype.consume.call(presentation, events, options);
 const events = [{ type: 'shot', actorId: 'self', weaponId: 'bow', kind: 'arrow' }, { type: 'projectile-bounce', actorId: 'peer', weaponId: 'ricochet_disc' }, { type: 'shot', actorId: 'peer', weaponId: 'lob_bomb' }, { type: 'projectile-explosion', actorId: 'peer', weaponId: 'lob_bomb' }];
 FpsPresentation.prototype.consumeDuel.call(presentation, events, 'self');
 assert.equal(emitted.length, events.length); assert.equal(remote.flashUntil, 0); assert.deepEqual(sounds, events);
});

test('archived V1 bow Draw samples authoritative charge for local and remote models and returns to rest', async () => {
 const bytes = await readFile(new URL('../public/fps-assets/dongle-bow-v1.glb', import.meta.url));
 const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
 const factory = createRifleAsset(gltf), local = factory.create({ weaponId: 'bow' }), remote = factory.create({ weaponId: 'bow', world: true });
 const frame = chargeProgress => ({ player: { vx: 0, vz: 0, yaw: 0, pitch: 0, grounded: true }, rifle: { weaponId: 'bow', phase: 'charging', chargeProgress, magazine: 6 } });
 for (const charge of [0, .5, 1]) {
  for (const model of [local, remote]) model.update(frame(charge), {}, 0);
  const first = local.inspect(), second = remote.inspect();
  assert.ok(Math.abs(first.parts.bow_draw.position[2] - .16 * charge) < 1e-5);
  assert.equal(first.rifle.chargeProgress, charge);
  for (const part of ['bow_draw', 'bowstring_top', 'bowstring_bottom']) {
   assert.deepEqual(first.parts[part].position, second.parts[part].position);
   assert.deepEqual(first.parts[part].quaternion, second.parts[part].quaternion);
  }
 }
 for (const model of [local, remote]) {
  const ready = frame(0); ready.rifle.phase = 'ready'; model.update(ready, {}, 0);
  assert.ok(Math.abs(model.inspect().parts.bow_draw.position[2]) < 1e-6); model.dispose();
 }
});

function root() {
 const nodes = new Map();
 return { classList: { toggle() {} }, querySelector(selector) {
  if (!nodes.has(selector)) { const flags = new Set(); nodes.set(selector, { dataset: {}, flags, classList: { toggle(name, on) { if (on) flags.add(name); else flags.delete(name); } } }); }
  return nodes.get(selector);
 } };
}
test('charge HUD has an accessible progress meter and distinguishes ready, charging, full and other ammo', () => {
 assert.match(chargeMarkup, /<progress[^>]*data-charge[^>]*max="1"[^>]*aria-label="활 당기는 힘"/);
 assert.ok(weaponChoices().indexOf('활 · 투척') < weaponChoices().indexOf('소총'));
 const ui = root(), frame = { weaponId: 'bow', phase: 'ready', magazine: 6, reserve: 24, chargeProgress: 0 };
 updateWeapon(ui, frame); assert.equal(ui.querySelector('[data-charge-hud]').hidden, true); assert.equal(ui.querySelector('[data-charge-label]').textContent, '준비');
 updateWeapon(ui, { ...frame, phase: 'charging', chargeProgress: .5 }); assert.equal(ui.querySelector('[data-charge-hud]').hidden,false); assert.equal(ui.querySelector('[data-charge]').value, .5); assert.equal(ui.querySelector('[data-charge-label]').textContent, '50%');
 updateWeapon(ui, { ...frame, phase: 'charging', chargeProgress: 1 }); assert.equal(ui.querySelector('[data-charge-hud]').flags.has('is-full'), true); assert.match(ui.querySelector('[data-charge-label]').textContent, /완충/);
 for (const [weaponId, label] of [['bow', '화살'], ['ricochet_disc', '원반'], ['lob_bomb', '폭탄']]) {
  updateWeapon(ui, { ...frame, weaponId }); assert.match(ui.querySelector('[data-capacity-label]').textContent, new RegExp(label)); assert.match(ui.querySelector('[data-reload-action]').textContent, new RegExp(label));
  assert.equal(ui.querySelector('[data-charge-hud]').hidden, true);
 }
 updateWeapon(ui, { ...frame, weaponId: 'rifle' }); assert.equal(ui.querySelector('[data-charge-hud]').hidden, true);
});

test('online movement reconciliation keeps room projectiles authoritative and cancellation is transported', async t => {
 const world = await createFpsWorld({ spawn: { x: 0, y: 0, z: 0 }, solids: [], targets: [] }); world.addPlayer('a'); world.resetPlayer('a', undefined, 'bow');
 const client = new FpsDuelClient(); t.after(() => client.close()); client.world = world; client.connected = true; client.session = { playerId: 'a' };
 const state = { epoch: 1, tick: 1, phase: 'playing', pausedForReconnect: false, projectiles: [projectile('server', 'arrow')], players: [{ id: 'a', connected: true, hp: 100, lifeId: 1, ack: 0, acceptedSeq: 0, actor: world.player('a'), checkpoint: world.checkpoint('a') }] };
 client.accept(state); const before = world.checkpoint('a').arsenal;
 client.advance({ fireHeld: true, fireCancelled: false, yaw: 0 }); client.advance({ fireHeld: false, fireCancelled: true, yaw: 0 });
 assert.equal(client.pending.at(-1).fireCancelled, true); assert.deepEqual(world.checkpoint('a').arsenal, before); assert.equal(world.snapshot().projectiles.length, 0);
 assert.deepEqual(client.snapshot().projectiles, state.projectiles); assert.equal(client.accept({ ...state, tick: 0, projectiles: [] }), false);
 assert.deepEqual(client.snapshot().projectiles, state.projectiles);
});

test('bomb view hides at release and returns for low recovery locally and remotely', async () => {
 const bytes=await readFile(new URL('../public/fps-assets/dongle-lob_bomb-v4.glb',import.meta.url));
 const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
 const factory=createRifleAsset(gltf), models=[factory.create({weaponId:'lob_bomb'}),factory.create({weaponId:'lob_bomb',world:true})];
 for(const model of models){
  const update=(progress,released,phase='throwing')=>model.update({player:{vx:0,vz:0,yaw:0,pitch:0,grounded:true},rifle:{weaponId:'lob_bomb',phase,throwProgress:progress,throwReleased:released,magazine:5}}, {},0);
  for(const [progress,released,visible] of [[.28,false,true],[.4,true,false],[.719,true,false],[.72,true,true],[1,true,true]]){update(progress,released);assert.equal(model.inspect().animation.weaponVisible,visible,`${progress}`);}
  update(0,false,'ready'); assert.equal(model.inspect().animation.weaponVisible,true); model.dispose();
 }
});
