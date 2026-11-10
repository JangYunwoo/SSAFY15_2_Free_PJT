import test from 'node:test';
import assert from 'node:assert/strict';
import { boatFishingDeck, boatYFromRider } from '../src/game/boatFishing.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9,
  `${actual} instead of ${expected}`);

test('observers keep the boat at water height when its rider stands on the fishing deck', () => {
  for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0.73]) {
    for (const y of [-0.12, -0.08, -1.42]) {
      const boat = { x: -120, y, z: 67 };
      const deck = boatFishingDeck({ ...boat, y: boat.y - 0.3, heading });
      near(boatYFromRider(deck.y, true), boat.y);
    }
  }
});

test('starting and stopping fishing preserves the boat height for other players', () => {
  for (const heading of [0, Math.PI / 2, Math.PI, -0.81]) {
    const boat = { x: 45, y: -0.12, z: -23 };
    const seated = { x: boat.x - Math.sin(heading) * 0.55, y: boat.y - 0.3,
      z: boat.z - Math.cos(heading) * 0.55, yaw: heading };
    const deck = { ...boatFishingDeck({ ...boat, y: boat.y - 0.3, heading }), yaw: heading };
    near(boatYFromRider(seated.y, false), boat.y);
    near(boatYFromRider(deck.y, true), boatYFromRider(seated.y, false));
    near(boatYFromRider(seated.y, false), boat.y);
  }
});
