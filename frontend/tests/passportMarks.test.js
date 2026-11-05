import test from 'node:test';
import assert from 'node:assert/strict';
import { passportMapMarks } from '../src/game/passportMarks.js';

const places = { 'game:kart': { x: 10, z: 5 }, 'game:f1': { x: 30, z: 5 }, casino: { x: -4, z: 2 }, duckboat: { x: 10, z: 5 } };
const resolve = (guide) => places[guide] || null;
const item = (code, guide, done = false, title = code) => ({ code, guide, done, title });

// Value: protects=#8 map shows only unlocked, unfinished passport stamps; fails_when=done/locked/unguided stamps appear or the same spot is drawn twice; why_new=1101 #8; seam=pure module; no_claim=canvas drawing
test('only unfinished passport stamps with a place are marked, one mark per spot (nothing is locked)', () => {
  const passport = { complete: false, items: [
    item('DRIVE_KART', 'game:kart', false, '카트'), item('SOCIAL_MATCH', 'duckboat', false, '오리배'),
    item('DRIVE_F1', 'game:f1'), item('CASINO_TRY', 'casino', true), item('MOVE_TAXI', null), item('LOST', 'nowhere'),
  ] };
  const marks = passportMapMarks(passport, { resolve });
  assert.deepEqual(marks, [
    { x: 10, z: 5, guide: 'game:kart', codes: ['DRIVE_KART', 'SOCIAL_MATCH'], label: '카트 · 오리배' },
    { x: 30, z: 5, guide: 'game:f1', codes: ['DRIVE_F1'], label: 'DRIVE_F1' },
  ]);
});

test('no marks before the passport is loaded or after it is complete', () => {
  assert.deepEqual(passportMapMarks(null, { resolve }), []);
  assert.deepEqual(passportMapMarks({ complete: true, items: [item('DRIVE_KART', 'game:kart')] }, { resolve }), []);
});
