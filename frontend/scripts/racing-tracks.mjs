// 레이싱 리그 3b 실제 맵 기준 기록 표 (tests/racing/trackRefs.ts):
//   node scripts/racing-tracks.mjs           shared/racing-tracks/refs.json (티어별 실제 맵 기준 랩타임 · 구간)
//   CHECK=1 node scripts/racing-tracks.mjs   다시 계산해 저장된 표와 같은지
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'racing-tracks-'));
const out = join(dir, 'tracks.mjs');
try {
  await build({
    entryPoints: [join(root, 'tests/racing/trackRefs.ts')],
    bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning',
    alias: { racing: join(root, 'src/racing') },
    nodePaths: [join(root, 'node_modules')],
    define: {
      DATA_DIR: JSON.stringify(join(root, 'src/racing/world/tracks/data').replaceAll('\\', '/')),
      TRACKS_DIR: JSON.stringify(join(root, '../shared/racing-tracks').replaceAll('\\', '/')),
    },
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  const run = spawnSync(process.execPath, [out], { stdio: 'inherit', cwd: root });
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
