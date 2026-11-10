import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardroomSeats, ringSeats, cardSlots, cardTransition, cardPose, chipDelta, leaveCardroom } from '../src/components/cardroom/motion.js';

test('two through six players surround the table with the viewer at the bottom', () => {
  for (let count = 1; count <= 6; count++) {
    const players = Array.from({ length: count }, (_, id) => ({ id }));
    const original = structuredClone(players);
    const seats = cardroomSeats(players, count - 1);
    assert.equal(seats.length, 6);
    assert.equal(seats[0].player.id, count - 1);
    assert.equal(seats.filter(seat => seat.player).length, count);
    assert.equal(new Set(seats.filter(seat => seat.player).map(seat => seat.player.id)).size, count);
    assert.deepEqual(players, original);
  }
  const members = [{ playerId: 'other' }, { playerId: 'me' }];
  assert.equal(cardroomSeats(members, 'me', 'playerId')[0].player.playerId, 'me');
  assert.equal(cardroomSeats(members, 'me', 'playerId')[3].player.playerId, 'other');
  assert.equal(cardroomSeats(members, 'spectator', 'playerId')[0].player.playerId, 'other');
  assert.ok(cardroomSeats([], 'me').every(seat => seat.player === null));
});

test('blackjack ring seats only the players present, evenly around the table with the viewer at the bottom', () => {
  const members = Array.from({ length: 6 }, (_, index) => ({ playerId: `p${index}` }));
  for (let count = 1; count <= 6; count++) {
    const seats = ringSeats(members.slice(0, count), 'p1', 'playerId');
    assert.equal(seats.length, count, 'no empty chairs');
    const viewer = seats[0];
    assert.equal(viewer.player.playerId, count > 1 ? 'p1' : 'p0');
    if (count > 1) assert.deepEqual([viewer.x, viewer.y], [0, 1], 'viewer sits at the bottom');
    for (const seat of seats) assert.ok(Math.abs(Math.hypot(seat.x, seat.y) - 1) < 0.002, 'every seat lies on the rim');
  }
  const pair = ringSeats([{ playerId: 'me' }, { playerId: 'friend' }], 'me', 'playerId');
  assert.deepEqual(pair.map(({ x, y }) => [x, y]), [[0, 1], [0, -1]], 'two players face each other');
  const six = ringSeats(members, 'p0', 'playerId');
  assert.deepEqual(six.map(seat => seat.player.playerId), ['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
  assert.deepEqual(six[3], { player: members[3], index: 3, x: 0, y: -1 }, 'the opposite chair is straight across');
  assert.deepEqual(ringSeats(members.slice(0, 2), 'spectator', 'playerId').map(seat => seat.player.playerId), ['p0', 'p1']);
  assert.deepEqual(ringSeats([], 'me'), []);
});

test('slots preserve all 52 numeric card codes and expose hidden cards as null only', () => {
  const deck = Array.from({ length: 52 }, (_, value) => value);
  assert.deepEqual(cardSlots(deck).map(slot => slot.value), deck);
  assert.deepEqual(cardSlots([0], 2), [{ index: 0, value: 0 }, { index: 1, value: null }]);
  assert.deepEqual(cardSlots([], 2).map(slot => slot.value), [null, null]);
  assert.deepEqual(cardSlots(), []);
  assert.equal(cardSlots([12, 25], 1).length, 2);
});

test('new cards deal, hidden cards reveal once, and existing face up cards never reflip', () => {
  assert.equal(cardTransition(undefined, 12), 'deal');
  assert.equal(cardTransition(undefined, null), 'deal');
  assert.equal(cardTransition(null, 12), 'reveal');
  assert.equal(cardTransition(12, 12), 'none');
  assert.equal(cardTransition(12, 25), 'none');
  assert.equal(cardTransition(null, null), 'none');
  assert.equal(cardTransition(12, null), 'none');
  assert.deepEqual(cardPose('none', 12, 0), { deal: 1, flip: 1 });
  assert.deepEqual(cardPose('reveal', 12, 0), { deal: 1, flip: 0 });
  assert.deepEqual(cardPose('reveal', 12, 500), { deal: 1, flip: 1 });
});

test('multiple newly received cards stagger while unrevealed hole cards stay face down', () => {
  const flop = [0, 13, 26].map((value, index) => cardPose('deal', value, 100, index * 80));
  assert.ok(flop[0].deal > flop[1].deal);
  assert.ok(flop[1].deal > flop[2].deal);
  assert.equal(flop[2].deal, 0);
  for (const elapsed of [0, 250, 500, 1500]) {
    assert.equal(cardPose('deal', null, elapsed).flip, 0);
    assert.equal(cardPose('none', null, elapsed).flip, 0);
  }
  assert.deepEqual(cardPose('deal', 51, 1500, 160), { deal: 1, flip: 1 });
  assert.deepEqual(cardPose('deal', 0, -50), { deal: 0, flip: 0 });
});

test('chip movement uses only received positive wager deltas', () => {
  assert.equal(chipDelta(20, 100), 80);
  assert.equal(chipDelta(100, 100), 0);
  assert.equal(chipDelta(100, 0), 0);
  assert.equal(chipDelta(null, 25), 25);
  assert.equal(chipDelta(undefined, null), 0);
});

test('dealt cards land face down before the shared card art reveals the server value', () => {
  for (const elapsed of [0, 120, 279, 280]) {
    assert.equal(cardPose('deal', 51, elapsed).flip, 0);
  }
  assert.equal(cardPose('deal', 51, 280).deal, 1);
  assert.ok(cardPose('deal', 51, 350).flip > 0);
  assert.deepEqual(cardPose('deal', 51, 500), { deal: 1, flip: 1 });
  assert.deepEqual(cardPose('reveal', 51, 300), { deal: 1, flip: 1 });
  assert.equal(cardPose('deal', null, 500).flip, 0);
});

test('return to games waits for server leave and remains at the table after leave failure', async () => {
  const events = [];
  let complete;
  const leaving = leaveCardroom(() => new Promise(resolve => { complete = resolve; }), () => events.push('navigate'));
  assert.deepEqual(events, []);
  complete();
  await leaving;
  assert.deepEqual(events, ['navigate']);
  await assert.rejects(leaveCardroom(async () => { throw new Error('server offline'); }, () => events.push('unexpected')), /server offline/);
  assert.deepEqual(events, ['navigate']);
});
