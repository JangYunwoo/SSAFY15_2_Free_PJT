import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FirearmEffects } from '../src/game/fps/firearm-effects.js';

const wall = { kind: 'surface', nx: 0, ny: 0, nz: 2 };
const beam = (weaponId = 'laser_smg', contact = wall) => ({ weaponId, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: -1, distance: 4, contact });
const entry = (id, b = beam(), kind = 'remote') => ({ actorId: id, beam: b, source: { kind } });
const matrix = (scene, name, index = 0) => { const m = new THREE.Matrix4(); scene.getObjectByName(`fps-firearm-continuous${name}`).getMatrixAt(index, m); return m; };
const position = m => new THREE.Vector3().setFromMatrixPosition(m);
const close = (a, b) => assert.ok(a.distanceTo(b) < 1e-5, `${a.toArray()} != ${b.toArray()}`);

test('current contact owns normal-aligned hotspot and moving bounded particles', () => {
  const scene = new THREE.Scene(), fx = new FirearmEffects(scene);
  for (const id of ['laser_smg', 'laser_rifle', 'laser_lmg']) {
    fx.setBeams([entry('a', beam(id), 'local')]); fx.update(.016);
    let state = fx.inspect();
    assert.deepEqual(state.continuousImpactCounts, { hotspots: 1, sparks: 6, wisps: 2 });
    assert.equal(state.continuousImpacts[0].weaponId, id);
    assert.equal(state.continuousImpacts[0].source, 'local');
    close(position(matrix(scene, 'Hotspots')), new THREE.Vector3(0, 0, -3.997));
    const q = new THREE.Quaternion(), scale = new THREE.Vector3(), p = new THREE.Vector3();
    matrix(scene, 'Hotspots').decompose(p, q, scale);
    close(new THREE.Vector3(0, 0, 1).applyQuaternion(q), new THREE.Vector3(0, 0, 1));
    for (let i = 0; i < 6; i++) assert.ok(position(matrix(scene, 'Sparks', i)).z >= -3.997);
    const moved = { ...beam(id, { kind: 'victim', nx: 2, ny: 0, nz: 0 }), x: 3, blockedByMuzzle: true };
    fx.setBeams([entry('a', moved)]); fx.update(0);
    state = fx.inspect(); assert.equal(state.continuousImpacts[0].kind, 'victim');
    close(position(matrix(scene, 'Hotspots')), new THREE.Vector3(3.003, 0, -4));
    matrix(scene, 'Hotspots').decompose(p, q, scale); close(new THREE.Vector3(0, 0, 1).applyQuaternion(q), new THREE.Vector3(1, 0, 0));
    for (let i = 0; i < 6; i++) assert.ok(position(matrix(scene, 'Sparks', i)).x >= 3.003 - 1e-5);
  }
  for (const contact of [{ kind: 'miss' }, { kind: 'surface', nx: 0, ny: 0, nz: 0 }, { kind: 'victim', nx: NaN, ny: 1, nz: 0 }, { kind: 'other', nx: 0, ny: 0, nz: 1 }]) {
    fx.setBeams([entry('a', beam('laser_smg', contact))]); fx.update(0);
    assert.deepEqual(fx.inspect().continuousImpactCounts, { hotspots: 0, sparks: 0, wisps: 0 });
  }
  fx.setBeams([entry('a')]); fx.update(0); fx.setBeams([]);
  assert.deepEqual(fx.inspect().continuousImpactCounts, { hotspots: 0, sparks: 0, wisps: 0 });
  fx.dispose(); assert.equal(scene.children.length, 0);
});

test('capacity, invalid time, reuse and reduced motion', () => {
  const scene = new THREE.Scene(), fx = new FirearmEffects(scene);
  fx.setBeams(Array.from({ length: 40 }, (_, i) => entry(`actor${i}`)));
  for (const dt of [0, -1, NaN, 1e8]) { fx.update(dt); assert.deepEqual(fx.inspect().continuousImpactCounts, { hotspots: 32, sparks: 192, wisps: 64 }); }
  const hotspot = scene.getObjectByName('fps-firearm-continuousHotspots');
  fx.clear(); assert.equal(hotspot.count, 0);
  fx.reducedMotion = true; fx.setBeams([entry('a')]); fx.update(1);
  assert.deepEqual(fx.inspect().continuousImpactCounts, { hotspots: 1, sparks: 0, wisps: 0 });
  const before = matrix(scene, 'Hotspots').elements.slice(); fx.update(5); assert.deepEqual(matrix(scene, 'Hotspots').elements, before);
  fx.reducedMotion = false; fx.update(0); assert.equal(fx.inspect().continuousImpactCounts.sparks, 6);
  assert.equal(fx.emit({ type: 'shot', ...beam('laser_pistol') }), true); fx.update(0); assert.equal(fx.inspect().counts.beams, 1);
  fx.dispose(); assert.equal(scene.children.length, 0);
});

test('distant contacts stay readable with capped scaling and retain the exact hit anchor',()=>{
 const scene=new THREE.Scene(),fx=new FirearmEffects(scene),camera=new THREE.PerspectiveCamera();
 const samples=[];
 for(const distance of [4,12,30,100]){
  fx.setBeams([entry('a',{...beam(),distance})]);fx.update(.016,{camera});
  const impact=fx.inspect().continuousImpacts[0],m=matrix(scene,'Hotspots'),scale=new THREE.Vector3();m.decompose(new THREE.Vector3(),new THREE.Quaternion(),scale);
  close(position(m),new THREE.Vector3(0,0,-distance+.003));
  assert.ok(impact.visualScale>=1&&impact.visualScale<=3.5);assert.ok(Math.abs(scale.x-impact.hotspotSize)<1e-6);samples.push(scale.x);
 }
 assert.ok(samples[1]>samples[0]);assert.equal(samples[2],samples[3]);fx.dispose();
});
