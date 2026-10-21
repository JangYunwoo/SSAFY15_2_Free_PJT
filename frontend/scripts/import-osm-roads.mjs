// OpenStreetMap 추출본(osm.gz, XML)에서 서울 주요 도로(motorway·trunk·primary)를 뽑는 1차 가공
//  node scripts/import-osm-roads.mjs <Seoul.osm.gz> <out.json> [highway 종류, 쉼표로 · 기본 motorway,trunk,primary]
//  - 원본 추출본은 저장소에 넣지 않음 (BBBike 서울 추출본: https://download.bbbike.org/osm/bbbike/Seoul/)
//  - 결과(out.json): 도로 조각(way)마다 { id, name, highway, ref, oneway, lanes, pts: [[lon, lat], ...] }
//    → scripts/build-road-source.mjs 가 노선을 골라 shared/seoul-roads.src.json 으로 정리
//  OSM 데이터: © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)
import { createReadStream, writeFileSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';

const [, , src, out, kinds = 'motorway,trunk,primary'] = process.argv;
if (!src || !out) { console.error('usage: node scripts/import-osm-roads.mjs <Seoul.osm.gz> <out.json>'); process.exit(1); }
const KEEP = new Set(kinds.split(','));
const attr = (line, k) => { const m = line.match(new RegExp(`\\s${k}="([^"]*)"`)); return m ? m[1] : null; };
const unescape = (s) => s && s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const lines = () => createInterface({ input: createReadStream(src).pipe(createGunzip()), crlfDelay: Infinity });

// 1) 길 조각: 태그와 점 번호
const ways = [], need = new Set();
let cur = null;
for await (const line of lines()) {
  const t = line.trimStart();
  if (t.startsWith('<way ')) { cur = { id: attr(t, 'id'), nds: [], tags: {} }; if (t.endsWith('/>')) cur = null; continue; }
  if (!cur) continue;
  if (t.startsWith('<nd ')) cur.nds.push(attr(t, 'ref'));
  else if (t.startsWith('<tag ')) cur.tags[attr(t, 'k')] = unescape(attr(t, 'v'));
  else if (t.startsWith('</way>')) {
    if (KEEP.has(cur.tags.highway)) { ways.push(cur); for (const n of cur.nds) need.add(n); }
    cur = null;
  }
}
// 2) 필요한 점의 경위도
const pos = new Map();
for await (const line of lines()) {
  const t = line.trimStart();
  if (!t.startsWith('<node ')) { if (t.startsWith('<way ')) break; continue; }
  const id = attr(t, 'id');
  if (need.has(id)) pos.set(id, [+(+attr(t, 'lon')).toFixed(6), +(+attr(t, 'lat')).toFixed(6)]);
}
const res = ways.map((w) => ({
  id: +w.id, name: w.tags.name || null, nameEn: w.tags['name:en'] || null, highway: w.tags.highway, ref: w.tags.ref || null,
  oneway: w.tags.oneway === 'yes', lanes: w.tags.lanes ? +w.tags.lanes : null, bridge: w.tags.bridge === 'yes', tunnel: w.tags.tunnel === 'yes',
  pts: w.nds.map((n) => pos.get(n)).filter(Boolean),
})).filter((w) => w.pts.length >= 2);
writeFileSync(out, JSON.stringify({ source: 'OpenStreetMap', license: 'ODbL-1.0', ways: res }));
console.log(`ways ${res.length}, nodes ${pos.size}`);
