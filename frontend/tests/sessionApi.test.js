import test from 'node:test';
import assert from 'node:assert/strict';
import { call, expireSession, invalidateSession, onSessionExpired } from '../src/api/v1.js';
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

test('signup sends credentials and email, and nickname availability encodes the name', async () => {
  invalidateSession(); const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, ...options });
    return response(url.includes('nickname-availability') ? { available: true } : { ok: true });
  };
  const { authApi } = await import('../src/api/authApi.js');
  await authApi.signup({ loginId: 'demo', password: 'password123', email: 'demo@example.com' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/v1/auth/signup');
  assert.equal(requests[0].credentials, 'include');
  assert.equal(requests[0].headers['Content-Type'], 'application/json');
  assert.equal(requests[0].headers['X-CSRF-TOKEN'], undefined);
  assert.deepEqual(JSON.parse(requests[0].body), { loginId: 'demo', password: 'password123', email: 'demo@example.com' });
  assert.deepEqual(await authApi.checkNickname('새 이름'), { available: true });
  assert.equal(requests[1].url, '/api/v1/me/onboarding/nickname-availability?nickname=%EC%83%88%20%EC%9D%B4%EB%A6%84');
});

test('session probe reads login state through the public endpoint', async () => {
  const { authApi } = await import('../src/api/authApi.js');
  invalidateSession(); const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, ...options });
    return response({ authenticated: false });
  };
  assert.deepEqual(await authApi.session(), { authenticated: false });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/v1/auth/session');
  assert.equal(requests[0].credentials, 'include');
});

test('password reset returns the issued password and preserves a mismatch error', async () => {
  const { authApi } = await import('../src/api/authApi.js');
  invalidateSession(); const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, ...options });
    return response({ temporaryPassword: 'A7mP2kR9xB4q' });
  };
  assert.deepEqual(await authApi.requestPasswordReset({ nickname: '주민', email: 'me@example.com' }), {
    temporaryPassword: 'A7mP2kR9xB4q',
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/v1/auth/password-reset');
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].credentials, 'include');
  assert.deepEqual(JSON.parse(requests[0].body), { nickname: '주민', email: 'me@example.com' });
  globalThis.fetch = async () => response({ code: 'INVALID_REQUEST', message: '닉네임과 이메일이 일치하지 않아요.' }, 400);
  await assert.rejects(authApi.requestPasswordReset({ nickname: '다른주민', email: 'me@example.com' }), {
    status: 400, code: 'INVALID_REQUEST', message: '닉네임과 이메일이 일치하지 않아요.',
  });
});

