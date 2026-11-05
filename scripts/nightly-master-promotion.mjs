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

export async function runNightlyPromotion({
  env = process.env,
  fetchImpl = globalThis.fetch,
  git = defaultGit,
  log = console.log,
  sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  preparationAttempts = 60,
} = {}) {
  const apiBase = required(env, 'CI_API_V4_URL');
  const projectId = required(env, 'CI_PROJECT_ID');
  const developSha = required(env, 'CI_COMMIT_SHA');
  const token = required(env, 'NIGHTLY_RELEASE_TOKEN');

  git(['fetch', '--quiet', '--no-tags', 'origin', 'master']);
  const masterSha = git(['rev-parse', 'FETCH_HEAD']);
  const diffStatus = git(['diff', '--quiet', masterSha, developSha], { statusOnly: true });
  if (diffStatus === 0) {
    log('Nightly promotion: develop and master have identical content; nothing to release.');
    return { action: 'noop' };
  }
  if (diffStatus !== 1) throw new Error(`Unable to compare develop and master trees (git exit ${diffStatus}).`);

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
    if (!response.ok) throw new Error(`GitLab API ${method} ${path} failed (${response.status}): ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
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
        description: '매일 01:00(Asia/Seoul) 예약 릴리스입니다. 변경 영향 테스트와 필수 빌드가 성공할 때만 자동 병합·배포됩니다. 전체 검증이 필요하면 full-tests 라벨을 수동으로 추가합니다.',
        remove_source_branch: false,
      },
    });
    log(`Nightly promotion: created MR !${mr.iid}.`);
  } else {
    log(`Nightly promotion: reusing open MR !${mr.iid}.`);
  }

  for (let attempt = 1; attempt <= preparationAttempts; attempt += 1) {
    mr = await request(`/merge_requests/${mr.iid}`);
    if (mr.prepared_at) break;
    if (attempt === preparationAttempts) {
      throw new Error(`Nightly promotion: MR !${mr.iid} was not prepared after ${preparationAttempts} attempts.`);
    }
    log(`Nightly promotion: waiting for MR !${mr.iid} preparation (${attempt}/${preparationAttempts}).`);
    await sleep(1000);
  }

  const pipelineStatus = mr.head_pipeline?.status;
  if (!ACTIVE_PIPELINES.has(pipelineStatus)) {
    const pipeline = await request(`/merge_requests/${mr.iid}/pipelines`, { method: 'POST' });
    log(`Nightly promotion: started affected-test pipeline ${pipeline.id}.`);
  }

  await request(`/merge_requests/${mr.iid}/merge`, {
    method: 'PUT',
    body: {
      merge_when_pipeline_succeeds: true,
      sha: mr.sha,
      should_remove_source_branch: false,
    },
  });
  log(`Nightly promotion: MR !${mr.iid} will merge after pipeline success.`);
  return { action: 'auto-merge', iid: mr.iid };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  runNightlyPromotion().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
