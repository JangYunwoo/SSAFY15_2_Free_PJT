// ============================================================
//  지하철(2호선 트램) 역 자리 굽기 → agents/data/tramstops.json
//
//  승강장 · 출구 자리는 프론트가 지도 위에서 계산한다 (tramPlan.js). 운영 서버에는 agents/ 폴더만 가므로
//  walkgrid 처럼 여기서 한 번 구워 둔다. 역이나 노선이 바뀌면 다시 굽는다:
//    node agents/tools/bake-tramstops.mjs
// ============================================================
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const FRONT = join(HERE, '..', '..', 'frontend', 'src');
const { SeoulMap } = await import(pathToFileURL(join(FRONT, 'game', 'seoulMap.js')).href);

const map = new SeoulMap();
const r1 = (v) => Math.round(v * 10) / 10;
const stations = map.transport.stationAnchors.map((s) => ({
  id: s.id, name: s.name, x: r1(s.platformX), z: r1(s.platformZ), exit: { x: r1(s.exitX), z: r1(s.exitZ) },
}));
const out = join(HERE, '..', 'data', 'tramstops.json');
writeFileSync(out, JSON.stringify({ note: '2호선 역: x,z 승강장 가운데 · exit 내리면 서는 곳 (bake-tramstops.mjs)', stations }, null, 1) + '\n');
console.log(`${stations.length}역 → ${out}`);
