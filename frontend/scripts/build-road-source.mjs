// 동글스울 실제 도로 원본 만들기: OSM 1차 가공본(import-osm-roads.mjs 결과)에서 노선을 골라 shared/seoul-roads.src.json 으로
//  node scripts/build-road-source.mjs <ways.json> <ways-minor.json> [extractDate]
//  - ways-minor.json (secondary·tertiary): 끊긴 도로를 잇는 실제 하위 도로로 shared/seoul-roads-minor.src.json 에 (게임엔 안 실림, roads.json 만들 때만 씀)
//  - 같은 이름의 조각을 끝점으로 이어 긴 선으로, 되접히는 머리핀은 끊고, 양방향 분리 차로는 한 줄만 남김 (서로 60m 안에서 나란히 가면 겹친 것으로 봄)
//  - 서울 범위로 자르고 30m 허용 오차로 단순화 (게임 좌표로 바꿀 때 다시 1.5칸으로 단순화)
//  - 노선 목록(ROUTES)·등급·차선 수는 여기서 정함. 섬 모양·물·랜드마크 처리와 연결로는 게임 좌표 변환(roadSource.js)에서
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [, , src, minorSrc, extractDate = 'unknown'] = process.argv;
if (!src || !minorSrc) { console.error('usage: node scripts/build-road-source.mjs <ways.json> <ways-minor.json> [extractDate]'); process.exit(1); }

// anyGrade: OSM 등급과 상관없이 이름으로 (하위 도로에서도 찾음)
// grade: expressway(도시고속도로, 4차선) · bridge(다리 잇는 대로, 다리 가까이만 4차선) · arterial(간선, 2차선)
//  priority: 밀도·간격 때문에 뺄 때 작은 것부터 (간선끼리)
export const ROUTES = [
  { name: '내부순환로', grade: 'expressway' },
  { name: '북부간선도로', alias: ['북부간선로'], grade: 'expressway' },
  { name: '동부간선도로', alias: ['동부간선로'], grade: 'expressway' },
  { name: '서부간선도로', alias: ['서부간선로'], grade: 'expressway' },
  { name: '경부고속도로', grade: 'expressway' },
  { name: '강남순환로', grade: 'expressway' },
  { name: '양화로', grade: 'bridge', bridge: '양화대교' },
  { name: '마포대로', grade: 'bridge', bridge: '마포대교' },
  { name: '여의대로', grade: 'bridge', bridge: '마포대교' },
  { name: '한강대로', grade: 'bridge', bridge: '한강대교' },
  { name: '녹사평대로', grade: 'bridge', bridge: '반포대교' },
  { name: '반포대로', grade: 'bridge', bridge: '반포대교' },
  { name: '고산자로', grade: 'bridge', bridge: '성수대교' },
  { name: '언주로', grade: 'bridge', bridge: '성수대교' },
  { name: '송파대로', grade: 'bridge', bridge: '잠실대교' },
  { name: '세종대로', grade: 'arterial', priority: 10 },
  { name: '종로', grade: 'arterial', priority: 10 },
  { name: '테헤란로', grade: 'arterial', priority: 9 },
  { name: '강남대로', grade: 'arterial', priority: 9 },
  { name: '남부순환로', grade: 'arterial', priority: 9 },
  { name: '통일로', grade: 'arterial', priority: 8 },
  { name: '동일로', grade: 'arterial', priority: 8 },
  { name: '천호대로', grade: 'arterial', priority: 8 },
  { name: '시흥대로', grade: 'arterial', priority: 7 },
  { name: '영동대로', grade: 'arterial', priority: 7 },
  { name: '왕산로', grade: 'arterial', priority: 6 },
  { name: '도산대로', grade: 'arterial', priority: 5, anyGrade: true },
  { name: '신촌로', grade: 'arterial', priority: 5 },
  { name: '노량진로', grade: 'arterial', priority: 4 },
  { name: '양재대로', grade: 'arterial', priority: 3 },
  { name: '화랑로', grade: 'arterial', priority: 3 },
  { name: '도봉로', grade: 'arterial', priority: 2 },
];
const BBOX = [126.76, 37.41, 127.20, 37.72]; // 서울 (+ 경계 조금)
const KX = 88.2, KZ = 111.0;                  // 서울 위도에서 경도 1° · 위도 1° 의 km
const SAME_M = 60, SIMPLIFY_M = 30;

