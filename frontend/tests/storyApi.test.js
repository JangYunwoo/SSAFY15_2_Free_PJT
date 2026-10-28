import assert from 'node:assert/strict';
import { test } from 'node:test';
import { storyApi } from '../src/api/storyApi.js';
import { invalidateSession } from '../src/api/v1.js';

const response = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });

test('COEX poster check posts to the story event with session CSRF', async () => {
  invalidateSession();
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return response(url.endsWith('/auth/csrf')
      ? { headerName: 'X-CSRF-TOKEN', token: 'story-test-token' }
      : { currentStep: 'RETURN_TO_GANGNAM_LOCAL' });
  };
  try {
    const result = await storyApi.coexPosterChecked();
    const request = calls.find((entry) => entry.url.endsWith('/me/main-story/events/coex-poster-checked'));

    assert.equal(result.currentStep, 'RETURN_TO_GANGNAM_LOCAL');
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.credentials, 'include');
    assert.equal(request.options.headers['X-CSRF-TOKEN'], 'story-test-token');
  } finally {
    globalThis.fetch = oldFetch;
    invalidateSession();
  }
});
