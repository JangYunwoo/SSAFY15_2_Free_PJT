import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NAMES, settingsChanged, validSettings } from '../admin/npcVoiceSettings.js';

const settings = { gender: 'female', age: 'young_adult', tone: 'moderate', style: 'normal', speed: 1, seed: 23 };
test('voice editor exposes all 16 AI NPCs from the server catalog', () => {
  const catalog = JSON.parse(readFileSync(new URL('../../backend/src/main/resources/npc/voices.json', import.meta.url), 'utf8')).voices;
  const editable = Object.keys(NAMES).sort();
  assert.deepEqual(editable, ['actor', 'catchball', 'chicken', 'claw', 'dohyun', 'fish', 'fruit', 'garden', 'gunner', 'jinuk', 'locks', 'parade', 'seoa', 'seohyun', 'woojoo', 'yujin']);
  for (const code of editable) assert.ok(Object.hasOwn(catalog, code), code + ' is missing from the catalog');
});
test('voice settings accept supported values and reject invalid values before a request', () => {
  assert.equal(Object.keys(NAMES).length, 16);
  assert.equal(validSettings(settings), true);
  for (const invalid of [{ speed: 0.49 }, { speed: 2.01 }, { speed: NaN }, { speed: Infinity }, { speed: '1' }, { seed: -1 }, { seed: 2147483648 }, { seed: 1.5 }, { seed: '23' }, { tone: 'unknown' }, { gender: '' }, { age: 'adult' }, { style: 'sing' }]) {
    assert.equal(validSettings({ ...settings, ...invalid }), false);
  }
  assert.equal(validSettings({ ...settings, speed: 0.5, seed: 0 }), true);
  assert.equal(validSettings({ ...settings, speed: 2, seed: 2147483647 }), true);
  assert.equal(validSettings(null), false);
});

test('dirty state notices each editable property and a changed hidden seed', () => {
  assert.equal(settingsChanged(settings, { ...settings }), false);
  for (const update of [{ gender: 'male' }, { age: 'elderly' }, { tone: 'low' }, { style: 'whisper' }, { speed: 1.2 }, { seed: 24 }]) {
    assert.equal(settingsChanged(settings, { ...settings, ...update }), true);
  }
});
