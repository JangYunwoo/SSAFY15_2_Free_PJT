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

test('retired business endpoints are no longer exposed by the client', () => {
  assert.equal(Object.keys(storyApi).some(key => /business/i.test(key)), false);
});
