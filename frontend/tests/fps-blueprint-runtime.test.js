// @covers ../../assets/fps/blueprint-inventory.json
// @covers ../../assets/fps/blueprints/
// @covers ../public/fps-assets/
// @covers ../../tools/fps/build_blueprint_assets.py
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRifleAsset } from '../src/game/fps/rifle-view.js';
import { WEAPONS, WEAPON_IDS } from '../src/game/fps/weapons.js';

const inventory = JSON.parse(await readFile(new URL('../../assets/fps/blueprint-inventory.json', import.meta.url)));
async function load(path) {
 const bytes = await readFile(new URL('../../' + path, import.meta.url));
 return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
}
const player = { alive: true, vx: 0, vz: 0, yaw: 0, pitch: 0, grounded: true };
const frame = (id, extra = {}) => ({ player, rifle: { weaponId: id, phase: 'ready', magazine: WEAPONS[id].magazineSize, reserve: WEAPONS[id].reserve, reloadProgress: 0, ...extra } });
const visibleMeshes = root => {
 const meshes = [];
 root.traverseVisible(node => {
  if (!node.isMesh || node.name === 'fps-muzzle-flash' || !node.geometry?.index) return;
  const positions = node.geometry.attributes.position, indices = node.geometry.index;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let area = 0;
  for (let i = 0; i < indices.count; i += 3) {
   a.fromBufferAttribute(positions, indices.getX(i)); b.fromBufferAttribute(positions, indices.getX(i + 1)); c.fromBufferAttribute(positions, indices.getX(i + 2));
   area += b.sub(a).cross(c.sub(a)).lengthSq();
  }
  if (area > 1e-18) meshes.push(node);
 });
 return meshes;
};

for (const id of WEAPON_IDS) test(`blueprint ${id} preserves runtime poses and usable switching`, async () => {
 const record = inventory.records.find(item => item.id === id);
 const original = await load(record.path);
 const candidate = await load(`frontend/public/fps-assets/dongle-${id}-design-v1.glb`);
 const oldView = createRifleAsset(original).create({ weaponId: id });
 const view = createRifleAsset(candidate).create({ weaponId: id });
 const cameras = [oldView, view].map(model => {
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, .01, 10); camera.add(model.root); return camera;
 });
 try {
  const poses = [{ phase: 'ready' }, { phase: 'reloading', reloadProgress: .45, magazine: 0 }, { phase: 'reloading', reloadProgress: .45, magazine: 1 }, { phase: 'attacking', attackProgress: .45 }, { phase: 'charging', chargeProgress: .7 }, { phase: 'throwing', throwProgress: .55, throwReleased: true }];
  for (const pose of poses) {
   oldView.reset(); view.reset();
   for (const model of [oldView, view]) model.update(frame(id, pose), {}, .016);
   assert.deepEqual(view.inspect(cameras[1]), oldView.inspect(cameras[0]), `${id} ${pose.phase} pose contract`);
  }
  oldView.reset(); view.reset();
  for (let i = 0; i < 20; i++) view.update(frame(id), { aimHeld: true }, .05);
  const ready = view.inspect(cameras[1]);
  const aiming = WEAPONS[id].aimMode !== 'none';
  assert.equal(ready.ads, aiming ? 1 : 0);
  if (aiming) assert.ok(ready.sights.every(point => Math.abs(point[0]) < 1e-6 && Math.abs(point[1]) < 1e-6), 'frozen sights still align');
  const meshes = visibleMeshes(view.root);
  assert.ok(meshes.length >= 3, 'visible replacement geometry exists');
  const boxes = meshes.map(mesh => new THREE.Box3().setFromObject(mesh));
  const seed = boxes.reduce((largest, box, index) => box.getSize(new THREE.Vector3()).length() > boxes[largest].getSize(new THREE.Vector3()).length() ? index : largest, 0);
  const connected = new Set([seed]), queue = [seed];
  for (let i = 0; i < queue.length; i++) {
   const contact = boxes[queue[i]].clone().expandByScalar(.006);
   for (let j = 0; j < boxes.length; j++) if (!connected.has(j) && contact.intersectsBox(boxes[j])) { connected.add(j); queue.push(j); }
  }
  assert.equal(connected.size, meshes.length, `${id} detached ready surfaces: ${meshes.filter((_, i) => !connected.has(i)).map(mesh => mesh.name).join(', ')}`);
  for (const phase of ['Holster', 'Equip']) {
   const other = id === 'rifle' ? 'smg' : 'rifle';
   const transition = phase === 'Holster' ? { fromId: id, toId: other, progress: .5 } : { fromId: other, toId: id, progress: .5 };
   view.update(frame(id, { phase: 'switching', transition }), {}, 0);
   view.root.updateWorldMatrix(true, true);
   let highest = -Infinity;
   for (const mesh of visibleMeshes(view.root)) {
    const box = new THREE.Box3().setFromObject(mesh);
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) highest = Math.max(highest, new THREE.Vector3(x, y, z).project(cameras[1]).y);
   }
   assert.ok(highest < -1, `${id} ${phase} clears frame, highest ${highest}`);
  }
 } finally { oldView.dispose(); view.dispose(); }
});
