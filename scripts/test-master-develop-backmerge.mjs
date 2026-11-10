import assert from 'node:assert/strict';
import test from 'node:test';
import { runMasterBackmerge } from './master-develop-backmerge.mjs';

const env = {
  CI_API_V4_URL: 'https://gitlab.example/api/v4',
  CI_PROJECT_ID: '42',
  CI_COMMIT_SHA: 'master-sha',
  NIGHTLY_RELEASE_TOKEN: 'never-print-this-token',
};

function response(status, body) {
  return { ok: status >= 200 && status < 300, status, text: async () => body == null ? '' : JSON.stringify(body) };
}

function gitState({ diffStatus = 1, ancestorStatus = 1, shallow = false, calls } = {}) {
  return (args, options = {}) => {
    calls?.push(args);
    if (!options.statusOnly && args[0] === 'rev-parse') {
      return args[1] === '--is-shallow-repository' ? String(shallow) : 'develop-sha';
    }
    if (!options.statusOnly) return '';
    return args[0] === 'diff' ? diffStatus : ancestorStatus;
  };
}

test('identical trees are a no-op without calling GitLab', async () => {
  let calls = 0;
  const result = await runMasterBackmerge({
    env,
    git: gitState({ diffStatus: 0 }),
    fetchImpl: async () => { calls += 1; },
  });
  assert.deepEqual(result, { action: 'noop' });
  assert.equal(calls, 0);
});

test('a master commit already contained by develop is a no-op', async () => {
  let calls = 0;
  const result = await runMasterBackmerge({
    env,
    git: gitState({ diffStatus: 1, ancestorStatus: 0 }),
    fetchImpl: async () => { calls += 1; },
  });
  assert.deepEqual(result, { action: 'noop' });
  assert.equal(calls, 0);
});

test('unshallows CI history before checking whether develop contains master', async () => {
  const gitCalls = [];
  const result = await runMasterBackmerge({
    env,
    git: gitState({ ancestorStatus: 0, shallow: true, calls: gitCalls }),
    fetchImpl: async () => { throw new Error('GitLab should not be called'); },
    log: () => {},
  });
  assert.deepEqual(result, { action: 'noop' });
  assert.deepEqual(gitCalls[1], ['fetch', '--quiet', '--no-tags', '--unshallow', 'origin', 'master', 'develop']);
});

test('creates a master-to-develop MR and enables SHA-pinned auto-merge', async () => {
  const calls = [];
  const replies = [
    response(200, []),
    response(201, { iid: 31, sha: 'master-sha' }),
    response(200, { iid: 31, sha: 'master-sha', head_pipeline: null }),
    response(201, { id: 9101, status: 'pending' }),
    response(200, { iid: 31 }),
  ];
  const result = await runMasterBackmerge({
    env,
    git: gitState(),
    fetchImpl: async (url, options) => { calls.push({ url, options }); return replies.shift(); },
    log: () => {},
  });
  assert.deepEqual(result, { action: 'auto-merge', iid: 31 });
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    source_branch: 'master',
    target_branch: 'develop',
    title: 'chore: backmerge deployed master into develop',
    description: 'master 운영 배포가 성공한 뒤 생성된 자동 역반영 MR입니다. 변경 영향 테스트가 성공할 때만 develop에 병합됩니다.',
    remove_source_branch: false,
  });
  assert.match(calls[3].url, /merge_requests\/31\/pipelines$/);
  assert.deepEqual(JSON.parse(calls[4].options.body), {
    merge_when_pipeline_succeeds: true,
    sha: 'master-sha',
    should_remove_source_branch: false,
  });
});

test('reuses an open MR and replaces a failed pipeline', async () => {
  const calls = [];
  const replies = [
    response(200, [{ iid: 32, sha: 'master-sha' }]),
    response(200, { iid: 32, sha: 'master-sha', head_pipeline: { status: 'failed' } }),
    response(201, { id: 9102, status: 'pending' }),
    response(200, { iid: 32 }),
  ];
  await runMasterBackmerge({
    env,
    git: gitState(),
    fetchImpl: async (url, options) => { calls.push({ url, options }); return replies.shift(); },
    log: () => {},
  });
  assert.match(calls[2].url, /merge_requests\/32\/pipelines$/);
});

test('continues when GitLab already started the merge-request pipeline', async () => {
  const calls = [];
  const replies = [
    response(200, []),
    response(201, { iid: 33, sha: 'master-sha' }),
    response(200, { iid: 33, sha: 'master-sha', head_pipeline: null }),
    response(405, { message: 'Method Not Allowed' }),
    response(200, { iid: 33 }),
  ];
  const result = await runMasterBackmerge({
    env,
    git: gitState(),
    fetchImpl: async (url, options) => { calls.push({ url, options }); return replies.shift(); },
    log: () => {},
  });
  assert.deepEqual(result, { action: 'auto-merge', iid: 33 });
  assert.match(calls[3].url, /merge_requests\/33\/pipelines$/);
  assert.match(calls[4].url, /merge_requests\/33\/merge$/);
});

