// 실제 서울 도로 원본으로 서울섬 도로망을 만들어 src/data/roads.json 으로 저장
//  node scripts/export-roads.mjs
//  - 원본: shared/seoul-roads.src.json (노선) + shared/seoul-roads-minor.src.json (끊긴 도로를 잇는 실제 하위 도로)
//    원본을 다시 받으려면 scripts/import-osm-roads.mjs → scripts/build-road-source.mjs
//  - 변환: src/game/roadSource.js (섬 모양에 맞춰 자르기·차선·철도 교차·잇기·연결로)
//  지도·원본이 바뀌면(tests/roadsData.test.js 가 실패하면) 다시 실행
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SeoulMap, SKYWAY } from '../src/game/seoulMap.js';
import { buildFromSource, networkStats, roadsSourceHash } from '../src/game/roadSource.js';

const read = (rel) => JSON.parse(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'));
const src = read('../../shared/seoul-roads.src.json'), minor = read('../../shared/seoul-roads-minor.src.json');
const map = new SeoulMap(2026, { roads: null }); // 도로 없는 지도 (선로까지) 위에서 만듦
const t0 = performance.now();
const { roads, report } = buildFromSource(map, src, { skyway: SKYWAY, minor: minor.lines });
const ms = performance.now() - t0;
const out = fileURLToPath(new URL('../src/data/roads.json', import.meta.url));
const body = roads.map((r) => `    ${JSON.stringify(r)}`).join(',\n');
writeFileSync(out, `{\n  "version": 2,\n  "source": "${src.source} ${src.extractDate} · ${src.license}",\n  "sourceHash": "${roadsSourceHash(src, minor)}",\n  "roads": [\n${body}\n  ]\n}\n`);

const st = networkStats(map, roads), kinds = {};
for (const r of roads) kinds[r.kind] = (kinds[r.kind] || 0) + 1;
console.log(`roads.json: ${roads.length} roads (${ms.toFixed(0)}ms)`, kinds);
console.log(`도로 칸 ${st.tiles} (4차선 ${st.four}) / 육지 ${st.land} = ${st.pct}% · 철도 교차 ${st.crossings.length}`);
const links = roads.filter((r) => r.kind === 'link'), conns = roads.filter((r) => r.kind === 'connector');
console.log(`잇는 길 ${links.length} (실제 하위 도로 ${links.filter((r) => r.real).length}) · 연결로 ${conns.length} (실제 하위 도로 ${conns.filter((r) => r.real).length})`);
if (report.long.length) console.log(`8칸 넘는 연결로: ${report.long.join(', ')}`);
if (report.bridgeJoins?.length) console.log(`한강 다리 끝 잇기: ${report.bridgeJoins.join(' · ')}`);
const lost = report.connectors.filter((c) => c.len === null).map((c) => c.what);
if (lost.length) console.log(`도로에 닿지 못함: ${lost.join(', ')}`);
if (report.nodes) console.log(`노드 정리: ${report.nodes} · 막다른 끝 ${JSON.stringify(report.deadEnds)} · 되접힌 꼭짓점 ${report.hairpins}개 뺌`);
if (report.stream.length) console.log(`지천 옆으로 비킴: ${report.stream.join(', ')}`);
