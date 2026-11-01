import test from 'node:test';
import assert from 'node:assert/strict';
import { passportMapMarks, passportGuideLocked } from '../src/game/passportMarks.js';

const places = { 'game:kart': { x: 10, z: 5 }, 'game:f1': { x: 30, z: 5 }, casino: { x: -4, z: 2 }, duckboat: { x: 10, z: 5 } };
const resolve = (guide) => places[guide] || null;
const item = (code, guide, done = false, title = code) => ({ code, guide, done, title });

// Value: protects=#8 map shows only unlocked, unfinished passport stamps; fails_when=done/locked/unguided stamps appear or the same spot is drawn twice; why_new=1101 #8; seam=pure module; no_claim=canvas drawing
test('only unfinished, unlocked passport stamps with a place are marked, one mark per spot', () => {
  const passport = { complete: false, items: [
    item('DRIVE_KART', 'game:kart', false, '카트'), item('SOCIAL_MATCH', 'duckboat', false, '오리배'),
    item('DRIVE_F1', 'game:f1'), item('CASINO_TRY', 'casino', true), item('MOVE_TAXI', null), item('LOST', 'nowhere'),
  ] };
  const marks = passportMapMarks(passport, { resolve, locked: (guide) => passportGuideLocked(guide, (game) => game === 'f1') });
  assert.deepEqual(marks, [{ x: 10, z: 5, guide: 'game:kart', codes: ['DRIVE_KART', 'SOCIAL_MATCH'], label: '카트 · 오리배' }]);
});

test('no marks before the passport is loaded or after it is complete', () => {
  assert.deepEqual(passportMapMarks(null, { resolve }), []);
  assert.deepEqual(passportMapMarks({ complete: true, items: [item('DRIVE_KART', 'game:kart')] }, { resolve }), []);
  assert.equal(passportGuideLocked('casino', () => true), false, 'only game stamps follow tier locks');
  assert.equal(passportGuideLocked('game:f1', (game) => game === 'f1'), true);
});
