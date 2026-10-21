import test from 'node:test';
import assert from 'node:assert/strict';
import { questMarkerSymbol } from '../src/game/questMarker.js';

test('NPC markers prioritise rewards and still offer other quests while one is active', () => {
  assert.equal(questMarkerSymbol(['active', 'open']), '!');
  assert.equal(questMarkerSymbol(['open', 'ready']), '?');
  assert.equal(questMarkerSymbol(['active', 'done', 'locked', 'unavailable']), null);
  assert.equal(questMarkerSymbol([]), null);
});
