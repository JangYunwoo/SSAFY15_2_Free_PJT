import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CASINO_BLACKJACK_MODEL, CASINO_BLACKJACK_TABLE, CASINO_BLACKJACK_COLLIDERS,
  CASINO_BLACKJACK_INTERACTION, casinoSpotDistance, CasinoInterior } from '../src/game/casinoInterior.js';

test('blackjack GLB has the blue D-shaped table and six matching player chairs', async () => {
  const bytes = readFileSync(new URL(`../public/${CASINO_BLACKJACK_MODEL}`, import.meta.url));
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const { scene } = await new GLTFLoader().parseAsync(data, '');
  const names = [];
  scene.traverse((part) => names.push(part.name));
  const chairs = names.filter((name) => /^Navy_swivel_chair_\d$/.test(name));
  assert.equal(chairs.length, 6);
  assert.equal(names.filter((name) => /^Player_betting_circle_\d$/.test(name)).length, 7);
  for (const name of ['Padded_D_shaped_black_rail', 'Dealer_chip_tray_black_inset',
    'Black_dealer_card_shoe', 'Left_black_table_pedestal', 'Right_black_table_pedestal']) {
    assert.ok(names.includes(name), `${name} exists`);
  }
  const felt = scene.getObjectByName('Royal_blue_D_shaped_playing_felt');
  assert.equal(felt.material.color.getHexString(), '174b9d');
  const railBounds = new THREE.Box3().setFromObject(scene.getObjectByName('Padded_D_shaped_black_rail'));
  assert.ok(railBounds.min.z < -0.85 && railBounds.max.z > 1.85,
    'the dealer side is straight and the player side projects forward');
  assert.ok(railBounds.max.x - railBounds.min.x > 5.5, 'the curved table is full width');

  const bounds = new THREE.Box3().setFromObject(scene);
  assert.ok(Math.abs(bounds.min.y) < 0.03, 'chairs and pedestals stand on the floor');
  assert.ok(bounds.max.y > 1.25 && bounds.max.y < 1.5, 'chair backs and card shoe have the planned height');
  assert.ok(bounds.min.x < -3.7 && bounds.max.x > 3.7, 'chairs flank both sides');
  assert.ok(bounds.max.z > 2.7, 'front chairs follow the player edge');

  scene.rotation.y = CASINO_BLACKJACK_TABLE.turn;
  const previousRightEdge = 15 + new THREE.Box3().setFromObject(scene).max.x;
  assert.equal(CASINO_BLACKJACK_TABLE.scale, 1.5);
  scene.position.set(CASINO_BLACKJACK_TABLE.x, 0, CASINO_BLACKJACK_TABLE.z);
  scene.scale.setScalar(CASINO_BLACKJACK_TABLE.scale);
  scene.updateMatrixWorld(true);
  assert.equal(CASINO_BLACKJACK_COLLIDERS.length, 7, 'D-shaped table plus six chair colliders');
  for (const [index, chairName] of chairs.entries()) {
    const position = scene.getObjectByName(chairName).getWorldPosition(new THREE.Vector3());
    const collider = CASINO_BLACKJACK_COLLIDERS[index + 1];
    assert.ok(Math.hypot(position.x - collider.x, position.z - collider.z) < 0.001,
      `chair ${index + 1} collision follows the GLB position`);
  }
  const placed = new THREE.Box3().setFromObject(scene);
  assert.ok(Math.abs(placed.max.x - previousRightEdge) < 0.01,
    'the enlarged table keeps its previous rightmost edge aligned');
  assert.ok(placed.max.x < 22 - 0.45, 'the blackjack model stays inside the east wall');
});

test('blackjack collision follows its silhouette and can be approached from every side', () => {
  const table = CASINO_BLACKJACK_TABLE;
  const walk = CasinoInterior.prototype.canWalk;
  const room = { colliders: CASINO_BLACKJACK_COLLIDERS };
  const at = (localX, localZ) => ({
    x: table.x + (localX * Math.cos(table.turn) + localZ * Math.sin(table.turn)) * table.scale,
    z: table.z + (-localX * Math.sin(table.turn) + localZ * Math.cos(table.turn)) * table.scale,
  });
  assert.equal(walk.call(room, table.x, table.z), false, 'blue tabletop blocks walking');
  for (const chair of CASINO_BLACKJACK_COLLIDERS.slice(1)) {
    assert.equal(walk.call(room, chair.x, chair.z), false, 'each chair blocks walking');
  }
  const emptyCorner = at(2.6, -1.7);
  assert.equal(walk.call(room, emptyCorner.x, emptyCorner.z), true,
    'a corner outside the D shape is no longer blocked by a rectangular collider');
  for (const [side, position] of Object.entries({
    dealer: at(0, -1.5),
    players: at(0, 3.52),
    left: at(-4.45, -0.2),
    right: at(4.45, -0.2),
  })) {
    assert.equal(walk.call(room, position.x, position.z), true, `${side} approach is walkable`);
    assert.ok(casinoSpotDistance(CASINO_BLACKJACK_INTERACTION, position.x, position.z) < CASINO_BLACKJACK_INTERACTION.r,
      `${side} approach shows the interaction`);
  }
});
