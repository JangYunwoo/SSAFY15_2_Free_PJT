// 1025 #4 AI 주행 자연스러움 측정 (tests/racing/aiNatural.ts): RUNS=silver:seoul-namsan,diamond:monza CARS=8 LAPS=2 node scripts/racing-ai-natural.mjs
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'racing-ai-natural-'));
const out = join(dir, 'ai-natural.mjs');
try {
  await build({
    entryPoints: [join(root, 'tests/racing/aiNatural.ts')],
    bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning',
    alias: { racing: join(root, 'src/racing') },
    nodePaths: [join(root, 'node_modules')],
    define: {
      DATA_DIR: JSON.stringify(join(root, 'src/racing/world/tracks/data').replaceAll('\\', '/')),
      POOL_DIR: JSON.stringify(join(root, '../shared/racing-seed-pool').replaceAll('\\', '/')),
      TRACKS_DIR: JSON.stringify(join(root, '../shared/racing-tracks').replaceAll('\\', '/')),
    },
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  const run = spawnSync(process.execPath, [out], { stdio: 'inherit', cwd: root });
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
