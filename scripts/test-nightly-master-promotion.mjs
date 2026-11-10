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
  return (args, options = {}) => {
    if (options.statusOnly) return args[0] === 'merge-base' ? 0 : diffStatus;
    if (args[0] !== 'rev-parse') return '';
    if (args[1] === '--is-shallow-repository') return 'false';
    if (args[1] === 'origin/develop') return 'develop-sha';
    return 'master-sha';
  };
}

function mockFetch(replies, calls = []) {
  return async (url, options) => {
    calls.push({ url, options });
    const reply = replies.shift();
    assert.ok(reply, `Unexpected GitLab request: ${options.method} ${url}`);
    return reply;
  };
}

test('identical trees are a no-op without calling GitLab', async () => {
  let calls = 0;
  const result = await runNightlyPromotion({ env, git: gitWithDiff(0), fetchImpl: async () => { calls += 1; } });
  assert.deepEqual(result, { action: 'noop' });
  assert.equal(calls, 0);
});

test('waits for backmerge and uses the refreshed develop SHA', async () => {
  const gitCalls = [];
  const backmergeCalls = [];
  const git = (args, options = {}) => {
    gitCalls.push(args);
    if (options.statusOnly) return 0;
    if (args[0] !== 'rev-parse') return '';
    if (args[1] === 'origin/master') return 'master-hotfix-sha';
    if (args[1] === 'origin/develop') return 'develop-after-backmerge-sha';
    return 'false';
  };
  const result = await runNightlyPromotion({
    env,
    git,
    fetchImpl: async () => { throw new Error('GitLab promotion should not run for identical trees'); },
    backmerge: async (options) => {
      backmergeCalls.push(options);
      return { action: 'merged', iid: 40 };
    },
  });
  assert.deepEqual(result, { action: 'noop' });
  assert.equal(backmergeCalls.length, 1);
  assert.equal(backmergeCalls[0].env.CI_COMMIT_SHA, 'master-hotfix-sha');
  assert.equal(backmergeCalls[0].waitForMerge, true);
  assert.equal(backmergeCalls[0].requireSuccessfulMasterPipeline, true);
  assert.equal(gitCalls.some((args) => args[0] === 'fetch' && args.includes('develop')), true);
  assert.equal(gitCalls.some((args) => args[0] === 'rev-parse' && args[1] === 'origin/develop'), true);
});

test('does not start promotion when backmerge fails', async () => {
  let apiCalls = 0;
  await assert.rejects(
    runNightlyPromotion({
      env,
      git: gitWithDiff(1),
      fetchImpl: async () => { apiCalls += 1; },
      backmerge: async () => { throw new Error('backmerge failed'); },
    }),
    /backmerge failed/,
  );
  assert.equal(apiCalls, 0);
});

test('creates an affected-test MR, starts its pipeline and enables SHA-pinned auto-merge', async () => {
  const calls = [];
  const replies = [
    response(200, []),
    response(201, { iid: 17, sha: 'develop-sha' }),
    response(200, { iid: 17, sha: 'develop-sha', prepared_at: '2026-11-05T01:03:40Z', head_pipeline: null }),
    response(201, { id: 9001, status: 'pending' }),
    response(200, { iid: 17 }),
  ];
  const result = await runNightlyPromotion({
    env,
    git: gitWithDiff(1),
    fetchImpl: mockFetch(replies, calls),
    log: () => {},
    monitorAttempts: 0,
  });

  assert.deepEqual(result, { action: 'auto-merge', iid: 17 });
  assert.equal('labels' in JSON.parse(calls[1].options.body), false);
  assert.match(JSON.parse(calls[1].options.body).description, /변경 영향 테스트/);
  assert.match(calls[3].url, /merge_requests\/17\/pipelines$/);
  assert.deepEqual(JSON.parse(calls[4].options.body), {
    merge_when_pipeline_succeeds: true,
    sha: 'develop-sha',
    should_remove_source_branch: false,
  });
  assert.equal(calls.every(({ options }) => options.headers['PRIVATE-TOKEN'] === env.NIGHTLY_RELEASE_TOKEN), true);
});

test('waits until a reused MR points at the scheduled develop SHA', async () => {
  const sleeps = [];
  const replies = [
    response(200, [{ iid: 18, sha: 'old-develop-sha' }]),
    response(200, { iid: 18, sha: 'old-develop-sha', prepared_at: 'ready', head_pipeline: null }),
    response(200, { iid: 18, sha: 'develop-sha', prepared_at: 'ready', head_pipeline: { id: 90, status: 'pending' } }),
    response(200, { iid: 18 }),
  ];
  await runNightlyPromotion({
    env,
    git: gitWithDiff(1),
    fetchImpl: mockFetch(replies),
    log: () => {},
    sleep: async (milliseconds) => { sleeps.push(milliseconds); },
    monitorAttempts: 0,
  });
  assert.deepEqual(sleeps, [1000]);
});

test('recovers when GitLab returns 405 while creating an already-starting pipeline', async () => {
  const calls = [];
  const replies = [
    response(200, [{ iid: 19, sha: 'develop-sha' }]),
    response(200, { iid: 19, sha: 'develop-sha', prepared_at: 'ready', head_pipeline: null }),
    response(405, { message: 'Pipeline already exists' }),
    response(200, { iid: 19, sha: 'develop-sha', prepared_at: 'ready', head_pipeline: { id: 91, status: 'pending' } }),
    response(200, { iid: 19 }),
  ];
  await runNightlyPromotion({
    env,
    git: gitWithDiff(1),
    fetchImpl: mockFetch(replies, calls),
    log: () => {},
    sleep: async () => {},
    monitorAttempts: 0,
  });
  assert.equal(calls.filter(({ url }) => /merge_requests\/19\/pipelines$/.test(url)).length, 1);
});

