import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createAgentExamView } from '../src/game/agentExamView.js';
import { createLicenseTest } from '../src/game/licenseTest.js';

const settle = () => new Promise((resolve) => setImmediate(resolve));
test('observers choose independent overlays and copied event snapshots reuse scene props', async () => {
  const exam = createLicenseTest({ seed: 1 }), scene = new THREE.Scene(), states = [];
  let own = false;
  const view = createAgentExamView({ world: { scene }, ui: { set: (s) => states.push(s) }, playerPos: () => ({ x: 44, z: -110 }),
    playerExamActive: () => own, read: async () => ({ items: [{ playerId: 'a', nickname: 'A', exam: structuredClone(exam) }] }) });
  view.tick(1, true); await settle();
  view.select('a'); view.tick(.1, true);
  const group = scene.children[0], count = group.children.length;
  assert.equal(group.visible, true);
  view.tick(1, true); await settle(); view.tick(.1, true);
  assert.equal(group.children.length, count);
  own = true; view.tick(.1, true); assert.equal(group.visible, false);
  view.dispose(); assert.equal(scene.children.length, 0);
  assert.equal(states.at(-1).agentExams, null);
});
test('late polling responses cannot reopen an overlay after leaving the yard or disposing', async () => {
  for (const dispose of [false, true]) {
    let resolve; const states = [], scene = new THREE.Scene();
    const view = createAgentExamView({ world: { scene }, ui: { set: (s) => states.push(s) }, playerPos: () => ({ x: 44, z: -110 }), playerExamActive: () => false,
      read: () => new Promise((done) => { resolve = done; }) });
    view.tick(1, true);
    if (dispose) view.dispose(); else view.tick(.1, false);
    resolve({ items: [{ playerId: 'late' }] }); await settle();
    assert.equal(states.some((s) => s.agentExams?.items?.length), false);
    if (!dispose) view.dispose();
  }
});
