import assert from 'node:assert/strict';
import { test } from 'node:test';
import { storyApi } from '../src/api/storyApi.js';
import { invalidateSession } from '../src/api/v1.js';

const response = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });

test('license test start posts with session CSRF', async () => {
  invalidateSession();
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return response(url.endsWith('/auth/csrf')
      ? { headerName: 'X-CSRF-TOKEN', token: 'story-test-token' }
      : { attemptId: 'a1' });
  };
  try {
    const result = await storyApi.licenseTest();
    const request = calls.find((entry) => entry.url.endsWith('/me/main-story/license/test'));

    assert.equal(result.attemptId, 'a1');
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.credentials, 'include');
    assert.equal(request.options.headers['X-CSRF-TOKEN'], 'story-test-token');
  } finally {
    globalThis.fetch = oldFetch;
    invalidateSession();
  }
});

test('홍보 전단 인쇄 (13번 5장): 본문 없이 Idempotency-Key 만 — 가격 · 평판은 서버 값', async () => {
  invalidateSession();
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return response(url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 't' } : { price: 100, reputation: 32, printsLeft: 2 });
  };
  try {
    const result = await storyApi.printBusinessFlyer('flyer-key');
    const request = calls.find((entry) => entry.url.endsWith('/me/business/flyer'));
    assert.equal(result.printsLeft, 2);
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.body, undefined);
    assert.equal(request.options.headers['Idempotency-Key'], 'flyer-key');
  } finally {
    globalThis.fetch = oldFetch;
    invalidateSession();
  }
});
