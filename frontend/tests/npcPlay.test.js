import test from 'node:test';
import assert from 'node:assert/strict';
import { NpcPlay, playEvent, LEAD_GAP_MS } from '../src/game/npcPlay.js';

test('racing center moments map to server events from the resident side', () => {
  assert.deepEqual(playEvent({ kind: 'start' }), { event: 'start' });
  assert.deepEqual(playEvent({ kind: 'lead', npcAhead: true }), { event: 'ahead' });
  assert.deepEqual(playEvent({ kind: 'lead', npcAhead: false }), { event: 'behind' });
  assert.deepEqual(playEvent({ kind: 'finish', npcWon: false }), { event: 'finish', won: false });
  assert.deepEqual(playEvent({ kind: 'quit' }), { event: 'quit' });
  assert.equal(playEvent({ kind: 'dance' }), null);
});

test('one line per moment: lead changes are spaced, nothing after finish', async () => {
  let t = 0;
  const sent = [];
  const said = [];
  const play = new NpcPlay({
    code: 'rangi', game: 'kart', now: () => t,
    send: async (code, body) => { sent.push({ code, ...body }); return { speech: `${body.event}!`, emotion: 'happy' }; },
    say: (text) => said.push(text),
  });
  await play.on({ kind: 'start' });
  await play.on({ kind: 'lead', npcAhead: false });
  t += LEAD_GAP_MS - 1;
  assert.equal(await play.on({ kind: 'lead', npcAhead: true }), null, 'too soon after the last lead change');
  t += 2;
  await play.on({ kind: 'lead', npcAhead: true });
  await play.on({ kind: 'finish', npcWon: true });
  await play.on({ kind: 'quit' });
  assert.deepEqual(sent.map((s) => s.event), ['start', 'behind', 'ahead', 'finish']);
  assert.deepEqual(sent[3], { code: 'rangi', game: 'kart', event: 'finish', won: true });
  assert.deepEqual(said, ['start!', 'behind!', 'ahead!', 'finish!']);
});

test('a failed request keeps the race going silently', async () => {
  const play = new NpcPlay({ code: 'rangi', game: 'kart', send: async () => { throw Object.assign(new Error('x'), { code: 'NPC_UNAVAILABLE' }); }, say: () => assert.fail('no line') });
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await play.on({ kind: 'start' }), null);
  } finally {
    console.warn = warn;
  }
});

test('finish carries the time gap (rounded, sane values only) and keeps the recap for the island', async () => {
  assert.deepEqual(playEvent({ kind: 'finish', npcWon: true, gapSec: 0.6372 }), { event: 'finish', won: true, gap: 0.6 });
  assert.deepEqual(playEvent({ kind: 'finish', npcWon: false, gapSec: null }), { event: 'finish', won: false });
  assert.deepEqual(playEvent({ kind: 'finish', npcWon: false, gapSec: -3 }), { event: 'finish', won: false });
  assert.deepEqual(playEvent({ kind: 'finish', npcWon: false, gapSec: Infinity }), { event: 'finish', won: false });
  const play = new NpcPlay({ code: 'dohyun', game: 'kart', send: async () => ({ speech: '아깝다!', recap: '아까 진짜 아슬아슬했지?' }), say: () => {} });
  await play.on({ kind: 'start' });
  assert.equal(play.recap, undefined, 'no recap before the finish');
  await play.on({ kind: 'finish', npcWon: false, gapSec: 0.4 });
  assert.equal(play.recap, '아까 진짜 아슬아슬했지?');
});
