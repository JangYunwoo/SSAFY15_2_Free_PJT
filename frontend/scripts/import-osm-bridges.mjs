// OpenStreetMap 추출본(osm.gz, XML)에서 한강 다리 6개·철교 2개의 실제 양 끝 경위도를 뽑아 저장
//  node scripts/import-osm-bridges.mjs <Seoul.osm.gz> [extractDate]   → ../shared/seoul-han-bridges.src.json
//  - 원본 추출본은 저장소에 넣지 않음 (BBBike 서울 추출본: https://download.bbbike.org/osm/bbbike/Seoul/, 도로 원본과 같은 파일)
//  - 다리 = bridge 태그가 있는 way 중 bridge:name(없으면 name)이 같은 것 전부 (상·하행 차로가 따로 그려진 다리도 한 덩어리로)
//    점들의 주축(가장 길게 퍼진 방향) 양 끝을 다리 끝으로 · 가운데는 두 끝의 가운데
//  - 결과: bridges [{ name, kind (road|rail), a: [lon, lat], b: [lon, lat], mid: [lon, lat], lengthM, bearing (진북 기준 a→b 도) }]
//    → src/game/bridgeAngles.js 가 섬 좌표로 옮겨 강둑에 거의 직각이 되게 맞춤
//  OSM 데이터: © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)
import { createReadStream, writeFileSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';

// near: 이름이 없거나 일부 조각에만 있는 다리(마포·반포·잠실대교는 도로 이름만 · 성수대교는 짧은 인도에만 · 잠실철교는 도로교에만)는
//  그 둘레 700m 안의 큰 도로(철교는 철도) 다리 way 를 모아 가장 긴 것 둘레 1.2km
const WANT = { 양화대교: { kind: 'road' }, 마포대교: { kind: 'road', near: [126.9375, 37.5330] }, 한강대교: { kind: 'road' }, 반포대교: { kind: 'road', near: [126.9965, 37.5135] }, 성수대교: { kind: 'road', near: [127.0345, 37.5340] }, 잠실대교: { kind: 'road', near: [127.0925, 37.5230] }, 당산철교: { kind: 'rail' }, 잠실철교: { kind: 'rail', near: [127.0990, 37.5280] } };
const [, , src, extractDate = '2026-10-18'] = process.argv;
if (!src) { console.error('usage: node scripts/import-osm-bridges.mjs <Seoul.osm.gz> [extractDate]'); process.exit(1); }
const attr = (line, k) => { const m = line.match(new RegExp(' ' + k + '="([^"]*)"')); return m ? m[1] : null; };
const unescape = (s) => s && s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const lines = () => createInterface({ input: createReadStream(src).pipe(createGunzip()), crlfDelay: Infinity });

// 1) way: 이름이 원하는 다리이고 bridge 태그가 있는 것 (본선·철도만 · 보도 전용은 뺌)
const ways = [], cands = [];
let cur = null;
for await (const line of lines()) {
  const t = line.trimStart();
  if (t.startsWith('<relation ')) break;
  if (t.startsWith('<way ')) { cur = { nds: [], tags: {} }; continue; }
  if (!cur) continue;
  if (t.startsWith('<nd ')) cur.nds.push(attr(t, 'ref'));
  else if (t.startsWith('<tag ')) cur.tags[attr(t, 'k')] = unescape(attr(t, 'v'));
  else if (t.startsWith('</way>')) {
    const name = [cur.tags['bridge:name'], cur.tags['bridge:name:ko'], cur.tags.name].find((n) => WANT[n]), kind = WANT[name]?.kind; // 다리 이름은 bridge:name 에 (차로 way 의 name 은 도로 이름)
    const named = [cur.tags['bridge:name'], cur.tags['bridge:name:ko'], cur.tags.name].includes(name); // 다리 이름으로 찾음 → 인도 way 도 다리 방향 그대로 (성수대교는 인도에만 이름)
    const ok = kind && cur.tags.bridge && cur.tags.bridge !== 'no' && (kind === 'rail' ? cur.tags.railway : cur.tags.highway && (named || !/footway|cycleway|path|steps|pedestrian/.test(cur.tags.highway)));
    if (ok && !WANT[name].near) ways.push({ name, kind, nds: cur.nds });
    else if (cur.tags.bridge && cur.tags.bridge !== 'no' && /^(motorway|trunk|primary|secondary)$/.test(cur.tags.highway || '')) cands.push({ kind: 'road', nds: cur.nds });
    else if (cur.tags.bridge && cur.tags.bridge !== 'no' && /^(subway|rail|light_rail)$/.test(cur.tags.railway || '')) cands.push({ kind: 'rail', nds: cur.nds });
    cur = null;
  }
}
// 2) 점 경위도
const need = new Set([...ways, ...cands].flatMap((w) => w.nds)), pos = new Map();
for await (const line of lines()) {
  const t = line.trimStart();
  if (t.startsWith('<way ')) break;
  if (t.startsWith('<node ')) { const id = attr(t, 'id'); if (need.has(id)) pos.set(id, [+attr(t, 'lon'), +attr(t, 'lat')]); }
}
// 3) 다리마다 주축 양 끝 (경위도를 미터로 펴서 주성분 방향)
const M_LAT = 110940, M_LON = 111320 * Math.cos((37.53 * Math.PI) / 180);
const meters = ([lon, lat]) => [lon * M_LON, lat * M_LAT];
const bridges = Object.entries(WANT).map(([name, { kind }]) => {
  // 같은 이름 다리 way 중 가장 긴 것(한강을 건너는 본선) 둘레 1.2km 안의 것만 (도로 이름으로 찾은 다리는 다른 곳 고가도 섞임)
  const near = WANT[name].near, close = (p) => { const [x, y] = meters(p[Math.floor(p.length / 2)]), [nx, ny] = meters(near); return Math.hypot(x - nx, y - ny) < 700; };
  const geom = (near ? cands.filter((w) => w.kind === kind) : ways.filter((w) => w.name === name)).map((w) => w.nds.map((n) => pos.get(n)).filter(Boolean)).filter((p) => p.length >= 2 && (!near || close(p)));
  const wlen = (p) => p.slice(1).reduce((s, q, i) => s + Math.hypot(...meters(q).map((v, k) => v - meters(p[i])[k])), 0);
  const main = geom.reduce((a, p) => (wlen(p) > wlen(a) ? p : a), geom[0] || []), mc = meters(main[Math.floor(main.length / 2)] || [0, 0]);
  const pts = geom.filter((p) => wlen(p) >= 80 && Math.hypot(...meters(p[Math.floor(p.length / 2)]).map((v, k) => v - mc[k])) < 1200).flat();
  if (pts.length < 2) throw new Error(`${name}: 추출본에 다리 way 가 없음`);
  const xy = pts.map(([lon, lat]) => [lon * M_LON, lat * M_LAT]);
  const cx = xy.reduce((s, p) => s + p[0], 0) / xy.length, cy = xy.reduce((s, p) => s + p[1], 0) / xy.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of xy) { sxx += (x - cx) ** 2; syy += (y - cy) ** 2; sxy += (x - cx) * (y - cy); }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(ang), uy = Math.sin(ang);
  const proj = xy.map(([x, y]) => (x - cx) * ux + (y - cy) * uy), lo = Math.min(...proj), hi = Math.max(...proj);
  // a = 북쪽 끝 · b = 남쪽 끝
  let A = [cx + ux * hi, cy + uy * hi], B = [cx + ux * lo, cy + uy * lo];
  if (A[1] < B[1]) [A, B] = [B, A];
  const ll = ([x, y]) => [+(x / M_LON).toFixed(6), +(y / M_LAT).toFixed(6)];
  const bearing = ((Math.atan2(B[0] - A[0], B[1] - A[1]) * 180) / Math.PI + 360) % 360; // 북쪽 끝 → 남쪽 끝 (진북 0°, 동 90°)
  return { name, kind, a: ll(A), b: ll(B), mid: ll([(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]), lengthM: Math.round(hi - lo), bearing: +bearing.toFixed(1), ways: geom.length };
});
const out = {
  name: '한강 다리·철교 양 끝 — 동글서울 다리 방향 원본',
  source: 'OpenStreetMap — BBBike 서울 추출본 (https://download.bbbike.org/osm/bbbike/Seoul/) · bridge 태그 way 이름으로 모음',
  license: '© OpenStreetMap contributors, ODbL 1.0',
  extractDate,
  bridges,
};
const dst = new URL('../../shared/seoul-han-bridges.src.json', import.meta.url);
writeFileSync(dst, JSON.stringify(out, null, 2) + '\n');
for (const b of bridges) console.log(`${b.name.padEnd(5)} ${b.kind} ways ${b.ways} · ${b.lengthM}m · bearing ${b.bearing}° · a ${b.a} b ${b.b}`);
