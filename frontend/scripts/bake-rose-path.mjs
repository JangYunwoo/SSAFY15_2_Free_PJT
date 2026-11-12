// 장미공원 돌길 픽셀 종류 굽기 (roseGarden.rosePathKinds) · 배포 빌드 때 vite.config.js roseBakePlugin 이 부름
//  node scripts/bake-rose-path.mjs [out.bin.gz] → 크기 · 걸린 시간 출력
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function bakeRosePath() {
  const { rosePathKinds, packRosePath } = await import('../src/game/roseGarden.js');
  return gzipSync(packRosePath(rosePathKinds()), { level: 9 });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const t0 = performance.now();
  const gz = await bakeRosePath();
  console.log(`rose path bake ${(gz.length / 1024).toFixed(0)} KB gzip · ${Math.round(performance.now() - t0)} ms`);
  if (process.argv[2]) writeFileSync(process.argv[2], gz);
}
