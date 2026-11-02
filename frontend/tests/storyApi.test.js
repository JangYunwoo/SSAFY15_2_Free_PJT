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
