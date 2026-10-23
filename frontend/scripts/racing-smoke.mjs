// 레이싱 리그 엔진 스모크 — 화면 없이 F1 차 + AI 몬차 3랩 (tests/racing/headlessRace.ts)
//   node scripts/racing-smoke.mjs                 이식한 엔진(src/racing)
//   node scripts/racing-smoke.mjs --f1 <F1 레포>   비교: 같은 레이스를 원본 F1 레포 src 로
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const f1 = process.argv.indexOf('--f1');
const src = f1 > 0 ? join(resolve(process.argv[f1 + 1]), 'src') : join(root, 'src/racing');
const dir = mkdtempSync(join(tmpdir(), 'racing-smoke-'));
const out = join(dir, 'race.mjs');
try {
  await build({
    entryPoints: [join(root, 'tests/racing/headlessRace.ts')],
    bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning',
    alias: { racing: src },
    nodePaths: [join(root, 'node_modules')],
    define: {
      DATA_DIR: JSON.stringify(join(src, 'world/tracks/data').replaceAll('\\', '/')),
      TRACKS_DIR: JSON.stringify(join(root, '../shared/racing-tracks').replaceAll('\\', '/')),
    },
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  const run = spawnSync(process.execPath, [out], { stdio: 'inherit', cwd: root });
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
