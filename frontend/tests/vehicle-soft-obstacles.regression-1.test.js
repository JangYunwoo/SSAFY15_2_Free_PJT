// Regression: ISSUE-001 — raised subway supports must not stop cars
// Found by /qa on 2026-10-29
// Report: .gstack/qa-reports/qa-report-vehicle-soft-obstacles-2026-10-29.md
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clearOfColliders } from '../src/game/collision.js';

const railway = readFileSync(new URL('../src/game/railway.js', import.meta.url), 'utf8');

function grid(collider) {
  return new Map([[0, [collider]]]);
}

test('cars pass through decorative trees and flowers but still stop at buildings', () => {
  assert.equal(clearOfColliders(grid({ type: 'c', x: 0, z: 0, r: 1, decor: true }), 0, 0, 0.2, false, true), true);
  assert.equal(clearOfColliders(grid({ type: 'r', x0: -1, x1: 1, z0: -1, z1: 1 }), 0, 0, 0.2, false, true), false);
});

test('raised subway supports are visual scenery, not vehicle-only walls', () => {
  assert.doesNotMatch(railway, /world\.addCollider\(\{[^}]*vehicle:\s*true[^}]*\}\)/);
});