test('retries auto-merge while a new merge request is still being prepared', async () => {
  const calls = [];
  const replies = [
    response(200, []),
    response(201, { iid: 34, sha: 'master-sha' }),
    response(200, { iid: 34, sha: 'master-sha', head_pipeline: { status: 'pending' } }),
    response(405, { message: 'Method Not Allowed' }),
    response(200, { iid: 34, sha: 'master-sha', detailed_merge_status: 'ci_still_running' }),
    response(200, { iid: 34 }),
  ];
  let sleeps = 0;
  const result = await runMasterBackmerge({
    env,
    git: gitState(),
    fetchImpl: async (url, options) => { calls.push({ url, options }); return replies.shift(); },
    log: () => {},
    sleep: async () => { sleeps += 1; },
  });
  assert.deepEqual(result, { action: 'auto-merge', iid: 34 });
  assert.equal(sleeps, 1);
  assert.match(calls[3].url, /merge_requests\/34\/merge$/);
  assert.match(calls[4].url, /merge_requests\/34$/);
  assert.match(calls[5].url, /merge_requests\/34\/merge$/);
});

test('waits for the backmerge before allowing nightly promotion to continue', async () => {
  const replies = [
    response(200, [{ id: 5001, status: 'success' }]),
    response(200, []),
    response(201, { iid: 35, sha: 'master-sha' }),
    response(200, { iid: 35, sha: 'master-sha', head_pipeline: null }),
    response(201, { id: 9103, status: 'pending' }),
    response(200, { iid: 35 }),
    response(200, { iid: 35, state: 'merged', merged_at: '2026-11-10T16:02:00Z' }),
  ];
  const result = await runMasterBackmerge({
    env,
    git: gitState(),
    fetchImpl: async () => replies.shift(),
    log: () => {},
    sleep: async () => {},
    waitForMerge: true,
    requireSuccessfulMasterPipeline: true,
  });
  assert.deepEqual(result, { action: 'merged', iid: 35 });
});

test('blocks backmerge when the current master push did not deploy successfully', async () => {
  await assert.rejects(
    runMasterBackmerge({
      env,
      git: gitState(),
      fetchImpl: async () => response(200, [{ id: 5002, status: 'failed' }]),
      log: () => {},
      requireSuccessfulMasterPipeline: true,
    }),
    /master pipeline.*failed.*promotion was blocked/,
  );
});

test('blocks nightly promotion when the backmerge pipeline fails', async () => {
  const replies = [
    response(200, [{ iid: 36, sha: 'master-sha' }]),
    response(200, { iid: 36, sha: 'master-sha', head_pipeline: { id: 9104, status: 'running' } }),
    response(200, { iid: 36 }),
    response(200, { iid: 36, head_pipeline: { id: 9104, status: 'failed' } }),
    response(200, [{ name: 'backend-test', status: 'failed', failure_reason: 'script_failure' }]),
  ];
  await assert.rejects(
    runMasterBackmerge({
      env,
      git: gitState(),
      fetchImpl: async () => replies.shift(),
      log: () => {},
      sleep: async () => {},
      waitForMerge: true,
    }),
    /backend-test \(script_failure\).*promotion was blocked/,
  );
});

test('blocks nightly promotion when the backmerge does not finish in time', async () => {
  const replies = [
    response(200, [{ iid: 37, sha: 'master-sha' }]),
    response(200, { iid: 37, sha: 'master-sha', head_pipeline: { id: 9105, status: 'running' } }),
    response(200, { iid: 37 }),
    response(200, { iid: 37, head_pipeline: { id: 9105, status: 'running' } }),
  ];
  await assert.rejects(
    runMasterBackmerge({
      env,
      git: gitState(),
      fetchImpl: async () => replies.shift(),
      log: () => {},
      sleep: async () => {},
      waitForMerge: true,
      monitorAttempts: 1,
    }),
    /did not merge.*promotion was blocked/,
  );
});

test('errors never include the release token', async () => {
  await assert.rejects(
    runMasterBackmerge({
      env,
      git: gitState(),
      fetchImpl: async () => response(403, { message: 'forbidden' }),
      log: () => {},
    }),
    (error) => !error.message.includes(env.NIGHTLY_RELEASE_TOKEN) && /403/.test(error.message),
  );
});
