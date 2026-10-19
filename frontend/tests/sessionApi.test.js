import test from 'node:test';
import assert from 'node:assert/strict';
import { call, invalidateSession, onSessionExpired } from '../src/api/v1.js';
import { PendingActions } from '../src/game/questActions.js';
const response = (data, status = 200) => new Response(JSON.stringify(data), { status });
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

test('POST shares CSRF lookup, refreshes after login, and retries with the original idempotency key', async () => {
  invalidateSession(); const requests = []; let tokens = 0, rejected = false;
  globalThis.fetch = async (url, options) => {
    requests.push({ url, ...options });
    if (url.endsWith('/auth/csrf')) return response({ headerName: 'X-CSRF-TOKEN', token: `t${++tokens}` });
    if (url.endsWith('/claim') && !rejected) { rejected = true; return response({ code: 'CSRF_OR_ACCESS_DENIED' }, 403); }
    return response({ ok: true });
  };
  await Promise.all([call('POST', '/a'), call('POST', '/b')]);
  assert.equal(tokens, 1);
  assert.ok(requests.filter((r) => r.method === 'POST').every((r) => r.headers['X-CSRF-TOKEN'] === 't1' && r.credentials === 'include'));
  await call('POST', '/auth/login', { loginId: 'demo' });
  await call('POST', '/claim', null, 'stable-key');
  assert.equal(tokens, 3);
  const claims = requests.filter((r) => r.url.endsWith('/claim'));
  assert.equal(claims.length, 2);
  assert.deepEqual(claims.map((r) => r.headers['Idempotency-Key']), ['stable-key', 'stable-key']);
  assert.deepEqual(claims.map((r) => r.headers['X-CSRF-TOKEN']), ['t2', 't3']);
});

test('late old-session CSRF and 401 responses cannot affect the next account', async () => {
  invalidateSession(); const oldToken = deferred();
  globalThis.fetch = () => oldToken.promise;
  const write = call('POST', '/old');
  invalidateSession();
  oldToken.resolve(response({ headerName: 'X-CSRF-TOKEN', token: 'old' }));
  await assert.rejects(write, { code: 'SESSION_CHANGED' });
  const oldGet = deferred(); let expired = 0;
  const off = onSessionExpired(() => expired++);
  globalThis.fetch = () => oldGet.promise;
  const read = call('GET', '/me/wallet'); invalidateSession();
  oldGet.resolve(response({ code: 'UNAUTHENTICATED' }, 401));
  await assert.rejects(read); assert.equal(expired, 0); off();
});

test('pending write key survives reload and is isolated per member and action', () => {
  const storage = new Map();
  globalThis.localStorage = { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) };
  const a = new PendingActions('A'), key = a.key('claim:run');
  assert.equal(new PendingActions('A').key('claim:run'), key);
  assert.notEqual(new PendingActions('B').key('claim:run'), key);
  assert.notEqual(a.key('collect:run:spawn'), key);
  a.done('claim:run'); assert.notEqual(new PendingActions('A').key('claim:run'), key);
});


test('signup accepts server-sized IDs/nicknames and rejects passwords over 72 UTF-8 bytes', async () => {
  const { checkSignup } = await import('../src/api/authApi.js');
  const input = { loginId: 'a'.repeat(30), nickname: '주'.repeat(20), password: 'password123', password2: 'password123' };
  assert.equal(checkSignup(input), null);
  assert.equal(checkSignup({ ...input, password: '한'.repeat(25), password2: '한'.repeat(25) }).field, 'password');
});


// Value: protects=explicit logout recovers from an expired session; fails_when=401 propagates and traps the member;
// why_new=existing tests cover old-session responses but not logout of an expired session; seam=none;
// no_claim=browser guest restoration (verified separately against the real server).
test('logout accepts an already expired session but preserves network failure', async () => {
  const { authApi } = await import('../src/api/authApi.js');
  invalidateSession();
  globalThis.fetch = async (url) => url.endsWith('/auth/csrf')
    ? response({ headerName: 'X-CSRF-TOKEN', token: 'expired-session-token' })
    : response({ code: 'UNAUTHENTICATED' }, 401);
  await assert.doesNotReject(authApi.logout());
  globalThis.fetch = async () => { throw new TypeError('connection lost'); };
  await assert.rejects(authApi.logout(), { code: 'NETWORK' });
  const oldLogout = deferred(), sent = deferred();
  globalThis.fetch = async (url) => {
    if (url.endsWith('/auth/csrf')) return response({ headerName: 'X-CSRF-TOKEN', token: 'old' });
    sent.resolve(); return oldLogout.promise;
  };
  const pending = authApi.logout(); await sent.promise;
  invalidateSession(); // 새 로그인 경계 이후에 이전 로그아웃 응답이 도착한다.
  oldLogout.resolve(response({ code: 'UNAUTHENTICATED' }, 401));
  await assert.rejects(pending, { code: 'SESSION_CHANGED' });
});
