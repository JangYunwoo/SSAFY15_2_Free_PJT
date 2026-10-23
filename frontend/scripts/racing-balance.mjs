// 레이싱 리그 2b 밸런스 검증 (tests/racing/balance.ts): TRACKS=monza,spa,seed:123,pool:20 TIERS=silver node scripts/racing-balance.mjs
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'racing-balance-'));
const out = join(dir, 'balance.mjs');
try {
  await build({
    entryPoints: [join(root, 'tests/racing/balance.ts')],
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
