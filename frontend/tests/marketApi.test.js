import test from 'node:test';
import assert from 'node:assert/strict';
import { MarketSession, marketApi } from '../src/api/marketApi.js';
import { call, invalidateSession } from '../src/api/v1.js';
const storage = new Map();
globalThis.localStorage = { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) };
const response = (data, status = 200, headers) => new Response(JSON.stringify(data), { status, headers });
const token = () => response({ headerName: 'X-CSRF-TOKEN', token: 'test-only-csrf' });
const reset = () => { storage.clear(); invalidateSession(); };

// Value: prevents a price-changing automatic purchase retry or a second debit after a lost response.
test('purchase sends the displayed ETag and reuses the same member key after an unknown outcome', async () => {
  reset(); const sent = []; let failed = false;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/auth/csrf')) return token();
    if (options.method === 'GET') return response({ id: 'listing', price: 100 }, 200, { ETag: '"4"' });
    sent.push(options);
    if (!failed) { failed = true; throw new TypeError('response lost after commit'); }
    return response({ tradeId: 'one-trade', paidCoins: 100 });
  };
  const a = new MarketSession('A'), detail = await a.detail('listing');
  assert.equal(detail.etag, '"4"');
  await assert.rejects(a.buy('listing', detail.etag), { code: 'NETWORK' });
  assert.equal((await new MarketSession('A').buy('listing', detail.etag)).tradeId, 'one-trade');
  assert.equal(sent[0].headers['Idempotency-Key'], sent[1].headers['Idempotency-Key']);
  assert.equal(sent[0].headers['If-Match'], '"4"'); assert.equal(sent[0].body, undefined);
  assert.equal(sent[0].headers['X-CSRF-TOKEN'], 'test-only-csrf'); assert.equal(sent[0].credentials, 'include');
  assert.equal(sent[0].headers['X-Player-ID'], 'A');
  await new MarketSession('B').buy('listing', detail.etag);
  assert.notEqual(sent[1].headers['Idempotency-Key'], sent[2].headers['Idempotency-Key']);
  assert.equal(sent[2].headers['X-Player-ID'], 'B');
});

test('a stale ETag is surfaced without fetching a new price and charging automatically', async () => {
  reset(); const writes = [];
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/auth/csrf')) return token();
    writes.push(options); return response({ code: 'PRICE_CHANGED', message: '가격 변경' }, 412);
  };
  await assert.rejects(new MarketSession('A').buy('listing', '"1"'), { status: 412, code: 'PRICE_CHANGED' });
  assert.equal(writes.length, 1); assert.equal(writes[0].headers['If-Match'], '"1"');
});

test('multipart registration retries completed stages without creating a second draft', async () => {
  reset(); const writes = [], committed = new Map(); let loseSubmit = true;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/auth/csrf')) return token();
    const key = options.headers['Idempotency-Key']; writes.push({ url, ...options });
    if (url.includes('/submit') && loseSubmit) { loseSubmit = false; throw new TypeError('lost submit response'); }
    if (!committed.has(key)) committed.set(key, url.endsWith('/designs') ? { id: 'design' } : { id: 'version' });
    return response(committed.get(key), 201);
  };
  const input = { title: '의자', templateId: 'chair-v1', file: new File(['test-only-bytes'], 'chair.glb', { type: 'model/gltf-binary' }) };
  await assert.rejects(new MarketSession('A').register(input), { code: 'NETWORK' });
  assert.equal((await new MarketSession('A').register(input)).id, 'version');
  assert.equal(writes[0].headers['Idempotency-Key'], writes[3].headers['Idempotency-Key']);
  assert.equal(writes[1].headers['Idempotency-Key'], writes[4].headers['Idempotency-Key']);
  assert.equal(writes[1].headers['Content-Type'], undefined);
  assert.equal(writes[1].body.get('templateId'), 'chair-v1');
  assert.equal(writes[1].body.get('file').name, 'chair.glb');
  assert.equal(storage.size, 0); // 완성한 작업의 모든 단계 키 정리
});

test('late CSRF responses cannot authorize a write for the next account', async () => {
  reset(); let resolve, entered;
  const ready = new Promise((r) => { entered = r; });
  const deferred = new Promise((r) => { resolve = r; }); const urls = [];
  globalThis.fetch = async (url) => { urls.push(url); entered(); return deferred; };
  const old = new MarketSession('A'), write = old.list('version', 100);
  await ready; invalidateSession(); resolve(token());
  await assert.rejects(write, { code: 'SESSION_CHANGED' });
  assert.equal(urls.length, 1); assert.ok(urls[0].endsWith('/auth/csrf'));
  await assert.rejects(old.register({ title: 'old', file: new File(['file'], 'a.glb'), templateId: 'chair-v1' }), { code: 'SESSION_CHANGED' });
});

