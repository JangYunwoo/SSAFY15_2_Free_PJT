import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NAMES, candidateBatch, generateMissingCandidates, settingsChanged, validSettings } from '../admin/npcVoiceSettings.js';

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


test('candidate generation runs sequentially and retries only missing variants', async () => {
  const calls = [], updates = [];
  let active = 0;
  const make = async (variant) => {
    calls.push(variant); assert.equal(active++, 0);
    await Promise.resolve(); active--;
    if (variant === 1) throw new Error('unavailable');
    return { id: String(variant), text: '같은 문장', audio: 'V0FW' };
  };
  assert.equal(await generateMissingCandidates([null, null, null], make, (c) => updates.push(c)), true);
  assert.deepEqual(calls, [0, 1, 2]);
  assert.deepEqual(updates.at(-1).map((c) => c?.id ?? null), ['0', null, '2']);
  calls.length = 0;
  assert.equal(await generateMissingCandidates(updates.at(-1), async (v) => { calls.push(v); return { id: '1', text: '같은 문장', audio: 'V0FW' }; }, () => {}), false);
  assert.deepEqual(calls, [1]);
});

test('invalid candidates fail and inactive generation stops without publishing', async () => {
  const updates = [];
  assert.equal(await generateMissingCandidates([null, null, null], async () => ({}), (c) => updates.push(c)), true);
  assert.equal(updates.length, 0);
  let active = true, calls = 0;
  await generateMissingCandidates([null, null, null], async () => { calls++; active = false; return { id: '1', text: 'x', audio: 'V0FW' }; }, (c) => updates.push(c), () => active);
  assert.equal(calls, 1);
  assert.equal(updates.length, 0);
});

test('a complete batch starts fresh while a partial batch keeps its candidates', () => {
  const candidate = { id: 'one' };
  assert.deepEqual(candidateBatch([candidate, candidate, candidate]), [null, null, null]);
  assert.deepEqual(candidateBatch([candidate, null, candidate]), [candidate, null, candidate]);
});