test('retries a 405 auto-merge response after refreshing MR metadata', async () => {
  const calls = [];
  const replies = [
    response(200, [{ iid: 20, sha: 'develop-sha' }]),
    response(200, { iid: 20, sha: 'develop-sha', prepared_at: 'ready', head_pipeline: { id: 92, status: 'pending' } }),
    response(405, { message: 'Method Not Allowed' }),
    response(200, { iid: 20, sha: 'develop-sha', prepared_at: 'ready', head_pipeline: { id: 92, status: 'pending' } }),
    response(200, { iid: 20 }),
  ];
  await runNightlyPromotion({
    env,
    git: gitWithDiff(1),
    fetchImpl: mockFetch(replies, calls),
    log: () => {},
    sleep: async () => {},
    monitorAttempts: 0,
  });
  assert.equal(calls.filter(({ url, options }) => /merge_requests\/20\/merge$/.test(url) && options.method === 'PUT').length, 2);
});

test('stops safely and explains a develop/master conflict before starting a pipeline', async () => {
  const calls = [];
  const replies = [
    response(200, [{ iid: 21, sha: 'develop-sha' }]),
    response(200, {
      iid: 21,
      sha: 'develop-sha',
      prepared_at: 'ready',
      has_conflicts: true,
      detailed_merge_status: 'conflict',
      head_pipeline: null,
    }),
  ];
  await assert.rejects(
    runNightlyPromotion({
      env,
      git: gitWithDiff(1),
      fetchImpl: mockFetch(replies, calls),
      log: () => {},
      monitorAttempts: 0,
    }),
    /develop\/master conflict/,
  );
  assert.equal(calls.some(({ url }) => /\/pipelines$/.test(url)), false);
});

test('retries transient GitLab API failures with backoff', async () => {
  const sleeps = [];
  const replies = [
    response(503, { message: 'temporarily unavailable' }),
    response(200, []),
    response(201, { iid: 22, sha: 'develop-sha' }),
    response(200, { iid: 22, sha: 'develop-sha', prepared_at: 'ready', head_pipeline: null }),
    response(201, { id: 93, status: 'pending' }),
    response(200, { iid: 22 }),
  ];
  await runNightlyPromotion({
    env,
    git: gitWithDiff(1),
    fetchImpl: mockFetch(replies),
    log: () => {},
    sleep: async (milliseconds) => { sleeps.push(milliseconds); },
    monitorAttempts: 0,
  });
  assert.deepEqual(sleeps, [1000]);
});

test('observes a failed pipeline, reports failed jobs and retries immediately', async () => {
  const logs = [];
  const replies = [
    response(200, [{ iid: 23, sha: 'develop-sha' }]),
    response(200, { iid: 23, sha: 'develop-sha', prepared_at: 'ready', head_pipeline: { id: 94, status: 'running' } }),
    response(200, { iid: 23 }),
    response(200, { iid: 23, sha: 'develop-sha', prepared_at: 'ready', head_pipeline: { id: 94, status: 'failed' } }),
    response(200, [{ name: 'backend-test', status: 'failed', failure_reason: 'runner_system_failure' }]),
    response(201, { id: 95, status: 'pending' }),
    response(200, { iid: 23, sha: 'develop-sha', prepared_at: 'ready', head_pipeline: { id: 95, status: 'pending' } }),
    response(200, { iid: 23 }),
    response(200, { iid: 23, state: 'merged', merged_at: '2026-11-06T00:30:00Z' }),
  ];
  const result = await runNightlyPromotion({
    env,
    git: gitWithDiff(1),
    fetchImpl: mockFetch(replies),
    log: (message) => { logs.push(message); },
    sleep: async () => {},
    monitorAttempts: 2,
  });
  assert.deepEqual(result, { action: 'merged', iid: 23 });
  assert.equal(logs.some((message) => message.includes('backend-test (runner_system_failure)')), true);
  assert.equal(logs.some((message) => message.includes('retrying the MR pipeline immediately')), true);
});

test('stops without creating a pipeline when MR metadata does not become ready', async () => {
  const calls = [];
  const replies = [
    response(200, []),
    response(201, { iid: 24, sha: 'develop-sha' }),
    response(200, { iid: 24, sha: 'develop-sha', prepared_at: null, head_pipeline: null }),
    response(200, { iid: 24, sha: 'develop-sha', prepared_at: null, head_pipeline: null }),
  ];
  await assert.rejects(
    runNightlyPromotion({
      env,
      git: gitWithDiff(1),
      fetchImpl: mockFetch(replies, calls),
      log: () => {},
      sleep: async () => {},
      preparationAttempts: 2,
      monitorAttempts: 0,
    }),
    /MR !24 was not ready for develop-sha after 2 attempts/,
  );
  assert.equal(calls.some(({ url }) => /merge_requests\/24\/pipelines$/.test(url)), false);
});

test('errors never include the release token', async () => {
  await assert.rejects(
    runNightlyPromotion({
      env,
      git: gitWithDiff(1),
      fetchImpl: async () => response(403, { message: 'forbidden' }),
      log: () => {},
      monitorAttempts: 0,
    }),
    (error) => !error.message.includes(env.NIGHTLY_RELEASE_TOKEN) && /403/.test(error.message),
  );
});
