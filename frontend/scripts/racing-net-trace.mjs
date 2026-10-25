// 레이싱 리그 5단계: 멀티 방 판정 재생용 AI 주행 기록 → backend/src/test/resources/racing-room-trace.json (tests/racing/netTrace.ts)
//   node scripts/racing-net-trace.mjs           기록을 다시 만듦
//   node scripts/racing-net-trace.mjs --check   NetRace 스모크 (tests/racing/netRaceCheck.ts: 원격 차 보간 · 20Hz 보내기)
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src/racing');
const dir = mkdtempSync(join(tmpdir(), 'racing-trace-'));
const out = join(dir, 'trace.mjs');
const check = process.argv.includes('--check');
try {
  await build({
    entryPoints: [join(root, check ? 'tests/racing/netRaceCheck.ts' : 'tests/racing/netTrace.ts')],
    bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning',
    alias: { racing: src },
    nodePaths: [join(root, 'node_modules')],
    define: {
      DATA_DIR: JSON.stringify(join(src, 'world/tracks/data').replaceAll('\\', '/')),
      TRACKS_DIR: JSON.stringify(join(root, '../shared/racing-tracks').replaceAll('\\', '/')),
    },
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  const run = spawnSync(process.execPath, [out], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] });
  if (check) process.stdout.write(run.stdout);
  if (run.status !== 0) process.exit(run.status ?? 1);
  if (!check) writeFileSync(join(root, '../backend/src/test/resources/racing-room-trace.json'), run.stdout);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
