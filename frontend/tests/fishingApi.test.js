import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fishingApi } from '../src/api/fishingApi.js';
import { invalidateSession } from '../src/api/v1.js';
import { i18n } from '../src/i18n.js';

i18n.set('ko');

const response = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });

test('cast, individual sale and sell-all send session CSRF while inventory only reads the current account', async () => {
  invalidateSession();
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return response(url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 'fish-test-token' } : { items: [] });
  };
  try {
    await fishingApi.cast();
    await fishingApi.inventory();
    await fishingApi.sell('fish-1', 'fixed-sale-key');
    await fishingApi.sellAll('fixed-all-key');
    const writes = calls.filter((entry) => entry.options.method === 'POST');
    assert.equal(calls.filter((entry) => entry.url.endsWith('/auth/csrf')).length, 1);
    assert.equal(writes.length, 3);
    assert.ok(writes.every((entry) => entry.options.headers['X-CSRF-TOKEN'] === 'fish-test-token'));
    assert.ok(writes.every((entry) => entry.options.credentials === 'include'));
    assert.equal(writes[1].options.headers['Idempotency-Key'], 'fixed-sale-key');
    assert.equal(writes[2].options.headers['Idempotency-Key'], 'fixed-all-key');
    assert.ok(writes[2].url.endsWith('/fishing/catches/sell-all'));
    assert.equal(calls.find((entry) => entry.url.endsWith('/fishing/catches')).options.method, 'GET');
    await fishingApi.cast({ x: 1, z: 2, water: 'han' });
    assert.deepEqual(JSON.parse(calls.at(-1).options.body), { x: 1, z: 2, water: 'han' });
  } finally { globalThis.fetch = oldFetch; invalidateSession(); }
});

test('daily fish sale limit text shows what is left and when it resets', async () => {
  const { fishSaleLimitText } = await import('../src/api/fishingApi.js');
  assert.equal(fishSaleLimitText(null), '');
  assert.match(fishSaleLimitText({ cap: 1500, sold: 300, remaining: 1200 }), /1,200 \/ 1,500냥 남음/);
  assert.match(fishSaleLimitText({ cap: 1500, sold: 1600, remaining: 0 }), /다 채웠어요/);
  assert.equal(fishSaleLimitText({ enabled: false, cap: 2000, sold: 5000, remaining: 0 }), '', '한도를 끄면 문구 없음');
});

test('claim sends the one-time cast challenge with the mash result, and works without a hook', async () => {
  invalidateSession();
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return response(url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 't' } : { id: 'f1' });
  };
  try {
    await fishingApi.claim('cast 1', { presses: 7, hookMs: 900 }, 'ch-1');
    assert.ok(calls.at(-1).url.endsWith('/fishing/casts/cast%201/claim'));
    assert.deepEqual(JSON.parse(calls.at(-1).options.body), { presses: 7, hookMs: 900, challenge: 'ch-1' });
    await fishingApi.claim('cast-2', null, 'ch-2');
    assert.deepEqual(JSON.parse(calls.at(-1).options.body), { challenge: 'ch-2' });
    await fishingApi.claim('cast-3', { presses: 4, hookMs: 500 });
    assert.deepEqual(JSON.parse(calls.at(-1).options.body), { presses: 4, hookMs: 500 }, 'old cast without a challenge');
  } finally { globalThis.fetch = oldFetch; invalidateSession(); }
});

test('live bite hook posts with CSRF and signal only reads', async () => {
  invalidateSession();
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return response(url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 't' } : { hooked: true });
  };
  try {
    await fishingApi.hook('cast 1');
    assert.ok(calls.at(-1).url.endsWith('/fishing/casts/cast%201/hook'));
    assert.equal(calls.at(-1).options.method, 'POST');
    assert.equal(calls.at(-1).options.headers['X-CSRF-TOKEN'], 't');
    await fishingApi.signal('cast-2');
    assert.ok(calls.at(-1).url.endsWith('/fishing/casts/cast-2/signal'));
    assert.equal(calls.at(-1).options.method, 'GET');
  } finally { globalThis.fetch = oldFetch; invalidateSession(); }
});