test('password reset requires a nickname of up to eight characters and a valid email', async () => {
  const { checkPasswordReset } = await import('../src/api/authApi.js');
  const input = { nickname: '가'.repeat(8), email: 'me@example.com' };
  assert.equal(checkPasswordReset(input), null);
  assert.equal(checkPasswordReset({ ...input, nickname: '' }).field, 'nickname');
  assert.equal(checkPasswordReset({ ...input, nickname: '' }).code, 'validationNickname');
  assert.equal(checkPasswordReset({ ...input, nickname: ' ' }).field, 'nickname');
  assert.equal(checkPasswordReset({ ...input, nickname: '가'.repeat(9) }).field, 'nickname');
  assert.equal(checkPasswordReset({ ...input, email: '' }).field, 'email');
  assert.equal(checkPasswordReset({ ...input, email: '' }).code, 'validationEmail');
  assert.equal(checkPasswordReset({ ...input, email: 'me@example' }).field, 'email');
  assert.equal(checkPasswordReset({ ...input, email: 'a'.repeat(243) + '@example.com' }).field, 'email');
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

test('logout cancels an in-flight finale read and blocks new reads until it finishes', async () => {
  invalidateSession();
  const readStarted = deferred(), logoutResponse = deferred();
  const requests = [];
  let reauthenticated = false;
  let expired = 0;
  const off = onSessionExpired(() => expired++);
  globalThis.fetch = (url, options) => {
    requests.push(url);
    if (url.endsWith('/me/main-story/finale')) {
      if (reauthenticated) return response({ completed: false });
      readStarted.resolve(options.signal);
      return new Promise((_, reject) => {
        options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
    }
    if (url.endsWith('/auth/logout')) return logoutResponse.promise;
    if (url.endsWith('/auth/login')) { reauthenticated = true; return response({ player: { id: 'member' } }); }
    throw new Error(`Unexpected request: ${url}`);
  };

  try {
    const read = call('GET', '/me/main-story/finale');
    const signal = await readStarted.promise;
    const logout = call('POST', '/auth/logout');
    assert.equal(signal.aborted, true);
    await assert.rejects(read, { code: 'SESSION_CHANGED' });
    await assert.rejects(call('GET', '/me/main-story/finale'), { code: 'SESSION_CHANGED' });
    assert.deepEqual(requests, ['/api/v1/me/main-story/finale', '/api/v1/auth/logout']);
    logoutResponse.resolve(new Response(null, { status: 204 }));
    await logout;
    // 서버 로그아웃 응답 뒤에도 이전 화면의 effect가 잠깐 살아 있을 수 있다.
    await assert.rejects(call('GET', '/me/main-story/finale'), { code: 'SESSION_CHANGED' });
    assert.deepEqual(requests, ['/api/v1/me/main-story/finale', '/api/v1/auth/logout']);
    await call('POST', '/auth/login', { loginId: 'member', password: 'password123' });
    assert.deepEqual(await call('GET', '/me/main-story/finale'), { completed: false });
    assert.equal(expired, 0);
  } finally {
    off();
  }
});

test('failed logout allows later story reads again', async () => {
  invalidateSession();
  globalThis.fetch = async (url) => {
    if (url.endsWith('/auth/logout')) throw new TypeError('connection lost');
    if (url.endsWith('/me/main-story/finale')) return response({ completed: false });
    throw new Error(`Unexpected request: ${url}`);
  };
  await assert.rejects(call('POST', '/auth/logout'), { code: 'NETWORK' });
  assert.deepEqual(await call('GET', '/me/main-story/finale'), { completed: false });
});

test('a displaced tab cannot read, spend, or log out the shared cookie until it logs in again', async () => {
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, method: options.method });
    return response({ ok: true });
  };
  expireSession('duplicate');
  for (const [method, path] of [['GET', '/me/wallet'], ['POST', '/casino/chips/exchange'], ['POST', '/auth/logout']]) {
    await assert.rejects(call(method, path), { code: 'DUPLICATE_TAB' });
  }
  assert.equal(requests.length, 0);
  await call('POST', '/auth/login', { loginId: 'same', password: 'password123' });
  await call('GET', '/me/wallet');
  assert.deepEqual(requests.map((r) => r.method), ['POST', 'GET']);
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
  assert.equal(checkSignup({ ...input, loginId: 'a'.repeat(21) }).code, 'validationLoginId');
  assert.equal(checkSignup({ ...input, password: 'p'.repeat(65) }).field, 'password');
  assert.equal(checkSignup({ ...input, password: 'p'.repeat(65) }).code, 'validationPasswordLength');
  assert.equal(checkSignup({ ...input, password: '한'.repeat(25), password2: '한'.repeat(25) }).code, 'validationPasswordBytes');
  assert.equal(checkSignup({ ...input, email: '' }).code, 'validationEmail');
  assert.equal(checkSignup({ ...input, password2: 'different' }).code, 'validationPasswordMismatch');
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
  await assert.rejects(call('GET', '/me/main-story/finale'), { code: 'SESSION_CHANGED' });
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


test('withdrawal requires CSRF, failed password preserves session, success ends it', async () => {
  const { authApi } = await import('../src/api/authApi.js');
  const requests=[];
  globalThis.fetch=async (url,options)=> {
    requests.push({url,...options});
    if(url.endsWith('/auth/csrf')) return response({headerName:'X-CSRF-TOKEN',token:'withdrawal-csrf'});
    if(url.endsWith('/auth/login')) return response({player:{id:'test'}});
    if(url.endsWith('/me/account')) return response({code:'INVALID_CURRENT_PASSWORD',message:'wrong password'},400);
    return response({ok:true});
  };
  await authApi.login({loginId:'test',password:'testpassword1'});
  await assert.rejects(authApi.withdraw({confirmation:'DELETE',currentPassword:'wrong'}),e=>e.code==='INVALID_CURRENT_PASSWORD');
  const sent=requests.find(r=>r.url.endsWith('/me/account'));
  assert.equal(sent.method,'DELETE');
  assert.equal(sent.headers['X-CSRF-TOKEN'],'withdrawal-csrf');
  assert.equal(sent.credentials,'include');
  assert.deepEqual(JSON.parse(sent.body),{confirmation:'DELETE',currentPassword:'wrong'});
  await authApi.me();
  globalThis.fetch=async (url)=>url.endsWith('/auth/csrf') ? response({headerName:'X-CSRF-TOKEN',token:'withdrawal-csrf'}) : response({});
  await authApi.withdraw({confirmation:'DELETE',currentPassword:'testpassword1'});
  await assert.rejects(authApi.me(),e=>e.code==='SESSION_CHANGED');
});
