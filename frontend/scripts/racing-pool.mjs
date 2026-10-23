// 레이싱 리그 3a 랜덤 맵 시드 풀 (tests/racing/seedPool.ts):
//   node scripts/racing-pool.mjs            shared/racing-seed-pool/<tier>.json 굽기 (COUNT=500 TIERS=silver)
//   CHECK=1 node scripts/racing-pool.mjs    다시 만들어 저장된 풀과 같은지
//   RATE=10000 node scripts/racing-pool.mjs 시드 통과율
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'racing-pool-'));
const out = join(dir, 'pool.mjs');
try {
  await build({
    entryPoints: [join(root, 'tests/racing/seedPool.ts')],
    bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning',
    alias: { racing: join(root, 'src/racing') },
    nodePaths: [join(root, 'node_modules')],
    define: { POOL_DIR: JSON.stringify(join(root, '../shared/racing-seed-pool').replaceAll('\\', '/')) },
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  const run = spawnSync(process.execPath, [out], { stdio: 'inherit', cwd: root });
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
