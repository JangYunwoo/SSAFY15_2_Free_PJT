import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(frontendRoot, '..');
const normalize = (path) => path.split(sep).join('/').replace(/^\.\//, '');
const repoPath = (path) => normalize(relative(repoRoot, path));

export function testFiles(suite = 'all') {
  const files = readdirSync(resolve(frontendRoot, 'tests'))
    .filter((name) => name.endsWith('.test.js'))
    .filter((name) => suite === 'all' || (suite === 'battle') === name.startsWith('battle-'))
    .map((name) => resolve(frontendRoot, 'tests', name));
  if (!files.length) throw new Error(`No tests found for suite: ${suite}`);
  return files;
}

function git(args) {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export function changedFiles(env = process.env, runGit = git) {
  const changed = new Set();
  const base = env.TEST_BASE_SHA || env.CI_MERGE_REQUEST_DIFF_BASE_SHA;
  try {
    const diffBase = base || runGit(['merge-base', 'HEAD', 'origin/main'])[0];
    if (!diffBase) return null;
    for (const path of runGit(['diff', '--name-only', '--diff-filter=ACMRT', `${diffBase}..HEAD`])) changed.add(normalize(path));
  } catch {
    return null; // shallow checkout or missing base: fail safe by running the whole requested suite
  }
  if (!env.CI) {
    for (const path of runGit(['diff', '--name-only', '--diff-filter=ACMRT'])) changed.add(normalize(path));
    for (const path of runGit(['ls-files', '--others', '--exclude-standard'])) changed.add(normalize(path));
  }
  return [...changed];
}

function resolveLocal(from, specifier) {
  if (!specifier.startsWith('.')) return null;
  const base = resolve(dirname(from), specifier);
  for (const path of [base, `${base}.js`, `${base}.mjs`, `${base}.json`, resolve(base, 'index.js')]) {
    if (existsSync(path)) return path;
  }
  return null;
}

export function localDependencies(entry, seen = new Set()) {
  const path = resolve(entry);
  if (seen.has(path) || !existsSync(path)) return seen;
  seen.add(path);
  if (!['.js', '.mjs'].includes(extname(path))) return seen;
  const source = readFileSync(path, 'utf8');
  const quotedRelative = /["'](\.\.?\/[^"']+)["']/g;
  for (const match of source.matchAll(quotedRelative)) {
    const dependency = resolveLocal(path, match[1]);
    if (dependency) localDependencies(dependency, seen);
  }
  return seen;
}

export function relatedTests(changed, suite = 'all') {
  const candidates = testFiles(suite);
  if (changed === null) return candidates;
  const paths = new Set(changed.map(normalize));
  if (!paths.size) return [];
  const globalInputs = ['frontend/package.json', 'frontend/package-lock.json'];
  if ([...paths].some((path) => globalInputs.includes(path))) return candidates;

  const selected = candidates.filter((test) => {
    if (paths.has(repoPath(test))) return true;
    return [...localDependencies(test)].some((dependency) => paths.has(repoPath(dependency)));
  });
  return selected;
}

// Counts executed test cases in node's JUnit report; null when the file is missing or unreadable.
export function junitTestCount(path) {
  if (!existsSync(path)) return null;
  const xml = readFileSync(path, 'utf8');
  if (!xml.includes('<testsuites')) return null;
  return (xml.match(/<testcase\b/g) || []).length;
}

// ci-report/frontend.json records what was selected, why, and what really ran (for the MR report job).
function writeReport(reportDir, report) {
  try {
    mkdirSync(reportDir, { recursive: true });
    writeFileSync(resolve(reportDir, 'frontend.json'), `${JSON.stringify(report)}\n`);
  } catch (error) {
    console.warn(`Could not write frontend test report: ${error.message}`);
  }
}

export function run(mode = 'all', suite = 'all', env = process.env, spawn = spawnSync) {
  const started = Date.now();
  const changed = mode === 'related' ? changedFiles(env) : null;
  const files = mode === 'related' ? relatedTests(changed, suite) : testFiles(suite);
  const reportDir = env.CI_REPORT_DIR || resolve(repoRoot, 'ci-report');
  const junitPath = resolve(reportDir, 'frontend-junit.xml');
  const report = (reason, executed) => writeReport(reportDir, {
    mode, suite, selected: files.length, reason, executed, seconds: Math.round((Date.now() - started) / 1000),
  });
  if (!files.length) {
    console.log(`No ${suite} tests are affected.`);
    report(changed && changed.length ? 'no frontend test imports the changed files' : 'no changed files', 0);
    return 0;
  }
  console.log(`Running ${files.length} ${suite} test files (${mode}).`);
  const concurrency = env.TEST_CONCURRENCY || '2';
  const timeout = env.TEST_TIMEOUT_MS || '60000';
  mkdirSync(reportDir, { recursive: true });
  rmSync(junitPath, { force: true });
  const result = spawn(process.execPath, [
    '--test', `--test-concurrency=${concurrency}`, `--test-timeout=${timeout}`,
    '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=junit', `--test-reporter-destination=${junitPath}`,
    ...files,
  ], {
    cwd: frontendRoot,
    env,
    stdio: 'inherit',
  });
  const status = result.status ?? 1;
  const executed = junitTestCount(junitPath);
  if (status === 0 && !executed) {
    console.error(`Selected ${files.length} ${suite} test files but ${executed === null ? 'no readable JUnit report was written' : '0 tests were executed'}.`);
    report('selected but 0 executed', executed ?? 0);
    return 1;
  }
  report(status === 0 ? `${mode} selection` : 'test run failed', executed ?? 0);
  return status;
}

const direct = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (direct) process.exitCode = run(process.argv[2] || 'all', process.argv[3] || 'all');
