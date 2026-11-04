import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ACTIVE_PIPELINES = new Set(['created', 'preparing', 'pending', 'running', 'success']);

function required(env, key) {
  const value = env[key];
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
}

function defaultGit(args, { statusOnly = false } = {}) {
  if (statusOnly) return spawnSync('git', args, { stdio: 'ignore' }).status ?? 2;
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

export async function runMasterBackmerge({
  env = process.env,
  fetchImpl = globalThis.fetch,
  git = defaultGit,
  log = console.log,
  sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
} = {}) {
  const apiBase = required(env, 'CI_API_V4_URL');
  const projectId = required(env, 'CI_PROJECT_ID');
  const masterSha = required(env, 'CI_COMMIT_SHA');
  const token = required(env, 'NIGHTLY_RELEASE_TOKEN');

  const isShallow = git(['rev-parse', '--is-shallow-repository']) === 'true';
  if (isShallow) {
    git(['fetch', '--quiet', '--no-tags', '--unshallow', 'origin', 'master', 'develop']);
  } else {
    git(['fetch', '--quiet', '--no-tags', 'origin', 'develop']);
  }
  const developSha = git(['rev-parse', 'origin/develop']);
  const diffStatus = git(['diff', '--quiet', developSha, masterSha], { statusOnly: true });
  if (diffStatus === 0) {
    log('Master backmerge: develop and master have identical content; nothing to sync.');
    return { action: 'noop' };
  }
  if (diffStatus !== 1) throw new Error(`Unable to compare develop and master trees (git exit ${diffStatus}).`);

  const ancestorStatus = git(['merge-base', '--is-ancestor', masterSha, developSha], { statusOnly: true });
  if (ancestorStatus === 0) {
    log('Master backmerge: develop already contains this master commit.');
    return { action: 'noop' };
  }
  if (ancestorStatus !== 1) throw new Error(`Unable to inspect master/develop ancestry (git exit ${ancestorStatus}).`);

  const request = async (path, { method = 'GET', body } = {}) => {
    const response = await fetchImpl(`${apiBase}/projects/${encodeURIComponent(projectId)}${path}`, {
      method,
      headers: {
        'PRIVATE-TOKEN': token,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    if (!response.ok) {
      const error = new Error(`GitLab API ${method} ${path} failed (${response.status}): ${text.slice(0, 300)}`);
      error.status = response.status;
      throw error;
    }
    return text ? JSON.parse(text) : null;
  };

  const query = new URLSearchParams({
    state: 'opened',
    source_branch: 'master',
    target_branch: 'develop',
    per_page: '20',
  });
  const opened = await request(`/merge_requests?${query}`);
  let mr = opened[0];
  if (!mr) {
    mr = await request('/merge_requests', {
      method: 'POST',
      body: {
        source_branch: 'master',
        target_branch: 'develop',
        title: 'chore: backmerge deployed master into develop',
        description: 'master 운영 배포가 성공한 뒤 생성된 자동 역반영 MR입니다. 변경 영향 테스트가 성공할 때만 develop에 병합됩니다.',
        remove_source_branch: false,
      },
    });
    log(`Master backmerge: created MR !${mr.iid}.`);
  } else {
    log(`Master backmerge: reusing open MR !${mr.iid}.`);
  }

  mr = await request(`/merge_requests/${mr.iid}`);
  const pipelineStatus = mr.head_pipeline?.status;
  if (!ACTIVE_PIPELINES.has(pipelineStatus)) {
    try {
      const pipeline = await request(`/merge_requests/${mr.iid}/pipelines`, { method: 'POST' });
      log(`Master backmerge: started affected-test pipeline ${pipeline.id}.`);
    } catch (error) {
      if (error.status !== 405) throw error;
      log('Master backmerge: GitLab already started the merge-request pipeline.');
    }
  }

  for (let attempt = 1; attempt <= 10; attempt += 1) {
    try {
      await request(`/merge_requests/${mr.iid}/merge`, {
        method: 'PUT',
        body: {
          merge_when_pipeline_succeeds: true,
          sha: mr.sha,
          should_remove_source_branch: false,
        },
      });
      break;
    } catch (error) {
      if (error.status !== 405 || attempt === 10) throw error;
      log(`Master backmerge: MR !${mr.iid} is still being prepared; retrying auto-merge.`);
      await sleep(1_000);
      mr = await request(`/merge_requests/${mr.iid}`);
      if (mr.has_conflicts || mr.detailed_merge_status === 'conflict') {
        throw new Error(`Master backmerge: MR !${mr.iid} has conflicts and requires manual resolution.`);
      }
    }
  }
  log(`Master backmerge: MR !${mr.iid} will merge after pipeline success.`);
  return { action: 'auto-merge', iid: mr.iid };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  runMasterBackmerge().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
