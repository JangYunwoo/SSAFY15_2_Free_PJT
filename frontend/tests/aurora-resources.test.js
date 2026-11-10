import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createAuroraView } from '../src/game/fps/aurora-view.js';
import { treeGeometry, vcMat } from '../src/game/city.js';

test('aurora scenery owns its resources and registers every destructible piece', () => {
  const shared = [treeGeometry('round'), vcMat()];
  let sharedDisposals = 0;
  const count = () => sharedDisposals++;
  shared.forEach(resource => resource.addEventListener('dispose', count));
  const panel = { id: 'panel', x: 4, y: 2, z: 0, width: .5, height: 4, depth: 7, destructible: true };
  const arena = { solids: [panel], scenery: { trees: [{ x: 0, z: 0, height: 6 }] } };
  for (let visit = 0; visit < 2; visit++) {
    const { group, meshesBySolid } = createAuroraView(new THREE.Scene(), arena);
    const pieces = meshesBySolid.get('panel');
    assert.equal(pieces.length, 3);
    assert.ok(pieces.every(piece => piece.parent === group));
    group.traverse(object => {
      object.geometry?.dispose();
      for (const material of [].concat(object.material || [])) material.dispose();
    });
  }
  shared.forEach(resource => resource.removeEventListener('dispose', count));
  assert.equal(sharedDisposals, 0);
});

test('aurora map creates finite geometry for every solid', async () => {
  const { AURORA_ARENA } = await import('../src/game/fps/aurora-map.js');
  const { group, meshesBySolid } = createAuroraView(new THREE.Scene(), AURORA_ARENA);
  assert.equal(meshesBySolid.size, AURORA_ARENA.solids.length);
  assert.ok(AURORA_ARENA.solids.length > 20);
  group.traverse(object => {
    if (!object.geometry) return;
    const positions = object.geometry.getAttribute('position');
    assert.ok(positions && Array.from(positions.array).every(Number.isFinite), object.name || object.type);
    assert.ok(object.position.toArray().every(Number.isFinite));
    assert.ok(object.scale.toArray().every(Number.isFinite));
  });
  for (const panel of AURORA_ARENA.solids.filter(solid => solid.destructible)) {
    const pieces = meshesBySolid.get(panel.id);
    assert.ok(pieces.length > 1);
    for (const piece of pieces.slice(1)) assert.deepEqual(piece.scale.toArray(), [1, 1, 1]);
  }
});

test('presentation registers aurora panel models through the map dispatcher', async () => {
  const [{ AURORA_ARENA }, { FpsPresentation }] = await Promise.all([
    import('../src/game/fps/aurora-map.js'), import('../src/game/fps/presentation.js'),
  ]);
  const registrations = new Map();
  const presentation = { scene: new THREE.Scene(), destruction: { register: (solid, meshes) => registrations.set(solid.id, meshes) }, buildTargets: () => {} };
  FpsPresentation.prototype.buildArena.call(presentation, AURORA_ARENA);
  assert.equal(presentation.mapView.group.name, 'fps-aurora');
  const panels = AURORA_ARENA.solids.filter(solid => solid.destructible);
  assert.equal(panels.length, 18);
  for (const panel of panels) assert.ok(registrations.get(panel.id).length > 1);
});

