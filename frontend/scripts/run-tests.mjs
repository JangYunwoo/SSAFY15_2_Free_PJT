import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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

export function changedFiles(env = process.env) {
  const changed = new Set();
  const base = env.TEST_BASE_SHA || env.CI_MERGE_REQUEST_DIFF_BASE_SHA;
  try {
    const diffBase = base || git(['merge-base', 'HEAD', 'origin/main'])[0];
    for (const path of git(['diff', '--name-only', '--diff-filter=ACMRT', `${diffBase}...HEAD`])) changed.add(normalize(path));
  } catch {
    return null; // shallow checkout or missing base: fail safe by running the whole requested suite
  }
  if (!env.CI) {
    for (const path of git(['diff', '--name-only', '--diff-filter=ACMRT'])) changed.add(normalize(path));
    for (const path of git(['ls-files', '--others', '--exclude-standard'])) changed.add(normalize(path));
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
  const globalInputs = ['frontend/package.json', 'frontend/package-lock.json', 'frontend/scripts/run-tests.mjs', '.gitlab-ci.yml'];
  if ([...paths].some((path) => globalInputs.includes(path) || path.startsWith('shared/') || path.startsWith('assets/'))) return candidates;

  const selected = candidates.filter((test) => {
    if (paths.has(repoPath(test))) return true;
    return [...localDependencies(test)].some((dependency) => paths.has(repoPath(dependency)));
  });
  const battlePath = (path) => /(^|\/)battle(?:-|\/|[A-Z])/.test(path) || path.startsWith('frontend/src/game/minigames/battle');
  const relevantSourceChanged = [...paths].some((path) => {
    if (!path.startsWith('frontend/src/') && !path.startsWith('frontend/public/')) return false;
    if (suite === 'core' && battlePath(path)) return false;
    if (suite === 'battle' && !battlePath(path)) return false;
    return true;
  });
  return selected.length || !relevantSourceChanged ? selected : candidates;
}

export function run(mode = 'all', suite = 'all', env = process.env) {
  const files = mode === 'related' ? relatedTests(changedFiles(env), suite) : testFiles(suite);
  if (!files.length) {
    console.log(`No ${suite} tests are affected.`);
    return 0;
  }
  console.log(`Running ${files.length} ${suite} test files (${mode}).`);
  const concurrency = env.TEST_CONCURRENCY || '2';
  const timeout = env.TEST_TIMEOUT_MS || '60000';
  const result = spawnSync(process.execPath, ['--test', `--test-concurrency=${concurrency}`, `--test-timeout=${timeout}`, ...files], {
    cwd: frontendRoot,
    env,
    stdio: 'inherit',
  });
  return result.status ?? 1;
}

const direct = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (direct) process.exitCode = run(process.argv[2] || 'all', process.argv[3] || 'all');
