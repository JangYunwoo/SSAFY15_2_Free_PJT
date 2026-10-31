import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rouletteWheelAngle, validWheelWager, wheelBetKey, wheelCountdown, wheelResultVisible, wheelServerNow, wheelWagerAfterAdding } from '../src/game/rouletteWheelState.js';
import { createRouletteWheelSession } from '../src/game/rouletteWheelSession.js';
const base = Date.parse('2026-10-30T10:00:00Z');
const stamp = (ms) => new Date(base + ms).toISOString();
const snapshot = (extra = {}) => ({ serverNow: stamp(0), roundId: 'r1', roundNo: 1, phase: 'BETTING', bettingClosesAt: stamp(15000), spinStartedAt: stamp(15000), resultAt: stamp(20200), nextRoundAt: stamp(21000), segment: null, recentResults: [], mySeatNo: null, chipBalance: 1000, wager: null, ...extra });
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function fixture(overrides = {}) {
  const seen = [], errors = [], calls = [], timers = new Map(); let tick = base, id = 0;
  const client = {
    presence: async () => { calls.push('presence'); return snapshot(); }, state: async () => { calls.push('state'); return snapshot(); },
    seat: async (seatNo) => { calls.push(['seat', seatNo]); return snapshot({ mySeatNo: seatNo }); },
    bet: async (roundId, amount, key) => { calls.push(['bet', roundId, amount, key]); return snapshot({ mySeatNo: 2, wager: amount }); },
    leave: async () => { calls.push('leave'); }, ...overrides,
  };
  const session = createRouletteWheelSession({ client, onState: (value) => seen.push(value), onError: (error) => errors.push(error), now: () => tick, schedule: (fn) => { timers.set(++id, fn); return id; }, cancel: (key) => timers.delete(key) });
  return { session, seen, errors, calls, timers, setTime: (ms) => { tick = base + ms; }, async poll() { const [key, fn] = timers.entries().next().value; timers.delete(key); fn(); await flush(); } };
}
test('late arrivals and clients with different local clocks sample the same shared spin', () => {
  const spin = snapshot({ phase: 'SPINNING', segment: 7 });
  assert.equal(rouletteWheelAngle(spin, base + 15000), 0);
  const middle = rouletteWheelAngle(spin, base + 17600), end = rouletteWheelAngle(spin, base + 20200);
  assert.ok(middle < -Math.PI * 6 && middle > end);
  const early = wheelServerNow({ ...spin, serverNow: stamp(15000) }, base + 90000, base + 92600);
  const late = wheelServerNow({ ...spin, serverNow: stamp(17000) }, base - 10000, base - 9400);
  assert.equal(early, late); assert.equal(rouletteWheelAngle(spin, early), rouletteWheelAngle(spin, late));
  assert.ok(Math.abs((end + 7 * Math.PI * 2 / 30) % (Math.PI * 2)) < 1e-10);
  assert.equal(wheelResultVisible(spin, base + 20199), false); assert.equal(wheelResultVisible(spin, base + 20200), true);
});
test('the landed sector persists between rounds and reduced motion reveals without spinning', () => {
  const betting = snapshot({ roundNo: 2, recentResults: [{ roundNo: 1, multiplier: 5, segment: 7 }] });
  const spin = { ...betting, phase: 'SPINNING', segment: 15 }; const resting = -7 * (Math.PI * 2 / 30);
  assert.equal(rouletteWheelAngle(betting, base), resting); assert.equal(rouletteWheelAngle(spin, base + 15000), resting);
  assert.equal(rouletteWheelAngle(spin, base + 18000, true), resting); assert.equal(rouletteWheelAngle(spin, base + 20200, true), -Math.PI);
  assert.equal(wheelCountdown(betting, base + 5100), 10); assert.equal(wheelCountdown(spin, base + 40000), 0);
});
test('chip wagers accept whole positive amounts within the server balance and bound', () => {
  for (const value of ['', ' ', 0, -1, 1.5, 'oops', Infinity, 1001]) assert.equal(validWheelWager(value, 1000), false, String(value));
  for (const value of [1, '100', 1000]) assert.equal(validWheelWager(value, 1000), true);
  assert.equal(validWheelWager(1000, 2000, 500), false); assert.equal(wheelBetKey('r1'), wheelBetKey('r1')); assert.notEqual(wheelBetKey('r1'), wheelBetKey('r2'));
});
test('standing releases the chair while spectator updates and casino presence continue', async () => {
  const f = fixture(); f.session.start(); await flush(); assert.equal(f.calls[0], 'presence');
  assert.equal((await f.session.command('seat', 2)).mySeatNo, 2); assert.equal((await f.session.command('seat', null)).mySeatNo, null); assert.equal(f.calls.includes('leave'), false);
  f.setTime(1000); await f.poll(); assert.equal(f.calls.at(-1), 'state'); f.setTime(5000); await f.poll(); assert.equal(f.calls.at(-1), 'presence');
  await f.session.stop(); assert.equal(f.calls.at(-1), 'leave'); assert.equal(f.timers.size, 0);
});
test('ambiguous wager retries keep one idempotency key and pending commands cannot overlap', async () => {
  const request = deferred(), bets = []; const f = fixture({ bet: (round, amount, key) => { bets.push({ round, amount, key }); return request.promise; } });
  f.session.start(); await flush(); const first = f.session.command('bet', 100); assert.equal(f.session.busy, true); assert.equal(await f.session.command('bet', 100), null);
  request.reject(new Error('network')); await assert.rejects(first, /network/); await assert.rejects(f.session.command('bet', 100), /network/); assert.deepEqual(bets[0], bets[1]); await f.session.stop();
});
test('late wager responses cannot overwrite the following round or publish after exit', async () => {
  const oldBet = deferred(), read = deferred(); const f = fixture({ bet: () => oldBet.promise, state: () => read.promise });
  f.session.start(); await flush(); const command = f.session.command('bet', 100), polling = f.poll();
  read.resolve(snapshot({ serverNow: stamp(21000), roundNo: 2, roundId: 'r2' })); await polling; oldBet.resolve(snapshot({ serverNow: stamp(1000), wager: 100 })); await command;
  assert.equal(f.seen.at(-1).roundNo, 2); await f.session.stop(); assert.equal(await f.session.command('seat', 1), null);
});
test('exit waits for a pending presence and reentry waits until its old leave completes', async () => {
  const presence = deferred(), leave = deferred(); let times = 0;
  const f = fixture({ presence: () => { f.calls.push('presence'); return ++times === 1 ? presence.promise : Promise.resolve(snapshot()); }, leave: () => { f.calls.push('leave'); return leave.promise; } });
  f.session.start(); await flush(); const stopped = f.session.stop(); f.session.start(); await flush(); assert.deepEqual(f.calls, ['presence']);
  presence.resolve(snapshot()); await flush(); assert.deepEqual(f.calls, ['presence', 'leave']); assert.equal(f.seen.length, 0);
  leave.resolve(); await stopped; await flush(); assert.deepEqual(f.calls, ['presence', 'leave', 'presence']); assert.equal(f.seen.length, 1); await f.session.stop();
});
test('a failed heartbeat reports the error and later polling recovers', async () => {
  let first = true; const f = fixture({ presence: async () => { if (first) { first = false; throw new Error('offline'); } return snapshot(); } });
  f.session.start(); await flush(); assert.equal(f.errors[0].message, 'offline'); assert.equal(f.timers.size, 1); f.setTime(750); await f.poll(); assert.equal(f.seen.length, 1); await f.session.stop();
});


