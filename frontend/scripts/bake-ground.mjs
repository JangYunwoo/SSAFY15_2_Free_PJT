// 땅 그림 바닥 종류 굽기 (groundKinds.js) · 배포 빌드 때 vite.config.js groundBakePlugin 이 부름
//  world.js 가 섬을 지을 때와 같은 순서: SeoulMap → 언덕 높이 → 바닥 값 → 차도 다리 → 픽셀 판정
//  node scripts/bake-ground.mjs [out.bin.gz] → 크기 · 걸린 시간 출력
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function bakeGround() {
  const { SeoulMap, LANDMARKS } = await import('../src/game/seoulMap.js');
  const { terrain } = await import('../src/game/terrainHeight.js');
  const { smoothRoads, trimTEnds } = await import('../src/game/roadNetwork.js');
  const { roadBridges } = await import('../src/game/roadBridges.js');
  const { classifyGround, groundFields, groundFingerprint, packGround } = await import('../src/game/groundKinds.js');
  const roads = JSON.parse(readFileSync(resolve(root, 'src/data/roads.json'), 'utf8'));
  const m = new SeoulMap();
  terrain(m, LANDMARKS);
  const { F, stream } = groundFields(m);
  const bridges = roadBridges(m, trimTEnds(smoothRoads(roads.roads)), F.land, stream);
  const kinds = classifyGround(m, F, stream, (x, z) => bridges.deckAt(x, z));
  return gzipSync(packGround(kinds, groundFingerprint(m)), { level: 9 });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const t0 = performance.now();
  const gz = await bakeGround();
  console.log(`ground bake ${(gz.length / 1024).toFixed(0)} KB gzip · ${Math.round(performance.now() - t0)} ms`);
  if (process.argv[2]) writeFileSync(process.argv[2], gz);
}
