import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createGardenView } from '../src/game/fps/garden-view.js';
import { treeGeometry, vcMat } from '../src/game/city.js';
import { flowerGeometries, lampGeometries } from '../src/game/nature.js';

test('garden cleanup leaves world resources intact across visits', () => {
  const context = new Proxy({}, { get: (_, key) => key === 'measureText' ? () => ({ width: 10 }) : () => {} });
  globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }), createElement: () => ({ getContext: () => context }) };
  const shared = [treeGeometry('round'), flowerGeometries().stem, flowerGeometries().tulip, lampGeometries().basic.body, lampGeometries().basic.glass, vcMat()];
  let disposedShared = 0;
  for (const resource of shared) resource.addEventListener('dispose', () => disposedShared++);
  const arena = { solids: [{ id: 'hall', x: 0, y: 3, z: 0, width: 40, height: 6, depth: 10 }], scenery: { buildings: [{ id: 'hall' }], trees: [{ x: 0, z: 0, kind: 'round' }] } };
  const visit = () => {
    const { group } = createGardenView(new THREE.Scene(), arena);
    const floor = group.children.find(child => child.material?.map);
    const repeat = floor.material.map.repeat.clone();
    group.traverse(object => {
      object.geometry?.dispose();
      for (const material of [].concat(object.material || [])) { material.map?.dispose(); material.dispose(); }
    });
    return repeat;
  };
  assert.deepEqual(visit().toArray(), visit().toArray());
  assert.equal(disposedShared, 0);
  delete globalThis.document;
});

