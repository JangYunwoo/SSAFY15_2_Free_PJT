import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

export function localDependencies(entry, seen = new Set(), dependencyCache = new Map()) {
  const path = resolve(entry);
  if (seen.has(path)) return seen;
  if (!dependencyCache.has(path)) {
    if (!existsSync(path)) return seen;
    const dependencies = [];
    dependencyCache.set(path, dependencies);
    if (['.js', '.mjs'].includes(extname(path))) {
      const source = readFileSync(path, 'utf8');
      const quotedRelative = /["'](\.\.?\/[^"']+)["']/g;
      for (const match of source.matchAll(quotedRelative)) {
        const dependency = resolveLocal(path, match[1]);
        if (dependency) dependencies.push(dependency);
      }
    }
  }
  seen.add(path);
  for (const dependency of dependencyCache.get(path)) localDependencies(dependency, seen, dependencyCache);
  return seen;
}

// Changes that can affect every test or the build itself select the whole requested suite:
// dependencies, the Vite build entry/config, and this selector.
export function isGlobalInput(path) {
  return ['frontend/package.json', 'frontend/package-lock.json', 'frontend/index.html', 'frontend/scripts/run-tests.mjs'].includes(path)
    || /^frontend\/vite\.config\.[cm]?[jt]s$/.test(path);
}

// Paths a test reads through assembled paths the import scan cannot follow, declared as
//   // @covers shared/racing-tracks/      (a trailing "/" covers everything below that folder)
export function declaredCoverage(test) {
  const source = readFileSync(test, 'utf8');
  return [...source.matchAll(/^\s*\/\/\s*@covers\s+(\S+)/gm)].map((match) => normalize(match[1]));
}

const covers = (cover, path) => (cover.endsWith('/') ? path.startsWith(cover) : path === cover);

export function relatedTests(changed, suite = 'all') {
  const candidates = testFiles(suite);
  if (changed === null) return candidates;
  const paths = new Set(changed.map(normalize));
  if (!paths.size) return [];
  if ([...paths].some(isGlobalInput)) return candidates;

  const dependencyCache = new Map();
  const selected = candidates.filter((test) => {
    if (paths.has(repoPath(test))) return true;
    const own = repoPath(test);
    const reached = [...localDependencies(test, new Set(), dependencyCache)].map((dependency) => {
      const path = repoPath(dependency);
      if (!statSync(dependency).isDirectory()) return path;
      // A quoted relative folder (a test that lists a directory) covers every file below it,
      // except folders that hold the test itself (the repository or frontend root).
      return own.startsWith(`${path}/`) || !path ? null : `${path}/`;
    }).filter(Boolean);
    const coverage = [...reached, ...declaredCoverage(test)];
    return [...paths].some((path) => coverage.some((cover) => covers(cover, path)));
  });
  return selected;
}

// A frontend source change that no test imports still has to build (frontend-build job, 10번 E).
export function needsBuildOnly(changed, selected) {
  return Array.isArray(changed) && selected.length === 0 && changed.some((path) => normalize(path).startsWith('frontend/src/'));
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
  const buildOnly = needsBuildOnly(changed, files);
  const report = (reason, executed) => writeReport(reportDir, {
    mode, suite, selected: files.length, buildOnly, reason, executed, seconds: Math.round((Date.now() - started) / 1000),
  });
  if (!files.length) {
    console.log(`No ${suite} tests are affected.`);
    if (buildOnly) console.log('Frontend source changed without a test importing it: only the frontend build checks it.');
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
    ...files.map(path => relative(frontendRoot, path)),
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
