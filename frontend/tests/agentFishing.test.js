// @covers frontend/src/game/others.js
// @covers agents/runner.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as THREE from 'three';
import { fishingMessage } from '../../agents/skills/fishing.mjs';

// Bundle browser JSON imports as Vite does; no WebGL or DOM is required for the
// real observer's fishing mesh/motion methods. No production methods are mocked.
const dir = mkdtempSync(join(tmpdir(), 'agent-fishing-observer-'));
let Others;
try {
  const entry = new URL('../src/game/others.js', import.meta.url);
  const result = await build({ entryPoints: [fileURLToPath(entry)], bundle: true,
    write: false, format: 'esm', platform: 'browser',
    define: { 'import.meta.url': JSON.stringify(entry.href), 'import.meta.env': '{}' } });
  const file = join(dir, 'observer.mjs');
  writeFileSync(file, result.outputFiles[0].text);
  ({ Others } = await import(pathToFileURL(file).href));
} finally { rmSync(dir, { recursive: true, force: true }); }

test('AI fishing messages animate the observer rod and create exactly one held fish', () => {
  const observer = Object.create(Others.prototype);
  observer.world = { scene: new THREE.Scene() };
  const root = new THREE.Group();
  const joints = Object.fromEntries(['armL', 'armR', 'handL', 'handR'].map(k => [k, new THREE.Group()]));
  root.add(...Object.values(joints));
  const resident = { av: { root, joints, s: .8 }, fishPhase: 'off' };
  observer.list = new Map([['ai', resident]]);
  const update = (phase, catchLook = null) => {
    const msg = JSON.parse(JSON.stringify(fishingMessage({ phase, catchLook })));
    observer.fishing('ai', msg.phase, msg.fish);
    observer.fishFor(resident, true, { x: 1, z: 2, yaw: 0 }, 1, performance.now());
  };
  update('charge'); const chargedArm = joints.armR.rotation.x;
  update('wait');
  assert.notEqual(joints.armR.rotation.x, chargedArm);
  assert.equal(resident.fish.rod.parent, joints.handR);
  assert.equal(resident.fish.bobber.visible, true);
  const fish = { speciesCode: 'carp', shape: 'carp', color: '#ffaa33', grade: 'B', lengthCm: 30 };
  update('caught', fish);
  assert.ok(resident.catchMesh?.isObject3D);
  assert.equal(resident.catchMesh.parent, observer.world.scene);
  assert.equal(resident.fish.bobber.visible, false);
  const mesh = resident.catchMesh;
  update('caught', fish);
  assert.equal(resident.catchMesh, mesh, 'keepalive reuses the held fish');
  update('ready');
  assert.equal(resident.catchMesh, null);
  assert.equal(mesh.parent, null);
  observer.fishFor(resident, false, {}, 1, performance.now());
  assert.equal(resident.fish.rod.parent, null);
  assert.equal(resident.fish.bobber.visible, false);
});
