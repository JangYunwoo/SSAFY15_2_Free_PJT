import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CASINO_POKER_MODEL, CASINO_POKER_COLLIDER, CASINO_TABLES, CASINO_BLACKJACK_TABLE } from '../src/game/casinoInterior.js';

test('the placed holdem GLB matches the oval five-chair design sheet', async () => {
  assert.equal(CASINO_POKER_MODEL, 'models/crimson_holdem_table.glb');
  assert.equal(CASINO_TABLES.length, 1);
  assert.equal(CASINO_TABLES[0].kind, 'poker');
  assert.equal(CASINO_BLACKJACK_TABLE.kind, 'blackjack');

  const bytes = readFileSync(new URL(`../public/${CASINO_POKER_MODEL}`, import.meta.url));
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const { scene } = await new GLTFLoader().parseAsync(data, '');
  const names = [];
  scene.traverse((part) => names.push(part.name));
  assert.equal(names.filter((name) => /^Red_swivel_chair_\d$/.test(name)).length, 5);
  for (const name of [
    'Oval_structural_apron', 'Padded_black_oval_rail', 'Red_oval_accent_track',
    'Black_segmented_betting_lane', 'Dealer_chip_tray',
    'Left_black_pedestal', 'Right_black_pedestal',
  ]) assert.ok(names.includes(name), name);
  assert.equal(names.filter((name) => /^Dealer_tray_slot_\d$/.test(name)).length, 9);

  const felt = scene.getObjectByName('Oval_red_playing_felt');
  assert.equal(felt.material.color.getHexString(), 'ba2637');
  const top = new THREE.Box3().setFromObject(scene.getObjectByName('Oval_structural_apron'));
  const topSize = top.getSize(new THREE.Vector3());
  assert.ok(topSize.x / topSize.z > 2, 'tabletop is long and oval, not hexagonal');
  assert.ok(scene.getObjectByName('Oval_structural_apron').geometry.attributes.position.count > 100,
    'rounded ends have curved geometry');
  const bounds = new THREE.Box3().setFromObject(scene);
  const size = bounds.getSize(new THREE.Vector3());
  assert.ok(Math.abs(bounds.min.y) < 0.03, 'table and chairs rest on the floor');
  assert.ok(size.x > 7 && size.x < 8, 'end chairs fit the previous table bay');
  assert.ok(size.z > 3.5 && size.z < 4.5, 'the aisle stays open');
  assert.ok(size.y > 1.1 && size.y < 1.3, 'chair backs have usable height');

  const table = CASINO_TABLES[0];
  assert.ok(table.scale >= 1.7 && table.scale <= 1.8);
  scene.position.set(table.x, 0, table.z);
  scene.rotation.y = table.turn;
  scene.scale.setScalar(table.scale);
  const placed = new THREE.Box3().setFromObject(scene);
  assert.ok(placed.min.x >= CASINO_POKER_COLLIDER.x0 && placed.max.x <= CASINO_POKER_COLLIDER.x1,
    'enlarged chairs stay inside the poker collider');
  assert.ok(placed.min.z >= CASINO_POKER_COLLIDER.z0 && placed.max.z <= CASINO_POKER_COLLIDER.z1,
    'enlarged chairs stay inside the poker collider');
});
