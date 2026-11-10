import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ProjectileViews } from '../src/game/fps/projectile-view.js';
const hit = (extra = {}) => ({ type: 'projectile-impact', kind: 'arrow', projectileId: 'a', x: 0, y: 1, z: 0, nx: 0, ny: 0, nz: 1, contactPoint: { x: 0, y: 1, z: 0 }, incoming: { x: 0, y: 0, z: -1 }, ...extra });
const frame = (generation, matrix = new THREE.Matrix4()) => ({ type: 'player', id: 'p', generation, alive: true, hitAnchor: () => new THREE.Matrix4(), renderAnchor: () => matrix });
test('wall tip penetrates surface and epoch replaces old contacts', () => {
 const view = new ProjectileViews(new THREE.Scene()); view.consume([hit()], { epoch: 1 }); view.sync([], 1);
 assert.ok(Math.abs(view.inspect().embedded[0].tip[2] + .02) < 1e-6); view.sync([], 2); assert.equal(view.inspect().embeddedCount, 0); view.dispose();
});
test('body attachment follows rendered transform and rejects stale or absent lives', () => {
 const view = new ProjectileViews(new THREE.Scene()); const event = hit({ targetType: 'player', targetId: 'p', generation: 4, collisionPose: {} });
 view.consume([event], { epoch: 1 }); view.sync([], 1, [frame(4)]); const matrix = new THREE.Matrix4().makeTranslation(2, .5, 0).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2));
 view.sync([], 1, [frame(4, matrix)]); assert.ok(Math.abs(view.inspect().embedded[0].tip[1] - 1.5) < 1e-6); assert.ok(view.inspect().embedded[0].tip[0] < 2);
 view.sync([], 1, [frame(5)]); assert.equal(view.inspect().embeddedCount, 0); view.consume([hit({ ...event, projectileId: 'b' })]); view.sync([], 1, []); assert.equal(view.inspect().embeddedCount, 0); view.dispose();
});
test('dedupe, pools, reduced motion and disposal remain bounded', () => {
 const scene = new THREE.Scene(), view = new ProjectileViews(scene, { reducedMotion: true }); const event = hit({ eventId: 1, epoch: 1 }); view.consume([event, event]); assert.equal(view.inspect().counts.impact, 1);
 view.consume(Array.from({ length: 30 }, (_, i) => hit({ projectileId: `p${i}`, eventId: i + 2, epoch: 1 }))); assert.equal(view.inspect().embeddedCount, 24); assert.ok(view.inspect().activeEffects <= 16); assert.ok(view.inspect().effects.every(e => !e.layers.includes('debris')));
 view.consume([hit({ eventId: 1, epoch: 2 })]); assert.equal(view.inspect().embeddedCount, 1); assert.equal(view.inspect().counts.impact, 32);
 for (let i = 0; i < 161; i++) view.update(.05); assert.equal(view.inspect().embeddedCount, 0); let disposed = 0; for (const resource of view.resources) resource.addEventListener('dispose', () => disposed++); const count = view.resources.size; view.dispose(); view.dispose(); assert.equal(disposed, count); assert.equal(scene.children.length, 0);
});

test('collision feedback captures surface, incoming direction and target generation', async t => {
 const { createFpsWorld } = await import('../src/game/fps/core.js');
 const target = { id: 'target', x: 0, y: 1.4, z: -2, width: .8, height: 2, depth: .15, maxHp: 200 };
 const world = await createFpsWorld({ spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [{ id: 'floor', x: 0, y: -.3, z: 0, width: 400, height: .6, depth: 400 }], targets: [target] }); t.after(() => world.dispose());
 world.addPlayer('a'); world.resetPlayer('a', undefined, 'bow'); const generation = world.snapshot().targets[0].generation;
 for (let i = 0; i < 108; i++) world.step({ a: { fireHeld: true } }); world.step({ a: { fireHeld: false } });
 let event; for (let i = 0; i < 50 && !event; i++) event = world.step().events.find(e => e.type === 'projectile-impact');
 assert.equal(event.targetId, 'target'); assert.equal(event.generation, generation); assert.equal(event.collisionPose.z, target.z); assert.ok(event.incoming.z < -.9); assert.ok(Math.abs(event.contactPoint.z - (target.z + target.depth / 2)) < .001);
 world.reset(); assert.notEqual(world.snapshot().targets[0].generation, generation);
});



