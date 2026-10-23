// 레이싱 리그 3b 서울 실제 코스 (tests/racing/seoulCourses.ts):
//   node scripts/racing-seoul.mjs                  OSM(Overpass) 도로로 shared/racing-tracks/seoul-*.json · maps.json 굽기
//   COURSES=seoul-namsan node scripts/racing-seoul.mjs  그 코스만 다시 (나머지는 저장된 파일)
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'racing-seoul-'));
const out = join(dir, 'seoul.mjs');
try {
  await build({
    entryPoints: [join(root, 'tests/racing/seoulCourses.ts')],
    bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning',
    alias: { racing: join(root, 'src/racing') },
    nodePaths: [join(root, 'node_modules')],
    define: { OUT_DIR: JSON.stringify(join(root, '../shared/racing-tracks').replaceAll('\\', '/')) },
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  const run = spawnSync(process.execPath, [out], { stdio: 'inherit', cwd: root });
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
