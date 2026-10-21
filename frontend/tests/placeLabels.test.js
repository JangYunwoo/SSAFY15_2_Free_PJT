import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { PlaceLabels, isNearPlace, PLACE_LABEL_EXIT_MS } from '../src/game/placeLabels.js';

function element() {
  const classes = new Set(), nodes = {};
  return {
    style: {}, attributes: {}, children: [], offsetWidth: 120, offsetHeight: 64,
    classList: {
      add(...names) { names.forEach((n) => classes.add(n)); },
      remove(...names) { names.forEach((n) => classes.delete(n)); },
      toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); },
    },
    querySelector(selector) { return nodes[selector] ||= element(); },
    appendChild(child) { this.children.push(child); },
    prepend(child) { this.children.unshift(child); },
    setAttribute(name, value) { this.attributes[name] = value; },
    remove() { this.removed = true; },
  };
}

function fixture(t) {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  for (const [name, value] of Object.entries({ document: { createElement: element, querySelectorAll: () => [] }, innerWidth: 1280, innerHeight: 720 })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => { if (original) Object.defineProperty(globalThis, name, original); else delete globalThis[name]; });
  }
  const labels = new PlaceLabels({ landmarkPins: [{ name: '박물관', a: { x: 0, z: 0, y: 2, hw: 2, hd: 2 } }] }, element());
  const camera = new THREE.PerspectiveCamera(46, 1280 / 720, 0.1, 400);
  camera.position.set(0, 8, 20); camera.lookAt(0, 2, 0);
  return { labels, L: labels.list[0], camera, time(ms) { now = ms; }, update(z, show = true) { labels.update(camera, { show, me: { x: 0, z } }); } };
}

test('proximity uses the building footprint, including large buildings and diagonal corners', () => {
  const building = { x: 0, z: 0, hw: 10, hd: 8 };
  assert.equal(isNearPlace(building, { x: 15, z: 0 }), true);
  assert.equal(isNearPlace(building, { x: 17, z: 0 }), false);
  assert.equal(isNearPlace(building, { x: 17, z: 0 }, true), true);
  assert.equal(isNearPlace(building, { x: 18, z: 0 }, true), false);
  assert.equal(isNearPlace(building, { x: 15, z: 13 }), false);
});

test('all eight nearby buildings retain their names without a five-label cap', (t) => {
  fixture(t);
  const world = { landmarkPins: Array.from({ length: 8 }, (_, i) => ({ name: `건물 ${i}`, x: i * 2 - 7, z: 0 })) };
  const labels = new PlaceLabels(world, element());
  const camera = new THREE.OrthographicCamera(-10, 10, 16, -16, 0.1, 200);
  camera.position.set(0, 30, 40); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix();
  labels.update(camera, { show: true, me: { x: 0, z: 0 } });
  for (const label of labels.list) {
    assert.equal(label.state, 'visible', label.name);
    assert.equal(label.el.querySelector('b').textContent, label.name);
  }
});

test('overlapping nearby labels keep both names by stacking upward', (t) => {
  const f = fixture(t);
  const labels = new PlaceLabels({ landmarkPins: [{ name: '가게 1', x: 0, z: 0 }, { name: '가게 2', x: 0, z: 0 }] }, element());
  labels.update(f.camera, { show: true, me: { x: 0, z: 0 } });
  assert.ok(labels.list.every(label => label.state === 'visible'));
  assert.notEqual(labels.list[0].el.style.transform, labels.list[1].el.style.transform);
  assert.ok(parseFloat(labels.list[1].leader.style.height) > 0, 'displaced labels keep a line to the original place');
  assert.equal(labels.list[1].leader.style.display, '');
});

test('distant labels stay hidden, departure animates before removing the bubble and pin', (t) => {
  const f = fixture(t), { L } = f;
  f.update(30);
  assert.equal(L.state, 'hidden');
  assert.equal(L.el.style.display, 'none');
  f.update(7);
  assert.equal(L.state, 'visible');
  assert.equal(L.el.classList.contains('is-entering'), true);
  assert.equal(L.el.attributes['aria-hidden'], 'false');
  f.update(8.1); // Still close enough after entering: no boundary flicker.
  assert.equal(L.state, 'visible');
  f.time(100); f.update(10);
  assert.equal(L.state, 'leaving');
  assert.equal(L.el.style.display, '');
  assert.equal(L.el.classList.contains('is-leaving'), true);
  assert.equal(L.el.attributes['aria-hidden'], 'true');
  f.time(100 + PLACE_LABEL_EXIT_MS - 1); f.update(10);
  assert.equal(L.state, 'leaving');
  f.time(100 + PLACE_LABEL_EXIT_MS); f.update(10);
  assert.equal(L.state, 'hidden');
  assert.equal(L.el.style.display, 'none');
  f.update(9);
  assert.equal(L.state, 'hidden');
  f.update(7);
  assert.equal(L.state, 'visible');
  assert.equal(L.el.classList.contains('is-entering'), true);
});

test('returning mid-exit cancels removal and starts the pop again', (t) => {
  const f = fixture(t), { L } = f;
  f.update(7);
  f.time(100); f.update(10);
  f.time(150); f.update(7);
  assert.equal(L.state, 'visible');
  assert.equal(L.el.classList.contains('is-leaving'), false);
  assert.equal(L.el.classList.contains('is-entering'), true);
  f.time(500); f.update(7);
  assert.equal(L.el.style.display, '');
  assert.equal(L.el.attributes['aria-hidden'], 'false');
});

test('offscreen, covered, and non-world labels hide immediately and reset their lifecycle', (t) => {
  const f = fixture(t), { L, labels, camera } = f;
  f.update(7);
  camera.lookAt(0, 8, 40); f.update(7);
  assert.equal(L.el.style.display, 'none');
  camera.lookAt(0, 2, 0); f.update(7);
  assert.equal(L.state, 'visible');
  labels.hudBoxes = () => [{ x0: 0, y0: 0, x1: 1280, y1: 720 }];
  f.update(7);
  assert.equal(L.el.style.display, 'none');
  labels.hudBoxes = () => [];
  f.update(7);
  f.time(100); f.update(10);
  f.update(10, false);
  assert.equal(L.state, 'hidden');
  assert.equal(L.nearby, false);
  assert.equal(L.el.style.display, 'none');
  f.update(9);
  assert.equal(L.state, 'hidden');
  labels.dispose();
  assert.equal(labels.root.removed, true);
});
