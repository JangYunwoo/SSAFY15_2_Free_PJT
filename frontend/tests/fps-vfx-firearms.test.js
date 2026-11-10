import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FirearmEffects } from '../src/game/fps/firearm-effects.js';
const ray = { x: 0, y: 1, z: 0, dx: 0, dy: 0, dz: -1, distance: 4 };
const wall = { kind: 'surface', nx: 0, ny: 0, nz: 1 };
const entry = (actorId, contact = wall) => ({ actorId, beam: { ...ray, weaponId: 'laser_rifle', contact } });
test('release clears rendered beams and contact immediately while another actor remains', () => {
  const scene = new THREE.Scene(), fx = new FirearmEffects(scene);
  fx.setBeams([entry('a'), entry('b')]); fx.update(0);
  assert.ok(scene.getObjectByName('fps-firearm-continuous-beams').count > 0);
  assert.equal(fx.inspect().continuousImpactCounts.hotspots, 2);
  fx.setBeams([entry('b', { kind: 'miss' })]);
  assert.equal(scene.getObjectByName('fps-firearm-continuous-beams').count, 0);
  assert.deepEqual(fx.inspect().continuousImpactCounts, { hotspots: 0, sparks: 0, wisps: 0 });
  fx.update(0);
  assert.equal(fx.inspect().continuousBeams.length, 1);
  assert.equal(fx.inspect().continuousImpactCounts.hotspots, 0);
  fx.setBeams([]); assert.equal(scene.getObjectByName('fps-firearm-continuous-beams').count, 0);
  fx.dispose(); assert.equal(scene.children.length, 0);
});
test('ballistic chips and pulse impacts require surface contact and expire', () => {
  const fx = new FirearmEffects(new THREE.Scene());
  for (const weaponId of ['rifle', 'laser_pistol']) { fx.emit({ type: 'shot', weaponId, ...ray, contact: wall }); fx.update(0); }
  let state = fx.inspect();
  assert.equal(state.impacts.filter(p => p.kind === 'chip').length, 1);
  assert.deepEqual(state.energyImpacts[0].endpoint, [0, 1, -4]);
  fx.update(1); fx.update(1);
  state = fx.inspect(); assert.equal(state.impacts.length, 0); assert.equal(state.energyImpacts.length, 0);
  for (const weaponId of ['rifle', 'laser_pistol']) { fx.emit({ type: 'shot', weaponId, ...ray, contact: { kind: 'miss' } }); fx.update(0); }
  state = fx.inspect(); assert.equal(state.impacts.length, 0); assert.equal(state.energyImpacts.length, 0);
  fx.dispose();
});

test('pulse and continuous beams render straight from muzzle to endpoint while aim moves', () => {
  for (const continuous of [false, true]) for (const reducedMotion of [false, true]) {
    const scene = new THREE.Scene(), fx = new FirearmEffects(scene, { reducedMotion });
    const muzzle = new THREE.Vector3(.25, .8, -.3);
    const source = { kind: 'remote', view: { emissionPose: () => ({ muzzle, rotation: new THREE.Quaternion() }) } };
    for (const dx of [0, .3, -.4]) for (const blockedByMuzzle of [false, true]) {
      fx.clear();
      muzzle.x = .25 + dx * .1;
      const shot = { ...ray, dx, blockedByMuzzle, weaponId: continuous ? 'laser_rifle' : 'laser_pistol' };
      if (continuous) fx.setBeams([{ actorId: 'a', beam: shot, source }]);
      else fx.emit({ ...shot, type: 'shot' }, source);
      fx.update(0);
      const mesh = scene.getObjectByName(continuous ? 'fps-firearm-continuous-beams' : 'fps-firearm-beams');
      assert.equal(mesh.count, reducedMotion ? 1 : 2, 'one straight segment per glow layer');
      const start = blockedByMuzzle ? new THREE.Vector3(ray.x, ray.y, ray.z) : muzzle;
      const end = new THREE.Vector3(ray.x + dx * ray.distance, ray.y, -ray.distance);
      for (let i = 0; i < mesh.count; i++) {
        const matrix = new THREE.Matrix4(); mesh.getMatrixAt(i, matrix);
        assert.ok(new THREE.Vector3(0, -.5, 0).applyMatrix4(matrix).distanceTo(start) < 1e-6);
        assert.ok(new THREE.Vector3(0, .5, 0).applyMatrix4(matrix).distanceTo(end) < 1e-6);
      }
    }
    fx.dispose();
  }
});
