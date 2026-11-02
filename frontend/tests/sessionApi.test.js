import test from 'node:test';
import assert from 'node:assert/strict';
import { call, invalidateSession, onSessionExpired } from '../src/api/v1.js';
import { PendingActions } from '../src/game/questActions.js';
const response = (data, status = 200) => new Response(JSON.stringify(data), { status });
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

test('construction and invitation mutations send session CSRF tokens', async () => {
  invalidateSession(); const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, ...options });
    return response(url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 'test-property-csrf' } : { ok: true });
  };
  for (const [method,path] of [['POST','/me/properties/property-id/build'],['POST','/spaces/space-id/invitations'],['DELETE','/spaces/space-id/invitations'],['POST','/property-visits'],['POST','/home-sites/home-id/guestbook']]) {
    await call(method,path);
    const sent=requests.at(-1);
    assert.equal(sent.credentials,'include');
    assert.equal(sent.headers['X-CSRF-TOKEN'],'test-property-csrf');
  }
});

test('signup sends only credentials and nickname availability encodes the name', async () => {
  invalidateSession(); const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, ...options });
    return response(url.includes('nickname-availability') ? { available: true } : { ok: true });
  };
  const { authApi } = await import('../src/api/authApi.js');
  await authApi.signup({ loginId: 'demo', password: 'password123' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/v1/auth/signup');
  assert.equal(requests[0].credentials, 'include');
  assert.equal(requests[0].headers['Content-Type'], 'application/json');
  assert.equal(requests[0].headers['X-CSRF-TOKEN'], undefined);
  assert.deepEqual(JSON.parse(requests[0].body), { loginId: 'demo', password: 'password123' });
  assert.deepEqual(await authApi.checkNickname('새 이름'), { available: true });
  assert.equal(requests[1].url, '/api/v1/me/onboarding/nickname-availability?nickname=%EC%83%88%20%EC%9D%B4%EB%A6%84');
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

test('pending write key is reused for the same member and action, isolated otherwise, without browser storage', () => {
  const forbidden = () => { throw new Error('localStorage must not be used'); };
  globalThis.localStorage = { getItem: forbidden, setItem: forbidden, removeItem: forbidden };
  const a = new PendingActions('A'), key = a.key('claim:run');
  assert.equal(new PendingActions('A').key('claim:run'), key);
  assert.notEqual(new PendingActions('B').key('claim:run'), key);
  assert.notEqual(a.key('collect:run:spawn'), key);
  a.done('claim:run'); assert.notEqual(new PendingActions('A').key('claim:run'), key);
});


test('signup requires an email but no nickname; nickname is chosen in customization', async () => {
  const { checkSignup } = await import('../src/api/authApi.js');
  const input = { loginId: 'a'.repeat(20), email: 'me@example.com', password: 'password123', password2: 'password123' };
  assert.equal(checkSignup(input), null);
  assert.equal(checkSignup({ ...input, loginId: 'a'.repeat(21) }).field, 'loginId');
  assert.equal(checkSignup({ ...input, password: 'p'.repeat(65) }).field, 'password');
  assert.equal(checkSignup({ ...input, password: '한'.repeat(25), password2: '한'.repeat(25) }).field, 'password');
  assert.equal(checkSignup({ ...input, email: '' }).field, 'email');
  assert.equal(checkSignup({ ...input, email: 'me@example' }).field, 'email');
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
