import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCasinoSlotSession, slotPendingStorage } from '../src/game/casinoSlotSession.js';
import { SLOT_MOTION, slotReelFrame, slotNetPayout } from '../src/game/casinoSlotMotion.js';
import { parseSlotRules, parseSlotResult } from '../src/api/casinoSlotApi.js';

const rules = (extra = {}) => ({ currency: 'CASINO_CHIP', wager: 1, jackpot: 100, symbolCount: 10, chipBalance: 10, lastSpin: null, ...extra });
const result = (extra = {}) => ({ currency: 'CASINO_CHIP', operationId: 'op1', spinId: 'server1', idempotencyKey: 'key1', reels: [7, 7, 7], wager: 1, payout: 100, chipBalance: 109, ...extra });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const memory = () => ({ key: null, get() { return this.key; }, set(value) { this.key = value; } });
function fixture(client = {}, options = {}) {
  const states = [], reveals = [], pending = options.pending ?? memory(); let sequence = 0;
  const session = createCasinoSlotSession({ client: { status: async () => rules(), spin: async () => result(), ...client }, newKey: () => `key${++sequence}`, pending, onState: (state) => states.push(state), onReveal: (value) => reveals.push(value), ...options });
  return { session, states, reveals, pending };
}

test('slot starts at 777 and reveals only the accepted server result after animation', async () => {
  const f = fixture({ status: async () => rules({ chipBalance: 109 }) }); await f.session.open(); assert.deepEqual(f.session.state.reels, [7, 7, 7]);
  await f.session.spin(); assert.equal(f.session.state.phase, 'SPINNING'); assert.equal(f.session.state.result, null); assert.equal(f.reveals.length, 0);
  f.session.reveal('other'); assert.equal(f.session.state.phase, 'SPINNING');
  f.session.reveal('key1'); assert.equal(f.session.state.phase, 'RESULT'); assert.equal(f.session.state.result.payout, 100); assert.equal(slotNetPayout(f.session.state.result), 99); assert.equal(f.reveals.length, 1);
  f.session.reveal('key1'); assert.equal(f.reveals.length, 1);
});

test('double clicks cannot create two spins and an uncertain retry retains the same key', async () => {
  const request = deferred(), keys = []; let attempt = 0;
  const f = fixture({ spin: (key) => { keys.push(key); return ++attempt === 1 ? request.promise : Promise.resolve(result()); } });
  await f.session.open(); const first = f.session.spin(); await f.session.spin(); assert.deepEqual(keys, ['key1']);
  request.reject(Object.assign(new Error('offline'), { status: 0 })); await first; assert.equal(f.session.state.phase, 'ERROR'); assert.equal(f.pending.key, 'key1'); assert.equal(f.session.state.recoverable, true);
  await f.session.spin(); assert.deepEqual(keys, ['key1', 'key1']); assert.equal(f.pending.key, null);
});

test('a definite rejection allows a new key while insufficient chips cannot start a spin', async () => {
  const keys = []; let attempt = 0;
  const f = fixture({ spin: async (key) => { keys.push(key); if (++attempt === 1) throw Object.assign(new Error('rejected'), { status: 409 }); return result({ idempotencyKey: key }); } });
  await f.session.open(); await f.session.spin(); assert.equal(f.pending.key, null); assert.equal(f.session.state.recoverable, false); await f.session.spin(); assert.deepEqual(keys, ['key1', 'key2']);
  const poor = fixture({ status: async () => rules({ chipBalance: 0 }), spin: async () => { throw new Error('must not spend'); } }); await poor.session.open(); await poor.session.spin(); assert.equal(poor.session.state.phase, 'READY');
});

test('reload recovers the confirmed operation and displays the current wallet rather than its old balance', async () => {
  const pending = memory(); pending.set('key1'); const f = fixture({ status: async () => rules({ chipBalance: 8, lastSpin: result() }) }, { pending });
  await f.session.open(); assert.equal(f.session.state.phase, 'RESULT'); assert.equal(f.session.state.chipBalance, 8); assert.equal(f.session.state.result.chipBalance, 109); assert.equal(pending.key, null);
});

test('closing and account changes reject late UI updates', async () => {
  const request = deferred(); let owner = 'alice'; const f = fixture({ spin: () => request.promise }, { owner: () => owner });
  await f.session.open(); const spin = f.session.spin(), count = f.states.length; f.session.close(); owner = 'bob'; request.resolve(result()); await spin;
  assert.equal(f.states.length, count); assert.equal(f.reveals.length, 0);
});