const xy = ([lo, la]) => [lo * KX * 1000, la * KZ * 1000];
const inBox = ([lo, la]) => lo >= BBOX[0] && lo <= BBOX[2] && la >= BBOX[1] && la <= BBOX[3];
function segD(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
  const u = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - dx * u, p[1] - a[1] - dz * u);
}
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const P = pts.map(xy), keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) { const d = segD(P[i], P[a], P[b]); if (d > best) { best = d; bi = i; } }
    if (best > eps) { keep[bi] = 1; st.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const lenM = (pts) => { let L = 0; for (let i = 1; i < pts.length; i++) { const a = xy(pts[i - 1]), b = xy(pts[i]); L += Math.hypot(b[0] - a[0], b[1] - a[1]); } return L; };

// 같은 노선의 조각들 → 끝점이 같은 조각끼리 이어 붙인 선들
function chain(parts) {
  const key = (p) => `${p[0]},${p[1]}`, ends = new Map(), used = new Set();
  parts.forEach((p, i) => { for (const k of [key(p[0]), key(p.at(-1))]) { if (!ends.has(k)) ends.set(k, []); ends.get(k).push(i); } });
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    let line = parts[i].slice();
    for (let grow = true; grow;) { // 양 끝으로 이어지는 조각을 붙임
      grow = false;
      for (const atEnd of [true, false]) {
        const k = key(atEnd ? line.at(-1) : line[0]), j = (ends.get(k) || []).find((q) => !used.has(q));
        if (j === undefined) continue;
        used.add(j); grow = true;
        let p = parts[j]; if (key(p[0]) !== k) p = p.slice().reverse(); // p 가 k 에서 시작하게
        line = atEnd ? line.concat(p.slice(1)) : p.slice().reverse().concat(line.slice(1));
      }
    }
    out.push(line);
  }
  return out;
}
// 머리핀: 양방향 차로가 끝점에서 이어 붙어 선이 되접히는 곳(30m 단순화한 꼭짓점에서 150° 넘게 꺾임)에서 끊음
//  → 겹친 반쪽은 dedupe 가 지움 (그대로 두면 철도를 짧은 사이에 두 번 건너는 것처럼 보여 잘려 나감)
const HAIRPIN = Math.cos((150 * Math.PI) / 180);
function splitHairpins(line) {
  const keys = rdp(line, SIMPLIFY_M), cut = [];
  for (let i = 1; i < keys.length - 1; i++) {
    const a = xy(keys[i - 1]), b = xy(keys[i]), c = xy(keys[i + 1]);
    const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]], l = Math.hypot(...u) * Math.hypot(...v);
    if (l && (u[0] * v[0] + u[1] * v[1]) / l < HAIRPIN) cut.push(line.indexOf(keys[i]));
  }
  const out = []; let s0 = 0;
  for (const c of cut) { if (c - s0 >= 1) out.push(line.slice(s0, c + 1)); s0 = c; }
  out.push(line.slice(s0));
  return out.filter((l) => l.length >= 2);
}
// 양방향 분리 차로: 긴 선부터 남기고, 이미 남긴 선과 SAME_M 안에서 나란히 가는 구간은 지움
function dedupe(lines) {
  lines.sort((a, b) => lenM(b) - lenM(a));
  const kept = [];
  const near = (p) => { const q = xy(p); for (const L of kept) { const K = L.map(xy); for (let i = 0; i < K.length - 1; i++) if (segD(q, K[i], K[i + 1]) < SAME_M) return true; } return false; };
  for (const line of lines) {
    let run = [];
    const flush = () => { if (run.length >= 2 && lenM(run) > 150) kept.push(run); run = []; };
    for (const p of line) { if (near(p)) flush(); else run.push(p); }
    flush();
  }
  return kept;
}

