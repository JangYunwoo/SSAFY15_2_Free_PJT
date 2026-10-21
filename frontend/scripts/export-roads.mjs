// 지금 칸 지도의 도로 계획에서 차도 중심선을 뽑아 src/data/roads.json 으로 저장
//  node scripts/export-roads.mjs
//  지도·도로 계획이 바뀌면(tests/roadsData.test.js 가 실패하면) 다시 실행
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SeoulMap, SKYWAY } from '../src/game/seoulMap.js';
import { extractRoads } from '../src/game/roadData.js';

const map = new SeoulMap();
const { data, report } = extractRoads(map, { skyway: SKYWAY });
const out = fileURLToPath(new URL('../src/data/roads.json', import.meta.url));
// 도로 하나를 한 줄로 (사람이 읽고 고치기 쉽게, 파일도 작게)
const body = data.roads.map((r) => `    ${JSON.stringify(r)}`).join(',\n');
writeFileSync(out, `{\n  "version": ${data.version},\n  "source": "${data.source}",\n  "tileHash": "${data.tileHash}",\n  "roads": [\n${body}\n  ]\n}\n`);

const kinds = {};
let points = 0;
for (const r of data.roads) { kinds[r.kind] = (kinds[r.kind] || 0) + 1; points += r.points.length; }
console.log(`roads.json: ${data.roads.length} roads, ${points} points, tileHash ${data.tileHash}`, kinds);
for (const r of report) console.log(`  ${r.kind} #${r.id}: ${r.tiles} tiles, 칸 가운데가 중심선에서 벗어난 정도 rms ${r.rms}`);
