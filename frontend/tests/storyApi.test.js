import assert from 'node:assert/strict';
import { test } from 'node:test';
import { storyApi } from '../src/api/storyApi.js';
import { invalidateSession } from '../src/api/v1.js';

const response = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });

test('map-opened story event posts with session CSRF', async () => {
  invalidateSession();
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return response(url.endsWith('/auth/csrf')
      ? { headerName: 'X-CSRF-TOKEN', token: 'story-test-token' }
      : { currentStep: 'TALK_TO_LOCAL' });
  };
  try {
    const result = await storyApi.mapOpened();
    const request = calls.find((entry) => entry.url.endsWith('/me/main-story/events/map-opened'));

    assert.equal(result.currentStep, 'TALK_TO_LOCAL');
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.credentials, 'include');
    assert.equal(request.options.headers['X-CSRF-TOKEN'], 'story-test-token');
  } finally {
    globalThis.fetch = oldFetch;
    invalidateSession();
  }
});

test('pause and resume post to the main story endpoints', async () => {
  invalidateSession();
  const oldFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url, options) => {
    urls.push(`${options?.method || 'GET'} ${url}`);
    return response(url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 't' } : { status: 'PAUSED' });
  };
  try {
    await storyApi.pause();
    await storyApi.resume();
    assert.ok(urls.some((u) => u.startsWith('POST') && u.endsWith('/me/main-story/pause')));
    assert.ok(urls.some((u) => u.startsWith('POST') && u.endsWith('/me/main-story/resume')));
  } finally {
    globalThis.fetch = oldFetch;
    invalidateSession();
  }
});

test('subway arrival posts its station evidence', async () => {
  invalidateSession();
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return response(url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 't' } : { currentStep: 'DISCOVER_FIRST_PLACE' });
  };
  try {
    await storyApi.subwayRide('cityhall', 'hongdae');
    const request = calls.find((entry) => entry.url.endsWith('/me/main-story/events/subway-ride'));
    assert.equal(request.options.method, 'POST');
    assert.deepEqual(JSON.parse(request.options.body), { from: 'cityhall', to: 'hongdae' });
  } finally {
    globalThis.fetch = oldFetch;
    invalidateSession();
  }
});

test('first doodle posts the PNG thumbnail with session CSRF', async () => {
  invalidateSession();
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return response(url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 'doodle-token' } : { currentStep: 'SUBWAY_RIDE' });
  };
  try {
    const thumbnail = 'data:image/png;base64,iVBORw0KGgo=';
    const result = await storyApi.firstDoodle(thumbnail);
    const request = calls.find((entry) => entry.url.endsWith('/me/main-story/events/first-doodle'));
    assert.equal(result.currentStep, 'SUBWAY_RIDE');
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.headers['X-CSRF-TOKEN'], 'doodle-token');
    assert.deepEqual(JSON.parse(request.options.body), { thumbnail });
  } finally {
    globalThis.fetch = oldFetch;
    invalidateSession();
  }
});

test('rubber duck view posts the final story event with session CSRF', async () => {
  invalidateSession();
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return response(url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 'duck-token' } : { status: 'COMPLETED' });
  };
  try {
    const result = await storyApi.rubberDuckViewed();
    const request = calls.find((entry) => entry.url.endsWith('/me/main-story/events/rubber-duck-viewed'));
    assert.equal(result.status, 'COMPLETED');
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.headers['X-CSRF-TOKEN'], 'duck-token');
  } finally {
    globalThis.fetch = oldFetch;
    invalidateSession();
  }
});

test('the dealer receipt posts the first vehicle story event', async () => {
  invalidateSession();
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return response(url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 't' } : { currentChapter: 4 });
  };
  try {
    const result = await storyApi.receiveFirstVehicle();
    const request = calls.find((entry) => entry.url.endsWith('/me/main-story/events/first-vehicle-received'));
    assert.equal(request.options.method, 'POST');
    assert.equal(result.currentChapter, 4);
  } finally {
    globalThis.fetch = oldFetch;
    invalidateSession();
  }
});
