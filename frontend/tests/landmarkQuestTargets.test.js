import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANDMARKS } from '../src/game/seoulMap.js';

test('every server landmark quest destination matches its building entrance', () => {
  const sql = readFileSync(new URL('../../backend/src/main/resources/db/migration/V32__landmark_quest_destinations.sql', import.meta.url), 'utf8');
  const targets = [...sql.matchAll(/\('([A-Z_0-9]+)','([a-z_0-9]+)',(-?[\d.]+),(-?[\d.]+)\)/g)];
  assert.equal(targets.length, 16);
  for (const [, code, id, x, z] of targets) {
    const building = LANDMARKS.find((l) => l.id === id);
    assert.ok(building?.door, `${code} must refer to a building entrance`);
    assert.ok(Math.abs(Number(x) - building.x - building.door[0]) < 1e-6, `${code}: entrance x`);
    assert.ok(Math.abs(Number(z) - building.z - building.door[1]) < 1e-6, `${code}: entrance z`);
  }
});
