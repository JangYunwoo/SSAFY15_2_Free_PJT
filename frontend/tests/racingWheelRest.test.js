import assert from 'node:assert/strict';
import { test } from 'node:test';
import { staticSuspensionLength } from '../src/racing/vehicle/suspension.ts';

test('static preview suspension starts at the same loaded length used by vehicle weight', () => {
  const config = {
    mass: 800,
    wheels: [{}, {}, {}, {}],
    suspensionRestLength: 0.36,
    suspensionStiffness: 22_000,
  };
  const sag = (800 * 9.81) / 4 / 22_000;
  assert.equal(staticSuspensionLength(config), 0.36 - sag);
});

test('extreme static load cannot place a preview wheel above its suspension mount', () => {
  const config = { mass: 2_000, wheels: [{}, {}, {}, {}], suspensionRestLength: 0.1, suspensionStiffness: 1_000 };
  assert.equal(staticSuspensionLength(config), 0);
});