const ways = JSON.parse(readFileSync(src, 'utf8')).ways, minor = JSON.parse(readFileSync(minorSrc, 'utf8')).ways;
const roads = [], report = [];
for (const r of ROUTES) {
  const names = new Set([r.name, ...(r.alias || [])]);
  // 서울 범위로 자른 조각 (범위를 벗어나면 끊음)
  const parts = [];
  for (const w of r.anyGrade ? ways.concat(minor) : ways) {
    if (!names.has(w.name)) continue;
    let run = [];
    for (const p of w.pts) { if (inBox(p)) run.push(p); else { if (run.length >= 2) parts.push(run); run = []; } }
    if (run.length >= 2) parts.push(run);
  }
  const lines = dedupe(chain(parts).flatMap(splitHairpins)).map((l) => rdp(l, SIMPLIFY_M));
  const km = lines.reduce((a, l) => a + lenM(l), 0) / 1000;
  report.push(`${r.name.padEnd(8)} ${r.grade.padEnd(10)} 조각 ${String(parts.length).padStart(3)} → 선 ${lines.length}, ${km.toFixed(1)}km`);
  if (!lines.length) continue;
  roads.push({ name: r.name, grade: r.grade, lanes: r.grade === 'arterial' ? 2 : 4, ...(r.bridge ? { bridge: r.bridge } : {}), ...(r.priority ? { priority: r.priority } : {}), lines: lines.map((l) => l.map(([lo, la]) => [+lo.toFixed(5), +la.toFixed(5)])) });
}
const out = fileURLToPath(new URL('../../shared/seoul-roads.src.json', import.meta.url));
const head = {
  name: '동글스울 실제 도로 원본 (경위도)',
  source: 'OpenStreetMap — BBBike 서울 추출본 (https://download.bbbike.org/osm/bbbike/Seoul/)',
  extractDate,
  license: 'ODbL-1.0 — © OpenStreetMap contributors (https://www.openstreetmap.org/copyright)',
  note: 'highway=motorway/trunk/primary 중 노선을 골라 양방향 차로를 한 줄로 합치고 30m 로 단순화. scripts/build-road-source.mjs 로 다시 만듦',
};
const body = roads.map((r) => `    ${JSON.stringify(r)}`).join(',\n');
writeFileSync(out, `${JSON.stringify(head, null, 2).slice(0, -2)},\n  "roads": [\n${body}\n  ]\n}\n`);
// 하위 도로 (secondary·tertiary): 서울 범위로 자르고 40m 로 단순화, 조각 그대로 (이름 없는 것도) — 끊긴 끝·연결로가 따라갈 실제 길
const minorLines = [];
for (const w of minor) {
  let run = [];
  const flush = () => { if (run.length >= 2) minorLines.push(rdp(run, 40).map(([lo, la]) => [+lo.toFixed(5), +la.toFixed(5)])); run = []; };
  for (const p of w.pts) { if (inBox(p)) run.push(p); else flush(); }
  flush();
}
const minorOut = fileURLToPath(new URL('../../shared/seoul-roads-minor.src.json', import.meta.url));
const minorHead = { ...head, name: '동글스울 실제 하위 도로 (secondary·tertiary, 끊긴 도로를 잇는 데만 씀)' };
writeFileSync(minorOut, `${JSON.stringify(minorHead, null, 2).slice(0, -2)},\n  "lines": [\n${minorLines.map((l) => `    ${JSON.stringify(l)}`).join(',\n')}\n  ]\n}\n`);
console.log(`→ ${minorOut} (${minorLines.length} lines)`);
console.log(report.join('\n'));
console.log(`→ ${out} (${roads.length} routes)`);