test('an old closed session cannot delete a new pending operation for the same account', async () => {
  const pending = memory(), oldRequest = deferred(), newRequest = deferred();
  const old = fixture({ spin: () => oldRequest.promise }, { pending, newKey: () => 'old-key' }); await old.session.open(); const oldSpin = old.session.spin(); old.session.close();
  const fresh = fixture({ status: async () => rules({ lastSpin: result({ idempotencyKey: 'old-key' }) }), spin: () => newRequest.promise }, { pending, newKey: () => 'new-key' });
  await fresh.session.open(); const newSpin = fresh.session.spin(); assert.equal(pending.key, 'new-key');
  oldRequest.resolve(result({ idempotencyKey: 'old-key' })); await oldSpin; assert.equal(pending.key, 'new-key'); assert.equal(fresh.session.state.phase, 'SPINNING');
  newRequest.resolve(result({ idempotencyKey: 'new-key' })); await newSpin; assert.equal(pending.key, null);
});

test('wallet refresh failure preserves the result and blocks another wager until recovery', async () => {
  let reads = 0; const f = fixture({ status: async () => { if (++reads === 2) throw new Error('wallet offline'); return rules({ chipBalance: 109 }); } });
  await f.session.open(); await f.session.spin(); f.session.reveal('key1'); assert.equal(f.session.state.phase, 'RESULT'); assert.equal(f.session.state.balanceVerified, false); assert.equal(f.session.state.result.payout, 100);
  const id = f.session.state.spinId; await f.session.spin(); assert.equal(f.session.state.spinId, id); await f.session.refresh(); assert.equal(f.session.state.balanceVerified, true);
});

test('pending keys are account-scoped and unavailable storage does not crash play', () => {
  const data = new Map(), storage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) };
  const alice = slotPendingStorage('alice', storage), bob = slotPendingStorage('bob', storage); alice.set('pending'); assert.equal(alice.get(), 'pending'); assert.equal(bob.get(), null); alice.set(null); assert.equal(alice.get(), null);
  const blocked = slotPendingStorage('alice', { getItem() { throw Error(); }, setItem() { throw Error(); }, removeItem() { throw Error(); } }); assert.equal(blocked.get(), null); assert.doesNotThrow(() => blocked.set('x'));
});

test('each motion profile stops three reels in order at the server digits', () => {
  for (const variant of ['A', 'B', 'C']) {
    const motion = SLOT_MOTION[variant], ends = [];
    for (const [index, digit] of [7, 2, 9].entries()) {
      const end = motion.minimumMs + index * motion.staggerMs + motion.settleMs; ends.push(end);
      assert.equal(slotReelFrame({ elapsed: end - 1, receivedElapsed: 0, index, digit, variant }).settled, false);
      const frame = slotReelFrame({ elapsed: end, receivedElapsed: 0, index, digit, variant }); assert.equal(frame.settled, true); assert.ok(Math.abs((frame.angle + digit * 36) % 360) < 1e-8);
    }
    assert.ok(ends[0] < ends[1] && ends[1] < ends[2]);
  }
  assert.equal(slotReelFrame({ elapsed: 10000, receivedElapsed: null, index: 0, digit: null }).settled, false);
  assert.equal(slotReelFrame({ elapsed: 1500, receivedElapsed: 2000, index: 0, digit: 7 }).settled, false);
});

test('reduced motion waits for the server and reveals its digit without rotating', () => {
  assert.deepEqual(slotReelFrame({ elapsed: 1000, receivedElapsed: null, index: 0, digit: null, from: -80, reducedMotion: true }), { angle: -80, settled: false });
  assert.deepEqual(slotReelFrame({ elapsed: 1000, receivedElapsed: 1000, index: 0, digit: 4, reducedMotion: true }), { angle: -144, settled: true });
});

test('the API boundary rejects malformed currency, digits and chip quantities', () => {
  assert.equal(parseSlotRules(rules()).wager, 1); assert.deepEqual(parseSlotResult(result()).reels, [7, 7, 7]);
  for (const patch of [{ currency: 'COIN' }, { reels: [7, 7] }, { reels: [7, -1, 7] }, { reels: [7, 10, 7] }, { reels: ['7', 7, 7] }, { payout: -1 }, { chipBalance: NaN }]) assert.throws(() => parseSlotResult(result(patch)), /슬롯 응답/);
  for (const patch of [{ currency: 'COIN' }, { wager: 0 }, { chipBalance: -1 }, { symbolCount: 11 }, { lastSpin: result({ reels: [] }) }]) assert.throws(() => parseSlotRules(rules(patch)), /슬롯 응답/);
});
