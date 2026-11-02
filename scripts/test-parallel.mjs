import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedFiles } from '../frontend/scripts/run-tests.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] || 'related';
if (!['related', 'full'].includes(mode)) throw new Error('Usage: node scripts/test-parallel.mjs [related|full]');

const changed = mode === 'full' ? null : changedFiles();
const touches = (prefixes) => changed === null || changed.some((path) => prefixes.some((prefix) => path === prefix || path.startsWith(prefix)));
const ciChanged = changed?.some((path) => path === '.gitlab-ci.yml' || path.startsWith('.gitlab/ci/'));
const runBackend = mode === 'full' || ciChanged || touches(['backend/', 'shared/', 'npc-relay/', 'ai-worker/']);
const runFrontend = mode === 'full' || ciChanged || touches(['frontend/', 'shared/', 'assets/']);

function command(name, executable, args, cwd) {
  console.log(`[${name}] ${executable} ${args.join(' ')}`);
  return new Promise((resolvePromise) => {
    const child = spawn(executable, args, { cwd, env: process.env, stdio: 'inherit', shell: false });
    child.on('error', (error) => { console.error(`[${name}] ${error.message}`); resolvePromise(1); });
    child.on('exit', (code) => resolvePromise(code ?? 1));
  });
}

const jobs = [];
if (runBackend) {
  const gradle = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
  jobs.push(command('backend', gradle, ['--build-cache', '--no-daemon', '--max-workers=2', 'test'], resolve(root, 'backend')));
} else console.log('[backend] no affected files; skipped');

if (runFrontend) {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  jobs.push(command('frontend', npm, ['run', mode === 'full' ? 'test' : 'test:related'], resolve(root, 'frontend')));
} else console.log('[frontend] no affected files; skipped');

const results = await Promise.all(jobs);
if (results.some((code) => code !== 0)) process.exitCode = 1;