test('CSRF is refreshed once with the same purchase key; real business denial is not retried', async () => {
  reset(); let tokens = 0; const writes = [];
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/auth/csrf')) { tokens++; return token(); }
    writes.push(options);
    return writes.length === 1 ? response({ code: 'NOT_OWNER' }, 403) : response({ ok: true });
  };
  await new MarketSession('A').buy('listing', '"1"');
  assert.equal(tokens, 2); assert.equal(writes.length, 2);
  assert.equal(writes[0].headers['Idempotency-Key'], writes[1].headers['Idempotency-Key']);
  globalThis.fetch = async (url) => url.endsWith('/auth/csrf') ? token() : response({ code: 'LICENSE_REQUIRED' }, 403);
  await assert.rejects(new MarketSession('A').apply({ id: 'target', category: 'FURNITURE' }, 'version'), { code: 'LICENSE_REQUIRED' });
});

test('private artifact downloads preserve binary bytes and pagination checks the session at every page', async () => {
  reset(); let calls = 0;
  globalThis.fetch = async (url) => {
    if (url.endsWith('/artifact')) return new Response(new Uint8Array([0x67, 0x6c, 0x54, 0x46]), { headers: { 'Content-Type': 'model/gltf-binary' } });
    calls++;
    return response(calls === 1 ? { items: [{ id: 'one' }], nextCursor: 'next' } : { items: [{ id: 'two' }], nextCursor: null });
  };
  const session = new MarketSession('A');
  assert.deepEqual([...new Uint8Array(await (await session.artifact('version')).arrayBuffer())], [0x67, 0x6c, 0x54, 0x46]);
  assert.deepEqual((await session.licenses()).map((x) => x.id), ['one', 'two']);
  invalidateSession(); await assert.rejects(session.targets(), { code: 'SESSION_CHANGED' });
});

test('unprotected existing generation and authentication calls do not fetch a CSRF token', async () => {
  reset(); const urls = [];
  globalThis.fetch = async (url) => { urls.push(url); return response({ ok: true }); };
  await call('POST', '/generation-jobs', { inputs: [] });
  await call('POST', '/auth/login', { loginId: 'test', password: 'fixture-only' });
  assert.deepEqual(urls, ['/api/v1/generation-jobs', '/api/v1/auth/login']);
});

test('drawing registration facade sends its captured player and PNG through the shared multipart contract', async () => {
  reset(); const writes = [];
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/auth/csrf')) return token();
    writes.push({ url, ...options });
    return response({ id: url.endsWith('/designs') ? 'draft' : 'version' }, 201);
  };
  const preview = new Blob(['png-fixture'], { type: 'image/png' });
  const result = await marketApi.register({ title: '그림', templateId: 'top-v1', file: new Blob(['glb-fixture']), preview }, 'pA');
  assert.equal(result.id, 'version');
  assert.ok(writes.every((w) => w.headers['X-Player-ID'] === 'A'));
  assert.equal(writes[1].body.get('preview').name, 'preview.png');
  await assert.rejects(async () => marketApi.buy('listing', 1, null), { code: 'SESSION_CHANGED' });
});

test('a proxy returning HTML with HTTP 200 is a connection failure, not a successful trade result', async () => {
  reset();
  globalThis.fetch = async () => new Response('<html>proxy fallback</html>', { headers: { 'Content-Type': 'text/html' } });
  await assert.rejects(new MarketSession('A').listings(), { code: 'INVALID_RESPONSE' });
});

test('leaving the shop during registration blocks subsequent writes even if the first stage committed', async () => {
  reset(); let here = true; const writes = [];
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/auth/csrf')) return token();
    writes.push(url); here = false; return response({ id: 'draft' }, 201);
  };
  await assert.rejects(new MarketSession('A', () => here).register({ title: '외형', templateId: 'chair-v1', file: new File(['glb'], 'chair.glb') }), { code: 'SHOP_REQUIRED' });
  assert.deepEqual(writes, ['/api/v1/designs']);
});

test('leaving while CSRF is loading cannot send a purchase from outside the shop', async () => {
  reset(); let here = true, finish, started; const ready = new Promise((r) => { started = r; }); const urls = [];
  globalThis.fetch = async (url) => { urls.push(url); started(); return new Promise((r) => { finish = r; }); };
  const purchase = new MarketSession('A', () => here).buy('listing', '"1"');
  await ready; here = false; finish(token());
  await assert.rejects(purchase, { code: 'SHOP_REQUIRED' });
  assert.deepEqual(urls, ['/api/v1/auth/csrf']);
});


test('retrying a generated car save uses its original job key after an unknown outcome', async () => {
  reset(); const writes = [];
  const { saveJob } = await import('../src/api/generationApi.js');
  globalThis.fetch = async (url, options) => {
    writes.push(options.headers['Idempotency-Key']);
    if (writes.length === 1) throw new TypeError('lost reply');
    return response({ assetId: 'saved-car', coinBalance: 100 });
  };
  await assert.rejects(saveJob('same-job'), { code: 'NETWORK' });
  assert.equal((await saveJob('same-job')).assetId, 'saved-car');
  assert.deepEqual(writes, ['same-job', 'same-job']);
});
