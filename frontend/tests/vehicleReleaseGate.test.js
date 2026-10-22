// 13단계: 차량 생태계 출시 검증에서 찾아 고친 결함 (docs/qa/vehicle-release-report.md)
import test from 'node:test';
import assert from 'node:assert/strict';
import { watchJob } from '../src/api/generationApi.js';

const err = (status, code) => Object.assign(new Error(code), { status, code });

test('AI car generation polling stops at once when the account changes (SESSION_CHANGED is not a network blip)', async () => {
  let calls = 0;
  const get = async () => { calls++; throw err(0, 'SESSION_CHANGED'); };
  await assert.rejects(watchJob('j1', null, { get, wait: async () => {} }).promise, (e) => e.code === 'SESSION_CHANGED');
  assert.equal(calls, 1, 'no retries against the previous account');
});

test('AI car generation polling still rides out real network blips and finishes', async () => {
  const seen = [];
  const answers = [err(0, 'NETWORK'), err(503, 'UNAVAILABLE'), { status: 'RUNNING', progressPercent: 50 }, { status: 'SUCCEEDED', progressPercent: 100 }];
  const get = async () => { const a = answers.shift(); if (a instanceof Error) throw a; return a; };
  const job = await watchJob('j1', (j) => seen.push(j.status), { get, wait: async () => {} }).promise;
  assert.equal(job.status, 'SUCCEEDED');
  assert.deepEqual(seen, ['RUNNING', 'SUCCEEDED']);
});
