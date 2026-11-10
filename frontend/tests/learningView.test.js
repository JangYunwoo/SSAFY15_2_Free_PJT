import test from 'node:test';
import assert from 'node:assert/strict';
import { durationLabel, learningAchievement, learningRemaining, learningSkew, nextTitleRemaining, remainingLabel } from '../src/game/learningView.js';
import { ANIMS, decodeMove, encodeMove } from '../src/game/netWire.js';
import { learningApi } from '../src/api/learningApi.js';
import { invalidateSession } from '../src/api/v1.js';

test('learning countdown follows the server clock sample', () => {
  const received = Date.parse('2026-10-27T05:00:10Z');
  const skew = learningSkew('2026-10-27T05:00:00Z', received);
  const session = { status: 'STARTED', completesAt: '2026-10-27T05:30:00Z' };
  assert.equal(learningRemaining(session, received + skew), 30 * 60 * 1000);
  assert.equal(remainingLabel(65_000), '1분 5초');
  assert.equal(durationLabel(120), '2시간');
});

test('next title uses the remaining XP supplied by the API', () => {
  assert.equal(nextTitleRemaining({ requiredXp: 200, remainingXp: 125 }), 125);
  assert.equal(nextTitleRemaining({ requiredXp: 200 }), null);
});

test('study is the final compatible multiplayer animation slot', () => {
  assert.equal(ANIMS.length, 8);
  const pose = decodeMove(encodeMove({ x: 1, y: -0.42, z: 2, yaw: Math.PI, a: 'study' }));
  assert.equal(pose.a, 'study');
  assert.equal(pose.y, -0.42);
});

test('learning mutations send CSRF and the caller idempotency key', async () => {
  invalidateSession();
  const original = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    const body = url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 'learn-csrf' } : { serverNow: new Date().toISOString() };
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };
  try {
    await learningApi.start(30, 'start-key');
    await learningApi.claim('session-1', 'claim-key');
    const writes = calls.filter((entry) => entry.options.method === 'POST');
    assert.deepEqual(writes.map((entry) => entry.options.headers['Idempotency-Key']), ['start-key', 'claim-key']);
    assert.ok(writes.every((entry) => entry.options.headers['X-CSRF-TOKEN'] === 'learn-csrf'));
  } finally { globalThis.fetch = original; invalidateSession(); }
});

test('only a claim that changed the development title produces an achievement', () => {
  for (const percent of [5, 10, 15, 20]) {
    const result = { claimedXp: 50, titleChanged: true, title: '새 개발자', incomeBonusPercent: percent };
    assert.deepEqual(learningAchievement(result), { title: '새 개발자', incomeBonusPercent: percent });
    assert.equal(learningAchievement({ ...result, titleChanged: false }), null);
    assert.equal(learningAchievement({ ...result, claimedXp: 0 }), null);
  }
});
