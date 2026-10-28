// OpenStreetMap 추출본(osm.gz, XML)에서 서울 지하철 2호선 본선(순환선)을 뽑아 트램 경로 원본으로 저장
//  node scripts/import-osm-line2.mjs <Seoul.osm.gz> [extractDate]   → ../shared/seoul-line2.src.json
//  - 원본 추출본은 저장소에 넣지 않음 (BBBike 서울 추출본: https://download.bbbike.org/osm/bbbike/Seoul/, 도로 원본과 같은 파일)
//  - 본선 = route=subway 관계 2404374 (서울 지하철 2호선: 외선순환) · 성수지선·신정지선(다른 관계)은 넣지 않음
//  - 결과: line [[lon, lat, 구간 종류(tunnel|bridge|ground)], …] (관계 순서대로 이은 닫힌 선) · stations [{ name, lon, lat }] (순환 순서)
//    → src/game/tramPlan.js 가 섬 좌표로 바꿔 도로 위·잔디 궤도·한강 트램 다리로 나눔
//  OSM 데이터: © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)
import { createReadStream, writeFileSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';

const RELATION = '2404374';
const [, , src, extractDate = '2026-10-18'] = process.argv;
if (!src) { console.error('usage: node scripts/import-osm-line2.mjs <Seoul.osm.gz> [extractDate]'); process.exit(1); }
const attr = (line, k) => { const m = line.match(new RegExp(' ' + k + '="([^"]*)"')); return m ? m[1] : null; };
const unescape = (s) => s && s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const lines = () => createInterface({ input: createReadStream(src).pipe(createGunzip()), crlfDelay: Infinity });

// 1) 관계: 구성 way 순서와 역(stop) 노드
let rel = null, cur = null;
for await (const line of lines()) {
  const t = line.trimStart();
  if (t.startsWith('<relation ')) { cur = attr(t, 'id') === RELATION ? { members: [], tags: {} } : null; continue; }
  if (!cur) continue;
  if (t.startsWith('<member ')) cur.members.push({ type: attr(t, 'type'), ref: attr(t, 'ref'), role: unescape(attr(t, 'role')) || '' });
  else if (t.startsWith('<tag ')) cur.tags[attr(t, 'k')] = unescape(attr(t, 'v'));
  else if (t.startsWith('</relation>')) { rel = cur; break; }
}
if (!rel) throw new Error(`관계 ${RELATION} 이 추출본에 없음`);
const wayIds = rel.members.filter((m) => m.type === 'way' && !/platform/.test(m.role)).map((m) => m.ref);
const stopIds = rel.members.filter((m) => m.type === 'node' && m.role.startsWith('stop')).map((m) => m.ref);
// 2) way: 점 번호 + 터널·고가 태그
const want = new Set(wayIds), ways = new Map();
cur = null;
for await (const line of lines()) {
  const t = line.trimStart();
  if (t.startsWith('<relation ')) break;
  if (t.startsWith('<way ')) { const id = attr(t, 'id'); cur = want.has(id) ? { id, nds: [], tags: {} } : null; continue; }
  if (!cur) continue;
  if (t.startsWith('<nd ')) cur.nds.push(attr(t, 'ref'));
  else if (t.startsWith('<tag ')) cur.tags[attr(t, 'k')] = unescape(attr(t, 'v'));
  else if (t.startsWith('</way>')) { ways.set(cur.id, cur); cur = null; }
}
// 3) 점: 경위도 · 역 노드는 이름도
const need = new Set(stopIds); for (const w of ways.values()) for (const n of w.nds) need.add(n);
const pos = new Map(), names = new Map();
let nd = null;
for await (const line of lines()) {
  const t = line.trimStart();
  if (t.startsWith('<way ')) break;
  if (t.startsWith('<node ')) {
    const id = attr(t, 'id'); nd = null;
    if (need.has(id)) { pos.set(id, [+(+attr(t, 'lon')).toFixed(6), +(+attr(t, 'lat')).toFixed(6)]); if (!t.endsWith('/>')) nd = id; }
    continue;
  }
  if (nd && t.startsWith('<tag ') && attr(t, 'k') === 'name') names.set(nd, unescape(attr(t, 'v')));
}
// 4) way 를 관계 순서대로 끝을 맞춰 이음 (첫 way 방향이 틀렸으면 뒤집음)
const kindOf = (tags) => (tags.tunnel && tags.tunnel !== 'no' ? 'tunnel' : tags.bridge && tags.bridge !== 'no' ? 'bridge' : 'ground');
const same = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
let line = [];
for (const id of wayIds) {
  const w = ways.get(id); if (!w) continue;
  let pts = w.nds.map((n) => pos.get(n)).filter(Boolean).map((p) => [p[0], p[1], kindOf(w.tags)]);
  if (pts.length < 2) continue;
  if (line.length) {
    const end = line.at(-1);
    if (same(pts.at(-1), end)) pts.reverse();
    else if (!same(pts[0], end) && (same(line[0], pts[0]) || same(line[0], pts.at(-1)))) { line.reverse(); if (same(pts.at(-1), line.at(-1))) pts.reverse(); }
  }
  line.push(...(line.length && same(line.at(-1), pts[0]) ? pts.slice(1) : pts));
}
if (!same(line[0], line.at(-1))) throw new Error('본선이 닫힌 선으로 이어지지 않음');
line.pop(); // 닫힌 선: 마지막 점 = 첫 점
const seen = new Set(), stations = [];
for (const id of stopIds) { const name = names.get(id)?.replace(/역$/, ''), p = pos.get(id); if (!name || !p || seen.has(name)) continue; seen.add(name); stations.push({ name, lon: p[0], lat: p[1] }); }
const out = {
  name: '서울 지하철 2호선 본선 (순환선) — 동글스울 트램 경로 원본',
  source: `OpenStreetMap — BBBike 서울 추출본 (https://download.bbbike.org/osm/bbbike/Seoul/) · relation ${RELATION} (${rel.tags.name})`,
  extractDate,
  license: 'ODbL-1.0 — © OpenStreetMap contributors (https://www.openstreetmap.org/copyright)',
  note: '본선만 (성수지선·신정지선 제외). line 의 구간 종류는 OSM tunnel/bridge 태그 그대로 (트램은 전 구간 땅 위, 한강 두 곳만 트램 다리)',
  line,
  stations,
};
const url = new URL('../../shared/seoul-line2.src.json', import.meta.url);
writeFileSync(url, `{\n  "name": ${JSON.stringify(out.name)},\n  "source": ${JSON.stringify(out.source)},\n  "extractDate": "${out.extractDate}",\n  "license": ${JSON.stringify(out.license)},\n  "note": ${JSON.stringify(out.note)},\n  "stations": [\n${stations.map((s) => `    ${JSON.stringify(s)}`).join(',\n')}\n  ],\n  "line": [\n${line.map((p) => `    ${JSON.stringify(p)}`).join(',\n')}\n  ]\n}\n`);
console.log(`line ${line.length}점 · 역 ${stations.length} · ${url.pathname}`);
