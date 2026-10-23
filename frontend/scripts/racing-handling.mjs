// 레이싱 리그 2a 스모크 — 티어 차 주행 수치 (tests/racing/handling.ts): node scripts/racing-handling.mjs
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'racing-handling-'));
const out = join(dir, 'handling.mjs');
try {
  await build({
    entryPoints: [join(root, 'tests/racing/handling.ts')],
    bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning',
    alias: { racing: join(root, 'src/racing') },
    nodePaths: [join(root, 'node_modules')],
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  const run = spawnSync(process.execPath, [out], { stdio: 'inherit', cwd: root });
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
