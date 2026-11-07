#!/usr/bin/env node
// ============================================================
//  에이전트 집 자리 굽기 → agents/data/homespots.json (2026-11-07 생활 동선 2)
//
//  배치형 단독주택을 지을 수 있는 자리(서버와 같은 칸 지도 shared/home-buildable.json + 규칙 shared/home-sites.json)
//  중에서 문 앞(나올 자리)이 에이전트 걷기 지도(walkgrid) 칸 바로 옆인 곳만 고른다. 서로 SPACING 이상 떨어뜨린다.
//  실행기는 EC2 에 agents/ 만 두므로 프론트 · shared 를 직접 못 읽는다 → 여기서 미리 굽는다.
//  다시 굽기: node agents/tools/bake-homespots.mjs   (지도 · 집 규칙이 바뀌면)
//  서버가 마지막에 자리를 다시 확인한다 (HOME_SPOT_BLOCKED · HOME_SPOT_TAKEN 이면 실행기가 다음 자리로).
// ============================================================
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const { homeSpotError, homeDoor, decodeMask } = await import(pathToFileURL(join(ROOT, 'frontend', 'src', 'game', 'homeSites.js')).href);
const { WalkGrid } = await import(pathToFileURL(join(HERE, '..', 'walk.mjs')).href);
const mask = decodeMask(JSON.parse(readFileSync(join(ROOT, 'shared', 'home-buildable.json'), 'utf8')));
const grid = WalkGrid.load(join(HERE, '..', 'data', 'walkgrid.json'));

const SPACING = 9;    // 자리끼리 최소 거리 (집 차지 영역 5.8 + 간격 1.5 보다 넉넉히)
const REACH = 5;     // 나올 자리에서 걷기 칸 가운데까지 (마지막 몇 걸음은 잔디 위를 곧장 걷는다)
const spots = [];
for (let z = -170; z <= 170; z += 1) for (let x = -250; x <= 250; x += 1) {
  if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < SPACING)) continue;
  for (let rot = 0; rot < 4; rot++) {
    if (homeSpotError(mask, x, z, rot)) continue;
    const d = homeDoor(x, z, rot);
    const walk = grid.nearest(d.retX, d.retZ, 6);
    if (!walk || Math.hypot(walk.x - d.retX, walk.z - d.retZ) > REACH) continue;
    spots.push({ x, z, rot, door: { x: +d.x.toFixed(2), z: +d.z.toFixed(2) }, ret: { x: +d.retX.toFixed(2), z: +d.retZ.toFixed(2), yaw: +d.retYaw.toFixed(4) }, walk });
    break;
  }
}
const out = { version: 1, note: 'agents/tools/bake-homespots.mjs 로 만듦. 손으로 고치지 않는다', spots };
writeFileSync(join(HERE, '..', 'data', 'homespots.json'), JSON.stringify(out) + '\n');
console.log(`집 자리 ${spots.length}곳`);
