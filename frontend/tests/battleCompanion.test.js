import test from 'node:test';
import assert from 'node:assert/strict';
import { BattleCompanion } from '../src/game/minigames/battleCompanion.js';
import { playEvent, PLAYABLE } from '../src/game/npcPlay.js';

const me = (o = {}) => ({ id: 'me', name: '지수', alive: true, kills: 0, placement: 0, ...o });
const npc = (o = {}) => ({ id: 'b1', name: '강도현', bot: true, alive: true, kills: 0, placement: 0, ...o });
const room = (phase, players, events = []) => ({ practice: true, phase, players, events });

test('companion: start once when the match begins, finish once when I am out — resident still alive won', () => {
  const seen = [];
  const c = new BattleCompanion({ name: '강도현', onEvent: (e) => seen.push(e) });
  c.consume(room('waiting', [me(), npc()]), me());
  assert.deepEqual(seen, []);
  c.consume(room('playing', [me(), npc()]), me());
  c.consume(room('playing', [me(), npc()]), me());
  assert.deepEqual(seen, [{ kind: 'start' }]);
  const dead = me({ alive: false, placement: 5, kills: 1 });
  c.consume(room('playing', [dead, npc({ kills: 2 })], [{ type: 'elimination', victim: '지수', killer: '강도현' }]), dead);
  assert.deepEqual(seen[1], { kind: 'finish', npcWon: true, rank: 5, npcRank: null, kills: 1, npcKills: 2, byNpc: true });
  c.consume(room('finished', [dead, npc({ placement: 1 })]), dead);
  assert.equal(seen.length, 2, 'finish only once');
});

test('companion: I outlast the resident · not in practice rooms → nothing', () => {
  const seen = [];
  const c = new BattleCompanion({ name: '강도현', onEvent: (e) => seen.push(e) });
  c.consume(room('playing', [me(), npc()]), me());
  const winner = me({ placement: 1, kills: 3 });
  c.consume(room('finished', [winner, npc({ alive: false, placement: 4, kills: 1 })], [{ type: 'elimination', victim: '강도현', killer: '지수' }]), winner);
  assert.deepEqual(seen[1], { kind: 'finish', npcWon: false, rank: 1, npcRank: 4, kills: 3, npcKills: 1, byNpc: false });

  const quiet = [];
  const q = new BattleCompanion({ name: '강도현', onEvent: (e) => quiet.push(e) });
  q.consume({ ...room('playing', [me(), npc()]), practice: false }, me());
  assert.deepEqual(quiet, []);
});

test('battle is playable with residents and finish carries rank · kills · byNpc to the server', () => {
  assert.ok(PLAYABLE.includes('battle'));
  assert.deepEqual(playEvent({ kind: 'finish', npcWon: true, rank: 5, npcRank: null, kills: 1, npcKills: 2, byNpc: true }),
    { event: 'finish', won: true, rank: 5, kills: 1, npcKills: 2, byNpc: true });
  assert.deepEqual(playEvent({ kind: 'finish', npcWon: false, rank: 1, npcRank: 4, kills: 3, npcKills: 1, byNpc: false }),
    { event: 'finish', won: false, rank: 1, npcRank: 4, kills: 3, npcKills: 1 });
});