test('leaving waits for a pending seat mutation before removing casino presence', async () => {
  const seat = deferred(); const f = fixture({ seat: () => seat.promise });
  f.session.start(); await flush();
  const command = f.session.command('seat', 2); await flush(); const stopped = f.session.stop();
  await flush(); assert.equal(f.calls.includes('leave'), false);
  seat.resolve(snapshot({ mySeatNo: 2 }));
  assert.equal(await command, null); await stopped;
  assert.equal(f.calls.at(-1), 'leave');
  assert.equal(f.seen.length, 1);
});


test('chip additions accumulate and reject totals beyond the wallet or server bound', () => {
  const first = wheelWagerAfterAdding('100', 10, 1000);
  assert.equal(first, 110);
  assert.equal(wheelWagerAfterAdding(String(first), 100, 1000), 210);
  for (const input of ['', ' ', 'invalid', '-4', '1.5', Infinity]) assert.equal(wheelWagerAfterAdding(input, 10, 1000), 10);
  assert.equal(wheelWagerAfterAdding('900', 100, 1000), 1000);
  assert.equal(wheelWagerAfterAdding('901', 100, 1000), null);
  assert.equal(wheelWagerAfterAdding('400', 100, 1000, 500), 500);
  assert.equal(wheelWagerAfterAdding('401', 100, 1000, 500), null);
  assert.equal(wheelWagerAfterAdding(String(Number.MAX_SAFE_INTEGER), 10, Number.MAX_SAFE_INTEGER), null);
});


