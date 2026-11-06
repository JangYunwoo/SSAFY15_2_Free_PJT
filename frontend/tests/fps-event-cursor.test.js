import test from 'node:test';
import assert from 'node:assert/strict';
import { takeFreshEvents } from '../src/game/fps/event-cursor.js';

test('first connection and a new round baseline retained history without replaying hits', () => {
  const room = { epoch: 1, tick: 1200, events: [{ eventId: 1, tick: 1, type: 'hit' }] };
  const first = takeFreshEvents(room);
  assert.deepEqual(first.events, []);
  assert.equal(first.cursor.lastEvent, 1);
  assert.deepEqual(takeFreshEvents({ ...room, epoch: 2 }, first.cursor).events, []);
});

test('live hit cues are delivered once and delayed reconnect history is consumed silently', () => {
  const cursor = { epoch: 1, lastEvent: 2 };
  const fresh = { eventId: 4, tick: 1199, type: 'hit' };
  const room = { epoch: 1, tick: 1200, events: [{ eventId: 2, tick: 1190 }, { eventId: 3, tick: 1 }, fresh, { eventId: 5, tick: 1201 }] };
  const next = takeFreshEvents(room, cursor);
  assert.deepEqual(next.events, [fresh]);
  assert.deepEqual(takeFreshEvents(room, next.cursor).events, []);
  assert.deepEqual(takeFreshEvents({ ...room, events: [] }, next.cursor).cursor, next.cursor);
});
