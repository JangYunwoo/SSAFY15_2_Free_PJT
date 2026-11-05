import assert from 'node:assert/strict';
import test from 'node:test';
import { runNightlyPromotion } from './nightly-master-promotion.mjs';

const env = {
  CI_API_V4_URL: 'https://gitlab.example/api/v4',
  CI_PROJECT_ID: '42',
  CI_COMMIT_SHA: 'develop-sha',
  NIGHTLY_RELEASE_TOKEN: 'never-print-this-token',
};

function response(status, body) {
  return { ok: status >= 200 && status < 300, status, text: async () => body == null ? '' : JSON.stringify(body) };
}

function gitWithDiff(diffStatus) {
  return (args, options = {}) => options.statusOnly ? diffStatus : args[0] === 'rev-parse' ? 'master-sha' : '';
}

test('identical trees are a no-op without calling GitLab', async () => {
  let calls = 0;
  const result = await runNightlyPromotion({ env, git: gitWithDiff(0), fetchImpl: async () => { calls += 1; } });
  assert.deepEqual(result, { action: 'noop' });
  assert.equal(calls, 0);
});

test('creates an affected-test MR, starts its pipeline and enables SHA-pinned auto-merge', async () => {
  const calls = [];
  const sleeps = [];
  const replies = [
    response(200, []),
    response(201, { iid: 17, sha: 'develop-sha', labels: [] }),
    response(200, { iid: 17, sha: 'develop-sha', labels: [], head_pipeline: null }),
    response(200, { iid: 17, sha: 'develop-sha', labels: [], prepared_at: '2026-11-05T01:03:40Z', head_pipeline: null }),
    response(201, { id: 9001, status: 'pending' }),
    response(200, { iid: 17 }),
  ];
  const result = await runNightlyPromotion({
    env,
    git: gitWithDiff(1),
    fetchImpl: async (url, options) => { calls.push({ url, options }); return replies.shift(); },
    log: () => {},
    sleep: async (milliseconds) => { sleeps.push(milliseconds); },
  });
  assert.deepEqual(result, { action: 'auto-merge', iid: 17 });
  assert.deepEqual(sleeps, [1000]);
  assert.equal('labels' in JSON.parse(calls[1].options.body), false);
  assert.match(JSON.parse(calls[1].options.body).description, /변경 영향 테스트/);
  assert.match(calls[4].url, /merge_requests\/17\/pipelines$/);
  assert.deepEqual(JSON.parse(calls[5].options.body), {
    merge_when_pipeline_succeeds: true,
    sha: 'develop-sha',
    should_remove_source_branch: false,
  });
  assert.equal(calls.every(({ options }) => options.headers['PRIVATE-TOKEN'] === env.NIGHTLY_RELEASE_TOKEN), true);
});

test('reuses an open MR without forcing full tests and replaces a failed pipeline', async () => {
  const calls = [];
  const replies = [
    response(200, [{ iid: 18, sha: 'develop-sha', labels: [] }]),
    response(200, { iid: 18, sha: 'develop-sha', labels: [], prepared_at: '2026-11-05T01:03:40Z', head_pipeline: { status: 'failed' } }),
    response(201, { id: 9002, status: 'pending' }),
    response(200, { iid: 18 }),
  ];
  await runNightlyPromotion({
    env,
    git: gitWithDiff(1),
    fetchImpl: async (url, options) => { calls.push({ url, options }); return replies.shift(); },
    log: () => {},
  });
  assert.equal(calls.some(({ options }) => JSON.parse(options.body || '{}').add_labels === 'full-tests'), false);
  assert.match(calls[2].url, /merge_requests\/18\/pipelines$/);
});

test('stops without creating a pipeline when MR preparation times out', async () => {
  const calls = [];
  const replies = [
    response(200, []),
    response(201, { iid: 19, sha: 'develop-sha', labels: [] }),
    response(200, { iid: 19, sha: 'develop-sha', prepared_at: null, head_pipeline: null }),
    response(200, { iid: 19, sha: 'develop-sha', prepared_at: null, head_pipeline: null }),
  ];

  await assert.rejects(
    runNightlyPromotion({
      env,
      git: gitWithDiff(1),
      fetchImpl: async (url, options) => { calls.push({ url, options }); return replies.shift(); },
      log: () => {},
      sleep: async () => {},
      preparationAttempts: 2,
    }),
    /MR !19 was not prepared after 2 attempts/,
  );
  assert.equal(calls.some(({ url }) => /merge_requests\/19\/pipelines$/.test(url)), false);
});

test('errors never include the release token', async () => {
  await assert.rejects(
    runNightlyPromotion({ env, git: gitWithDiff(1), fetchImpl: async () => response(403, { message: 'forbidden' }), log: () => {} }),
    (error) => !error.message.includes(env.NIGHTLY_RELEASE_TOKEN) && /403/.test(error.message),
  );
});
