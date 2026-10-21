import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PlaceLabels } from '../src/game/placeLabels.js';

test('all eight visible buildings keep their names instead of turning into unnamed pins', () => {
  class Element {
    style = {}; children = []; nodes = new Map(); offsetWidth = 100; offsetHeight = 36;
    classes = new Set();
    classList = { toggle: (name, on) => on ? this.classes.add(name) : this.classes.delete(name) };
    appendChild(el) { this.children.push(el); }
    prepend(el) { this.children.unshift(el); }
    querySelector(name) { if (!this.nodes.has(name)) this.nodes.set(name, new Element()); return this.nodes.get(name); }
    remove() {}
  }
  const prior = Object.fromEntries(['document', 'innerWidth', 'innerHeight'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, { document: { createElement: () => new Element(), querySelectorAll: () => [] }, innerWidth: 1600, innerHeight: 1000 });
  try {
    const world = { landmarkPins: Array.from({ length: 8 }, (_, i) => ({ name: `건물 ${i}`, x: i * 10 - 35, z: 0 })) };
    const labels = new PlaceLabels(world, new Element());
    const camera = new THREE.OrthographicCamera(-50, 50, 32, -32, 0.1, 200);
    camera.position.set(0, 30, 40); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix();
    labels.update(camera, { show: true, me: { x: 0, z: 0 } });
    assert.equal(labels.list.length, 8);
    for (const label of labels.list) {
      assert.equal(label.el.style.display, '', label.name);
      assert.equal(label.mode, 'full');
      assert.equal(label.el.querySelector('b').textContent, label.name);
    }
    labels.update(camera, { show: false, me: { x: 0, z: 0 } });
    assert.ok(labels.root.classes.has('hidden'));
  } finally {
    for (const [key, descriptor] of Object.entries(prior)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    }
  }
});