test('immediate seating renews presence after the first casino arrival request failed', async () => {
  let attempts = 0, present = false;
  const f = fixture({ presence: async () => {
    if (++attempts === 1) throw new Error('arrival still pending');
    present = true; return snapshot();
  }, seat: async (seatNo) => { assert.ok(present); return snapshot({ mySeatNo: seatNo }); } });
  f.session.start(); await flush();
  assert.equal(f.errors.length, 1);
  assert.equal((await f.session.command('seat', 3)).mySeatNo, 3);
  assert.equal(attempts, 2);
  await f.session.stop();
});

test('a failed presence renewal never sends a seat mutation', async () => {
  let renew = false;
  const f = fixture({ presence: async () => { if (renew) throw new Error('offline'); return snapshot(); } });
  f.session.start(); await flush(); renew = true;
  await assert.rejects(f.session.command('seat', 3), /offline/);
  assert.equal(f.calls.some(call => Array.isArray(call) && call[0] === 'seat'), false);
  assert.equal(f.session.busy, false);
  await f.session.stop();
});

test('exit during a seat presence renewal prevents late seating and waits before leaving', async () => {
  const renewal = deferred(); let renew = false;
  const f = fixture({ presence: async () => renew ? renewal.promise : snapshot() });
  f.session.start(); await flush(); renew = true;
  const command = f.session.command('seat', 3); await flush(); const stopped = f.session.stop();
  await flush(); assert.equal(f.calls.includes('leave'), false);
  renewal.resolve(snapshot()); assert.equal(await command, null); await stopped;
  assert.equal(f.calls.some(call => Array.isArray(call) && call[0] === 'seat'), false);
  assert.equal(f.calls.at(-1), 'leave');
});


test('reentry commands wait for the previous casino leave before renewing or seating', async () => {
  const leave = deferred(); let leaving = false;
  const f = fixture({ leave: () => { leaving = true; f.calls.push('leave-start'); return leave.promise; } });
  f.session.start(); await flush();
  const stopped = f.session.stop(); await flush(); assert.ok(leaving);
  f.session.start(); const seated = f.session.command('seat', 3); await flush();
  assert.deepEqual(f.calls, ['presence', 'leave-start']);
  leave.resolve(); await stopped; assert.equal((await seated).mySeatNo, 3);
  assert.deepEqual(f.calls.slice(-3), ['presence', 'presence', ['seat', 3]]);
  await f.session.stop();
});


test('polling during seat renewal cannot suppress the subsequent successful seat response', async () => {
  const renewal = deferred(); let renew = false;
  const f = fixture({ presence: async () => renew ? renewal.promise : snapshot(),
    seat: async seatNo => snapshot({ mySeatNo: seatNo, serverNow: stamp(1000) }) });
  f.session.start(); await flush(); renew = true;
  const seated = f.session.command('seat', 3); await flush();
  f.setTime(750); await f.poll(); assert.equal(f.seen.at(-1).mySeatNo, null);
  renewal.resolve(snapshot()); assert.equal((await seated).mySeatNo, 3);
  assert.equal(f.seen.at(-1).mySeatNo, 3);
  await f.session.stop();
});


test('server-newer seating wins over a later-issued poll that reached the server first', async () => {
  const seat = deferred();
  const f = fixture({ seat: () => seat.promise,
    state: async () => snapshot({ mySeatNo: null, serverNow: stamp(1000) }) });
  f.session.start(); await flush();
  const seated = f.session.command('seat', 3); await flush();
  f.setTime(750); await f.poll(); assert.equal(f.seen.at(-1).mySeatNo, null);
  seat.resolve(snapshot({ mySeatNo: 3, serverNow: stamp(2000) }));
  assert.equal((await seated).mySeatNo, 3);
  await f.poll(); assert.equal(f.seen.at(-1).mySeatNo, 3);
  await f.session.stop();
});