test('visible torso, head and target geometry project front and back contacts', async () => {
 const { RoundedBoxGeometry } = await import('three/addons/geometries/RoundedBoxGeometry.js');
 const { projectContactToGeometry } = await import('../src/game/fps/presentation.js');
 const material = new THREE.MeshBasicMaterial();
 const meshes = [[new RoundedBoxGeometry(.6, .7, .36, 2, .09), .18], [new THREE.SphereGeometry(.22, 12, 8), .22], [new RoundedBoxGeometry(.76, 1.32, .1125, 2, .028125), .05625]];
 for (const [geometry, z] of meshes) {
  const mesh = new THREE.Mesh(geometry, material);
  for (const sign of [-1, 1]) {
   const result = projectContactToGeometry(mesh, new THREE.Matrix4(), { x: 0, y: 0, z: sign * .32 }, { x: 0, y: 0, z: -sign });
   assert.ok(result); assert.ok(Math.abs(result.z - sign * z) < .002);
  }
  assert.equal(projectContactToGeometry(mesh, new THREE.Matrix4(), { x: 4, y: 0, z: .32 }, { x: 0, y: 0, z: -1 }), null);
  geometry.dispose();
 }
 material.dispose();
});

test('wall rings stay outside and sparks spread along reflected direction', () => {
 for (const nx of [-1, 1]) {
  const view = new ProjectileViews(new THREE.Scene());
  view.consume([{ type: 'projectile-bounce', x: 2, y: 1, z: 3, nx, ny: 0, nz: 0, incoming: { x: -nx, y: 0, z: -.2 } }]);
  const effect = view.effects[0]; view.update(.05); view.update(.05);
  const ring = effect.layers.find(layer => layer.name === 'ring');
  assert.ok(Math.abs(ring.position.x - nx * .005) < 1e-8); assert.equal(ring.position.y, 0); assert.equal(ring.position.z, 0);
  const sparks = effect.layers.filter(layer => layer.name === 'debris');
  assert.ok(sparks.every(layer => layer.visible && layer.position.x * nx > 0));
  assert.ok(new Set(sparks.map(layer => layer.position.toArray().join(','))).size > 1);
  view.dispose();
 }
});

test('explosion renders separate flash, fire and late smoke phases', () => {
 const view = new ProjectileViews(new THREE.Scene());
 view.consume([{ type: 'projectile-explosion', x: 0, y: 0, z: 0 }]);
 const effect = view.effects[0], layers = name => effect.layers.filter(layer => layer.name === name);
 assert.ok(layers('flash')[0].visible && layers('flash')[0].material.opacity > .8);
 for (let i = 0; i < 3; i++) view.update(.04);
 assert.equal(layers('flash')[0].visible, false); assert.ok(layers('fire').some(layer => layer.visible));
 for (let i = 0; i < 6; i++) view.update(.04);
 assert.ok(layers('fire').every(layer => !layer.visible)); assert.ok(layers('smoke').some(layer => layer.visible && layer.material.opacity > .1));
 for (let i = 0; i < 10; i++) view.update(.04);
 assert.ok(layers('smoke').some(layer => layer.visible && layer.material.opacity > 0));
 view.dispose();
});

test('capsule-only grazing contacts do not leave arrows floating outside visible geometry', async () => {
 const { projectContactToGeometry } = await import('../src/game/fps/presentation.js');
 const geometry = new THREE.BoxGeometry(.6, .7, .36), material = new THREE.MeshBasicMaterial();
 const mesh = new THREE.Mesh(geometry, material), view = new ProjectileViews(new THREE.Scene());
 const target = { ...frame(4), projectContact: (contact, incoming, anchor) => projectContactToGeometry(mesh, anchor, contact, incoming) };
 view.consume([hit({ targetType: 'player', targetId: 'p', generation: 4, collisionPose: {} })], { epoch: 1 });
 view.sync([], 1, [target]);
 assert.equal(view.inspect().embeddedCount, 0);
 assert.equal(view.inspect().counts.impact, 1);
 assert.equal(view.inspect().activeEffects, 1);
 view.dispose(); geometry.dispose(); material.dispose();
});
