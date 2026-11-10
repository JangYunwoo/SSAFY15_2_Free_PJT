import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { runMasterBackmerge } from './master-develop-backmerge.mjs';

const ACTIVE_PIPELINES = new Set(['created', 'preparing', 'pending', 'running', 'waiting_for_resource', 'success']);
const FAILED_PIPELINES = new Set(['failed', 'canceled', 'skipped', 'manual']);
const TRANSIENT_API_STATUSES = new Set([429, 500, 502, 503, 504]);
const UNREADY_MERGE_STATUSES = new Set(['checking', 'unchecked', 'preparing']);

function required(env, key) {
  const value = env[key];
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
}

function defaultGit(args, { statusOnly = false } = {}) {
  if (statusOnly) return spawnSync('git', args, { stdio: 'ignore' }).status ?? 2;
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

function apiError(method, path, response, body) {
  const error = new Error(`GitLab API ${method} ${path} failed (${response.status}): ${body.slice(0, 300)}`);
  error.status = response.status;
  return error;
}

function assertMergeable(mr, expectedSha) {
  if (mr.has_conflicts || mr.detailed_merge_status === 'conflict') {
    throw new Error(`Nightly promotion: MR !${mr.iid} has a develop/master conflict. Sync master into develop and resolve it before retrying.`);
  }
  if (mr.sha !== expectedSha) {
    throw new Error(`Nightly promotion: MR !${mr.iid} still points to ${mr.sha || 'no SHA'}, expected ${expectedSha}.`);
  }
}

export async function runNightlyPromotion({
  env = process.env,
  fetchImpl = globalThis.fetch,
  git = defaultGit,
  log = console.log,
  sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  preparationAttempts = 60,
  pipelineStartAttempts = 10,
  autoMergeAttempts = 10,
  monitorAttempts = 330,
  pipelineRetryLimit = 1,
  pollIntervalMs = 10000,
  apiRetryAttempts = 4,
  backmerge = runMasterBackmerge,
} = {}) {
  const apiBase = required(env, 'CI_API_V4_URL');
  const projectId = required(env, 'CI_PROJECT_ID');
  required(env, 'CI_COMMIT_SHA');
  const token = required(env, 'NIGHTLY_RELEASE_TOKEN');

  git(['fetch', '--quiet', '--no-tags', 'origin', 'master', 'develop']);
  const masterSha = git(['rev-parse', 'origin/master']);
  await backmerge({
    env: { ...env, CI_COMMIT_SHA: masterSha },
    fetchImpl,
    git,
    log,
    sleep,
    waitForMerge: true,
    requireSuccessfulMasterPipeline: true,
    monitorAttempts,
    pollIntervalMs,
  });

  git(['fetch', '--quiet', '--no-tags', 'origin', 'develop']);
  const developSha = git(['rev-parse', 'origin/develop']);
  const diffStatus = git(['diff', '--quiet', masterSha, developSha], { statusOnly: true });
  if (diffStatus === 0) {
    log('Nightly promotion: develop and master have identical content; nothing to release.');
    return { action: 'noop' };
  }
  if (diffStatus !== 1) throw new Error(`Unable to compare develop and master trees (git exit ${diffStatus}).`);

  const request = async (path, { method = 'GET', body } = {}) => {
    for (let attempt = 1; attempt <= apiRetryAttempts; attempt += 1) {
      const response = await fetchImpl(`${apiBase}/projects/${encodeURIComponent(projectId)}${path}`, {
        method,
        headers: {
          'PRIVATE-TOKEN': token,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const responseBody = await response.text();
      if (response.ok) return responseBody ? JSON.parse(responseBody) : null;

      const retryable = method !== 'POST'
        && TRANSIENT_API_STATUSES.has(response.status)
        && attempt < apiRetryAttempts;
      if (!retryable) throw apiError(method, path, response, responseBody);
      const delay = Math.min(1000 * (2 ** (attempt - 1)), 5000);
      log(`Nightly promotion: GitLab API ${response.status}; retrying ${method} ${path} (${attempt}/${apiRetryAttempts}).`);
      await sleep(delay);
    }
    throw new Error(`Nightly promotion: exhausted GitLab API retries for ${method} ${path}.`);
  };

  const getMr = (iid) => request(`/merge_requests/${iid}`);

  const waitForReadyMr = async (iid) => {
    let current;
    for (let attempt = 1; attempt <= preparationAttempts; attempt += 1) {
      current = await getMr(iid);
      if (current.has_conflicts || current.detailed_merge_status === 'conflict') {
        assertMergeable(current, developSha);
      }
      const shaReady = current.sha === developSha;
      const mergeStatusReady = !UNREADY_MERGE_STATUSES.has(current.detailed_merge_status);
      if (current.prepared_at && shaReady && mergeStatusReady) return current;
      if (attempt === preparationAttempts) {
        throw new Error(`Nightly promotion: MR !${iid} was not ready for ${developSha} after ${preparationAttempts} attempts.`);
      }
      log(`Nightly promotion: waiting for MR !${iid} metadata/SHA refresh (${attempt}/${preparationAttempts}).`);
      await sleep(1000);
    }
    return current;
  };

  const query = new URLSearchParams({
    state: 'opened',
    source_branch: 'develop',
    target_branch: 'master',
    per_page: '20',
  });
  const opened = await request(`/merge_requests?${query}`);
  let mr = opened[0];
  if (!mr) {
    mr = await request('/merge_requests', {
      method: 'POST',
      body: {
        source_branch: 'develop',
        target_branch: 'master',
        title: `release: nightly develop to master (${new Date().toISOString().slice(0, 10)})`,
        description: '매일 01:00(Asia/Seoul) 예약 릴리스입니다. 변경 영향 테스트와 필수 빌드가 성공한 뒤에만 자동 병합·배포합니다.',
        remove_source_branch: false,
      },
    });
    log(`Nightly promotion: created MR !${mr.iid}.`);
  } else {
    log(`Nightly promotion: reusing open MR !${mr.iid}.`);
  }

  mr = await waitForReadyMr(mr.iid);

  const startPipeline = async (currentMr, { force = false } = {}) => {
    if (!force && ACTIVE_PIPELINES.has(currentMr.head_pipeline?.status)) return currentMr.head_pipeline;
    try {
      const pipeline = await request(`/merge_requests/${currentMr.iid}/pipelines`, { method: 'POST' });
      log(`Nightly promotion: started affected-test pipeline ${pipeline.id}.`);
      return pipeline;
    } catch (error) {
      if (error.status !== 405) throw error;
      log(`Nightly promotion: pipeline creation is already in progress for MR !${currentMr.iid}; waiting for GitLab metadata.`);
      for (let attempt = 1; attempt <= pipelineStartAttempts; attempt += 1) {
        await sleep(1000);
        const refreshed = await getMr(currentMr.iid);
        assertMergeable(refreshed, developSha);
        if (ACTIVE_PIPELINES.has(refreshed.head_pipeline?.status)) return refreshed.head_pipeline;
      }
      throw new Error(`Nightly promotion: GitLab returned 405 but no active pipeline appeared for MR !${currentMr.iid}.`);
    }
  };

  const enableAutoMerge = async (currentMr) => {
    let refreshed = currentMr;
    for (let attempt = 1; attempt <= autoMergeAttempts; attempt += 1) {
      assertMergeable(refreshed, developSha);
      try {
        await request(`/merge_requests/${refreshed.iid}/merge`, {
          method: 'PUT',
          body: {
            merge_when_pipeline_succeeds: true,
            sha: developSha,
            should_remove_source_branch: false,
          },
        });
        log(`Nightly promotion: MR !${refreshed.iid} will merge after pipeline success.`);
        return;
      } catch (error) {
        if (error.status !== 405 || attempt === autoMergeAttempts) throw error;
        log(`Nightly promotion: merge status is still updating; retrying MR !${refreshed.iid} (${attempt}/${autoMergeAttempts}).`);
        await sleep(1000);
        refreshed = await getMr(refreshed.iid);
      }
    }
  };

  await startPipeline(mr);
  await enableAutoMerge(mr);

  let pipelineRetries = 0;
  for (let attempt = 1; attempt <= monitorAttempts; attempt += 1) {
    await sleep(pollIntervalMs);
    mr = await getMr(mr.iid);
    if (mr.state === 'merged' || mr.merged_at) {
      log(`Nightly promotion: MR !${mr.iid} merged successfully.`);
      return { action: 'merged', iid: mr.iid };
    }

    const pipeline = mr.head_pipeline;
    if (!FAILED_PIPELINES.has(pipeline?.status)) continue;

    const failedJobs = pipeline.id
      ? await request(`/pipelines/${pipeline.id}/jobs?scope%5B%5D=failed&per_page=100`)
      : [];
    const summary = failedJobs.length
      ? failedJobs.map((job) => `${job.name} (${job.failure_reason || job.status})`).join(', ')
      : `pipeline ${pipeline?.id || 'unknown'} (${pipeline?.status || 'unknown'})`;
    log(`Nightly promotion: detected failed checks: ${summary}.`);

    if (pipelineRetries >= pipelineRetryLimit) {
      throw new Error(`Nightly promotion: MR !${mr.iid} pipeline failed after ${pipelineRetries + 1} attempt(s): ${summary}.`);
    }
    pipelineRetries += 1;
    log(`Nightly promotion: retrying the MR pipeline immediately (${pipelineRetries}/${pipelineRetryLimit}).`);
    await startPipeline(mr, { force: true });
    mr = await waitForReadyMr(mr.iid);
    await enableAutoMerge(mr);
  }

  log(`Nightly promotion: monitoring window ended for MR !${mr.iid}; auto-merge remains enabled.`);
  return { action: 'auto-merge', iid: mr.iid };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  runNightlyPromotion().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
