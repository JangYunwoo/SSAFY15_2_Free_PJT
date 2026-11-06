import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ProjectileViews } from '../src/game/fps/projectile-view.js';
const shot = (id, kind, x) => ({ id, kind, position: { x, y: 1, z: 0 }, velocity: { x: 1, y: 0, z: 0 }, ageTicks: 12, fuseRemaining: 1 });
test('trails follow bounded observed positions and clear on impact, removal and epoch', () => {
 const scene = new THREE.Scene(), view = new ProjectileViews(scene);
 for (let x = 0; x < 12; x++) view.sync([shot('a', 'arrow', x), shot('d', 'disc', x)], 1);
 for (const [kind, limit] of [['arrow', 6], ['disc', 8]]) {
  const line = scene.getObjectByName(`fps-projectile-trail-${kind}`), positions = line.geometry.getAttribute('position');
  assert.equal(positions.count, limit); assert.equal(positions.getX(positions.count - 1), 11);
  assert.equal(line.material.depthTest, true); assert.equal(line.material.depthWrite, false);
 }
 view.consume([{ type: 'projectile-impact', kind: 'arrow', projectileId: 'a', x: 11, y: 1, z: 0 }]);
 view.sync([shot('a', 'arrow', 11), shot('d', 'disc', 12)], 1);
 assert.equal(scene.getObjectByName('fps-projectile-trail-arrow'), undefined);
 view.sync([], 1); assert.equal(scene.getObjectByName('fps-projectile-trail-disc'), undefined);
 view.sync([shot('d', 'disc', 0)], 1); view.sync([], 2);
 assert.equal(scene.getObjectByName('fps-projectile-trail-disc'), undefined);
 view.dispose(); assert.equal(scene.children.length, 0);
});
test('trail samples expire and reduced motion creates no trails', () => {
 const scene = new THREE.Scene(), view = new ProjectileViews(scene);
 view.sync([shot('d', 'disc', 0)], 1); view.sync([shot('d', 'disc', 1)], 1);
 for (let i = 0; i < 4; i++) view.update(.05);
 assert.equal(scene.getObjectByName('fps-projectile-trail-disc').visible, false);
 view.dispose();
 const quiet = new ProjectileViews(scene, { reducedMotion: true });
 quiet.sync([shot('a', 'arrow', 0), shot('d', 'disc', 0)], 1);
 quiet.sync([shot('a', 'arrow', 1), shot('d', 'disc', 1)], 1);
 assert.equal(quiet.trails.size, 0); quiet.dispose();
});

test('explosion changes from fire to smoke with expanding ground dust and releases its textures', () => {
 const scene = new THREE.Scene(), view = new ProjectileViews(scene, { solids: [{x:0,y:-.3,z:0,width:40,depth:40,height:.6}] });
 const effect = view.effects[0];
 const fire = effect.layers.find(layer => layer.name === 'fire');
 const smoke = effect.layers.find(layer => layer.name === 'smoke');
 const ring = effect.layers.find(layer => layer.name === 'ring');
 const firePixels = fire.material.map.image.data, smokePixels = smoke.material.map.image.data;
 assert.notDeepEqual(firePixels, smokePixels);
 assert.ok(firePixels.some((value, i) => i % 4 === 3 && value > 0 && value < 255));
 const disposed = [];
 for (const texture of [fire.material.map, smoke.material.map, ring.material.map]) texture.addEventListener('dispose', () => disposed.push(texture));
 view.consume([{ type: 'projectile-explosion', x: 0, y: 0, z: 0, radius: 3 }]);
 assert.equal(fire.visible, true);
 view.update(.05);
 assert.equal(ring.visible, true);
 assert.ok(Math.abs(ring.getWorldPosition(new THREE.Vector3()).y - .008) < 1e-8);
 const initialScale = ring.scale.x;
 assert.ok(new THREE.Vector3(0, 0, 1).applyQuaternion(ring.quaternion).distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-6);
 for (let i = 0; i < 6; i++) view.update(.05);
 assert.equal(fire.visible, false); assert.equal(smoke.visible, true);
 assert.ok(ring.scale.x > initialScale);
 for (let i = 0; i < 12; i++) view.update(.05);
 assert.equal(view.inspect().activeEffects, 0);
 view.dispose(); assert.equal(disposed.length, 3); assert.equal(scene.children.length, 0);
});

test('airborne explosions do not invent a dust plane and platform dust stays on its top', () => {
 const scene = new THREE.Scene(), view = new ProjectileViews(scene, { solids: [{x:0,y:.5,z:0,width:2,depth:2,height:1}] });
 view.consume([{type:'projectile-explosion',x:0,y:2.5,z:0}]); view.update(.05);
 assert.equal(view.effects[0].layers.at(-1).visible,false);
 view.consume([{type:'projectile-explosion',x:0,y:1.2,z:0}]); view.update(.05);
 const dust=view.effects[1].layers.at(-1);
 assert.equal(dust.visible,true); assert.ok(Math.abs(dust.getWorldPosition(new THREE.Vector3()).y-1.008)<1e-8);
 view.dispose();
});

test('explosion lobes scale with event radius within a bounded visual extent', () => {
 const view=new ProjectileViews(new THREE.Scene());
 for(const radius of [1,3,300]) view.consume([{type:'projectile-explosion',x:0,y:1,z:0,radius}]);
 const scales=view.effects.slice(0,3).map(effect=>effect.layers.find(layer=>layer.name==='fire').scale.x);
 assert.ok(scales[1]>scales[0]); assert.ok(scales[2]<scales[1]*1.2); view.dispose();
});

test('reduced motion retains a restrained explosion without the expanding dust ring', () => {
 const scene = new THREE.Scene(), view = new ProjectileViews(scene, { reducedMotion: true });
 view.consume([{ type: 'projectile-explosion', x: 0, y: 0, z: 0 }]);
 view.update(.05);
 assert.deepEqual(view.inspect().effects[0].layers, ['smoke']);
 for (let i = 0; i < 19; i++) view.update(.05);
 assert.equal(view.inspect().activeEffects, 0);
 view.dispose();
});
