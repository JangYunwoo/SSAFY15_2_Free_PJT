import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DestructionDebris } from '../src/game/fps/destruction-debris.js';

const ground = { id: 'ground', x: 0, y: -.3, z: 0, width: 40, height: .6, depth: 40 };
function fixture(solids = [ground]) {
  const scene = new THREE.Group();
  const original = new THREE.Mesh(new THREE.BoxGeometry(2, 2, .2), new THREE.MeshBasicMaterial());
  scene.add(original);
  return { scene, debris: new DestructionDebris({ solids }), model: { solid: { id: 'wall', kind: 'wall', x: 0, y: 1, z: 0, width: 2, height: 2, depth: .2 }, originals: [original] }, hole: { cell: 3, polygon: [[-.2, .8], [.2, .8], [.15, 1.2], [-.15, 1.2]] } };
}

test('seeded fragments have the same motion at different frame rates', () => {
  const a = fixture(), b = fixture();
  a.debris.emit(a.model, [a.hole], 1); b.debris.emit(b.model, [b.hole], 1);
  assert.equal(a.debris.inspect().count, 2);
  assert.equal(a.scene.children[1].geometry.attributes.position.count, 6);
  for (let i = 0; i < 60; i++) a.debris.update(1 / 60);
  for (let i = 0; i < 30; i++) b.debris.update(1 / 30);
  assert.deepEqual(a.debris.inspect(), b.debris.inspect());
  a.debris.dispose(); b.debris.dispose();
});

test('fragments land on the highest support, rest, fade and disappear', () => {
  const support = { id: 'support', x: 0, y: .2, z: 0, width: 40, height: .4, depth: 40 };
  const { scene, model, hole, debris } = fixture([ground, support]);
  debris.emit(model, [hole], 1);
  debris.update(1.1);
  for (const chunk of debris.inspect().chunks) {
    assert.equal(chunk.phase, 'resting');
    assert.equal(chunk.supportTop, .4);
    assert.equal(chunk.opacity, 1);
    const mesh = scene.children[chunk.index + 1];
    mesh.updateMatrix();
    const pos = mesh.geometry.attributes.position;
    const bottom = Math.min(...Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrix).y));
    assert.ok(Math.abs(bottom - .4) < 1e-6);
  }
  debris.update(.5);
  assert.ok(debris.inspect().chunks.some(chunk => chunk.opacity < 1));
  assert.ok(debris.inspect().chunks.every(chunk => chunk.opacity >= 0 && chunk.opacity <= 1));
  debris.update(2);
  assert.equal(debris.inspect().count, 0);
  assert.equal(scene.children.length, 1);
});

test('debris is bounded and all owned resources are released', () => {
  const { scene, model, hole, debris } = fixture();
  debris.emit(model, Array.from({ length: 40 }, (_, cell) => ({ ...hole, cell })), 1);
  assert.equal(debris.inspect().count, 64);
  assert.equal(scene.children.length, 65);
  const mesh = scene.children[1]; let geometries = 0, materials = 0;
  mesh.geometry.addEventListener('dispose', () => geometries++);
  mesh.material.addEventListener('dispose', () => materials++);
  debris.update(4);
  assert.equal(debris.inspect().count, 0);
  assert.equal(scene.children.length, 1);
  assert.equal(geometries, 1); assert.equal(materials, 1);
  debris.emit(model, [hole], 2); debris.clear(); debris.dispose();
  assert.equal(scene.children.length, 1);
});

test('reduced motion and missing scene produce no fragments', () => {
  const { scene, model, hole } = fixture();
  const reduced = new DestructionDebris({ reducedMotion: true, solids: [ground] });
  reduced.emit(model, [hole], 1);
  assert.equal(reduced.inspect().count, 0);
  scene.remove(model.originals[0]);
  const debris = new DestructionDebris(); debris.emit(model, [hole], 1);
  assert.equal(debris.inspect().count, 0);
});
