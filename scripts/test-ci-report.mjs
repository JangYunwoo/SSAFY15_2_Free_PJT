// Self-test for scripts/ci-report.mjs (10번 I-1): fixed job reports → expected summary.md lines.
//   node --test scripts/test-ci-report.mjs
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { clean, collect, main, render } from './ci-report.mjs';

const work = mkdtempSync(join(tmpdir(), 'ci-report-'));
after(() => rmSync(work, { recursive: true, force: true }));

function job(dir, slug, meta, files = {}) {
  const folder = join(dir, 'jobs', slug);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'job.json'), JSON.stringify(meta));
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(folder, name), typeof body === 'string' ? body : JSON.stringify(body));
  }
}

function fixture(name) {
  const dir = join(work, name);
  job(dir, 'backend-test-1-2', { job: 'backend-test 1/2', status: 'success' }, {
    'backend.json': { plan: 'tests', shard: '1/2', patterns: ['com.ssafy.seoulisland.survival.*', 'com.ssafy.seoulisland.AuthTest'], deferredPostgres: [], reason: 'changed files map to selected tests', executed: 42, skipped: 1, failed: 0, seconds: 300 },
    'backend-plan.txt': 'noise line\nbackend-test-plan: full (build dependencies: backend/build.gradle)\n',
  });
  job(dir, 'backend-test-2-2', { job: 'backend-test 2/2', status: 'success' });
  job(dir, 'frontend-test', { job: 'frontend-test', status: 'failed' }, {
    'frontend.json': { mode: 'related', suite: 'all', selected: 3, buildOnly: false, reason: 'test run failed', executed: 17, seconds: 61 },
  });
  job(dir, 'frontend-build', { job: 'frontend-build', status: 'success' }, {
    'frontend-build.json': { job: 'frontend-build', result: 'passed', seconds: 90 },
  });
  job(dir, 'migration-guard', { job: 'migration-guard', status: 'success' }, {
    'migration.json': { base: 'abc', main: 'def', added: ['backend/src/main/resources/db/migration/V20261102010203__x.sql'], changed: [], violations: [], contractWarnings: ['V20261102010203__x.sql:2:ALTER TABLE a DROP COLUMN b'] },
  });
  // Values the report must never carry: unknown fields, env-like data, markdown breakers.
  job(dir, 'python-test', { job: 'python-test', status: 'success' }, {
    'python.json': { reason: 'ok | injected `code`\nnext', token: 'glpat-SECRET', env: { CI_JOB_TOKEN: 'secret' }, executed: 3 },
  });
  return dir;
}

test('summary lists every job with plan, reason, counts and seconds', () => {
  const markdown = render(collect(fixture('basic')), { changed: 7 });
  assert.match(markdown, /^# CI 선택 보고/);
  assert.match(markdown, /- 바뀐 파일: 7개/);
  assert.match(markdown, /- 보고한 잡: 6개/);
  assert.match(markdown, /\| backend-test 1\/2 \| 성공 \| backend \| `tests` \(shard 1\/2\) \| changed files map to selected tests \| 실행 42 · 실패 0 · 건너뜀 1 \| 300 \|/);
  assert.match(markdown, /\| frontend-test \| 실패 \| frontend \| `related` all \| test run failed \| 실행 17 · 고른 파일 3 \| 61 \|/);
  assert.match(markdown, /\| frontend-build \| 성공 \| frontend-build \| passed \|/);
  assert.match(markdown, /\| migration-guard \| 성공 \| migration \| 새 파일 1 · 위반 0 · 경고 1 \|/);
  assert.match(markdown, /backend-test 1\/2 · backend · patterns: `com\.ssafy\.seoulisland\.survival\.\*`, `com\.ssafy\.seoulisland\.AuthTest`/);
  assert.match(markdown, /backend-test 1\/2 · 선택 이유: backend-test-plan: full \(build dependencies: backend\/build\.gradle\)/);
  assert.doesNotMatch(markdown, /noise line/);
});

test('a successful job without a report is shown as a pass-cache skip', () => {
  const markdown = render(collect(fixture('cache')));
  assert.match(markdown, /\| backend-test 2\/2 \| 성공 \| - \| - \| 보고 없음 — 통과 캐시로 건너뜀/);
});

test('only whitelisted fields reach the report; table breakers are cleaned', () => {
  const markdown = render(collect(fixture('hygiene')));
  assert.doesNotMatch(markdown, /glpat|SECRET|CI_JOB_TOKEN|secret/);
  assert.match(markdown, /\| python-test \| 성공 \| python \| - \| ok injected code next \| 실행 3 \| - \|/);
  assert.equal(clean('a'.repeat(300)).length, 201);
});

test('no job reports gives a short note', () => {
  const dir = join(work, 'empty');
  mkdirSync(dir, { recursive: true });
  const markdown = render(collect(dir), { changed: 1 });
  assert.match(markdown, /잡 보고가 없다/);
});

test('main writes summary.md into the report directory', () => {
  const dir = fixture('main');
  const write = process.stdout.write;
  process.stdout.write = () => true;
  try {
    assert.equal(main([dir, '--changed', '4']), 0);
  } finally {
    process.stdout.write = write;
  }
  const summary = readFileSync(join(dir, 'summary.md'), 'utf8');
  assert.match(summary, /- 바뀐 파일: 4개/);
  assert.match(summary, /\| frontend-build \|/);
});
