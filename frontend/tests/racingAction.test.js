import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { parseRacingAction } from '../src/racing/center/racingAction.js';

test('racing actions preserve custom design keys containing a colon', () => {
  assert.deepEqual(parseRacingAction('look:asset:123e4567-e89b-12d3-a456-426614174000'),
    ['look', 'asset:123e4567-e89b-12d3-a456-426614174000']);
  assert.deepEqual(parseRacingAction('look:drawn:car-1'), ['look', 'drawn:car-1']);
});

test('racing actions without nested values keep their existing shape', () => {
  assert.deepEqual(parseRacingAction('back'), ['back', undefined]);
  assert.deepEqual(parseRacingAction('car:kart-red'), ['car', 'kart-red']);
});
