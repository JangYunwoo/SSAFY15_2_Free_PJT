// 교차로 점검: 도로 끝이 한 점에서 만나지 않는 곳 · 아스팔트가 부푼 곳 · 물결치는 도로
//  node scripts/check-junctions.mjs [--json]
//  - 끝점 무리: 서로 NODE_R 칸 안의 도로 끝들 (+ 다른 도로 옆구리에 NODE_R 안으로 붙는 끝) → 정확히 한 점에서 만나지 않으면 '어긋남'
//  - 부풂: 무리 가운데에서 반경 R 안, 그린 아스팔트 중 '들어오는 도로를 곧게 뻗은 띠(반폭 + 0.5)' 밖에 있는 넓이 (칸²)
//  - 물결: 꺾은선 꼭짓점의 꺾임 방향이 WAVE_SPAN 칸 안에서 자꾸 바뀌는 도로
//  게임 콘솔에서 window.__game.warp(x, z) 로 가 볼 수 있게 좌표를 같이 찍음
import { LANDMARKS } from '../src/game/seoulMap.js';
import { HX, HZ, NX, NZ } from '../src/game/mapConst.js';
import { smoothRoads, bakeRoads } from '../src/game/roadNetwork.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };

const NODE_R = 3, R = 4, P = 4, EXCESS = 3, WAVE_SPAN = 6;
const roads = ROADS.roads; // 한강 다리(상판 + 진입로)도 넣음 — 빼면 진입로 아스팔트가 부푼 넓이로 잘못 잡힘
const ends = [];
roads.forEach((r) => { ends.push({ r, p: r.points[0], d: dirAt(r.points, true) }); ends.push({ r, p: r.points.at(-1), d: dirAt(r.points, false) }); });
function dirAt(pts, first) { const a = first ? pts[0] : pts.at(-1), b = first ? pts[1] : pts.at(-2), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const segNear = (p, r) => { let best = { d: Infinity }; for (let i = 0; i < r.points.length - 1; i++) { const a = r.points[i], b = r.points[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)), q = [a[0] + dx * u, a[1] + dz * u], d = dist(p, q); if (d < best.d) best = { d, q }; } return best; };

// 끝점 무리 (합집합-찾기)
const par = ends.map((_, i) => i), find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) if (ends[i].r !== ends[j].r && dist(ends[i].p, ends[j].p) <= NODE_R) par[find(i)] = find(j);
const groups = new Map();
ends.forEach((e, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(e); });
// 옆구리에 붙는 끝 (T자): 다른 도로 중심선에서 NODE_R 안
const clusters = [];
for (const list of groups.values()) {
  const c = [list.reduce((s, e) => s + e.p[0], 0) / list.length, list.reduce((s, e) => s + e.p[1], 0) / list.length];
  const through = roads.filter((o) => !list.some((e) => e.r === o)).map((o) => ({ o, ...segNear(c, o) })).filter((t) => t.d <= NODE_R && dist(t.q, t.o.points[0]) > 1.5 && dist(t.q, t.o.points.at(-1)) > 1.5);
  if (list.length < 2 && !through.length) continue;
  const spread = Math.max(...list.map((e) => dist(e.p, c)));
  const off = Math.max(spread, ...through.map((t) => t.d));
  clusters.push({ c, list, through, misaligned: off > 0.05, count: list.length + through.length });
}

// 부풂: 그린 아스팔트(거리장) 중 곧은 띠 밖 넓이
const W = NX * P, H = NZ * P, curves = smoothRoads(ROADS.roads), baked = bakeRoads(curves, W, H, P);
for (const k of clusters) {
  const stubs = [...k.list.map((e) => ({ a: k.c, b: [k.c[0] + e.d[0] * R * 1.5, k.c[1] + e.d[1] * R * 1.5], hw: e.r.halfWidth })),
    ...k.through.map((t) => { const s = segNear(k.c, t.o); return { a: [s.q[0], s.q[1]], b: null, o: t.o, hw: t.o.halfWidth }; })];
  let excess = 0;
  for (let y = Math.floor((k.c[1] - R + HZ) * P); y <= Math.ceil((k.c[1] + R + HZ) * P); y++) for (let x = Math.floor((k.c[0] - R + HX) * P); x <= Math.ceil((k.c[0] + R + HX) * P); x++) {
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const px = (x + 0.5) / P - HX, pz = (y + 0.5) / P - HZ;
    if (Math.hypot(px - k.c[0], pz - k.c[1]) > R || baked.e[y * W + x] > 0) continue;
    const ok = stubs.some((s) => (s.b ? segD([px, pz], s.a, s.b) : segNear([px, pz], s.o).d) <= s.hw + 0.5);
    if (!ok) excess += 1 / (P * P);
  }
  k.excess = +excess.toFixed(1);
}
function segD(p, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)); return Math.hypot(p[0] - a[0] - dx * u, p[1] - a[1] - dz * u); }

// 물결치는 도로
const wavy = [];
for (const r of roads) {
  const t = [];
  for (let i = 1; i < r.points.length - 1; i++) {
    const a = r.points[i - 1], b = r.points[i], c = r.points[i + 1];
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cr) > 1e-3) t.push({ s: Math.sign(cr), p: b });
  }
  let flips = 0, at = null;
  for (let i = 2; i < t.length; i++) if (t[i].s !== t[i - 1].s && t[i - 1].s !== t[i - 2].s && dist(t[i].p, t[i - 2].p) < WAVE_SPAN) { flips++; at ||= t[i].p; }
  if (flips >= 2) wavy.push({ name: r.name, id: r.id, flips, at });
}

const near = (p) => { let best = null; for (const L of LANDMARKS) { const d = Math.hypot(L.x - p[0], L.z - p[1]); if (!best || d < best.d) best = { d, id: L.id }; } return `${best.id} ${best.d.toFixed(0)}칸`; };
const bad = clusters.filter((k) => k.misaligned || k.excess >= EXCESS);
const messy = bad.filter((k) => k.count >= 3);
const score = (k) => k.excess + (k.misaligned ? 2 : 0) + k.count;
const top = bad.slice().sort((a, b) => score(b) - score(a)).slice(0, 5);
const summary = { clusters: clusters.length, misaligned: clusters.filter((k) => k.misaligned).length, bloated: clusters.filter((k) => k.excess >= EXCESS).length, messy3plus: messy.length, wavyRoads: wavy.length };
if (process.argv.includes('--json')) { console.log(JSON.stringify({ summary, top: top.map((k) => ({ x: +k.c[0].toFixed(1), z: +k.c[1].toFixed(1), count: k.count, excess: k.excess, misaligned: k.misaligned })) })); process.exit(0); }
console.log(`교차로 무리 ${summary.clusters} · 어긋남 ${summary.misaligned} · 부풂(${EXCESS}칸² 이상) ${summary.bloated} · 끝 3개 이상 몰린 문제 교차로 ${summary.messy3plus} · 물결치는 도로 ${summary.wavyRoads}`);
for (const k of top) console.log(`  (${k.c[0].toFixed(1)}, ${k.c[1].toFixed(1)}) 끝 ${k.count}개 · 부풂 ${k.excess}칸² · ${k.misaligned ? '어긋남' : '한 점'} · ${near(k.c)} · ${[...new Set([...k.list.map((e) => e.r.name), ...k.through.map((t) => t.o.name)])].slice(0, 4).join('/')} → __game.warp(${k.c[0].toFixed(1)}, ${k.c[1].toFixed(1)})`);
for (const w of wavy.slice(0, 5)) console.log(`  물결: ${w.name}#${w.id} 꺾임 뒤집힘 ${w.flips}번 · (${w.at[0].toFixed(1)}, ${w.at[1].toFixed(1)}) → __game.warp(${w.at[0].toFixed(1)}, ${w.at[1].toFixed(1)})`);


// ---------- 유형별 문제 (판정을 칠한 지도 기준) ----------
//  1) 막다른 차도 끝 · 2) 되접힌 꼭짓점 · 4차선 토막 · 보행 다리에 닿는 차도 끝: src/game/roadQuality.js (테스트와 같은 기준)
//  3) 도로와 안 맞는 건널목·차도 칸: 어느 도로도 지나지 않는 강변 건널목 무리 · 판정 차도 칸에 안 붙은 옛 차도 칸(T.ROAD)
//  4) 차도용 작은 다리 무리 (아스팔트 상판으로 그려지는지 화면에서 확인)
//  5) 차선 없는 4칸 이상 아스팔트: 경계에서 1.8칸 넘게 안쪽(폭 약 4칸 이상)인데 차선이 없는 곳 (교차로 원 밖) 덩어리
{
  const { SeoulMap: SM, T: TT, EX: EXX } = await import('../src/game/seoulMap.js');
  const { rasterizeRoad } = await import('../src/game/roadData.js');
  const { laneStops, junctions: juncs, LANE_CODE } = await import('../src/game/roadNetwork.js');
  const m = new SM(), N = NX * NZ, tk = (x, z) => Math.floor(z + HZ) * NX + Math.floor(x + HX);
  const issues = [], add = (kind, x, z, what) => issues.push({ kind, x, z, what });
  const all = ROADS.roads;
  // 1)·2)·4) 판정은 roadQuality.js (roads.json 을 만들 때·테스트와 같은 기준)
  const Q = await import('../src/game/roadQuality.js');
  const WHY = { sea: '바다·한강 앞', stream: '지천 앞', site: '랜드마크·공원 부지 앞', rail: '선로 예약대 앞', plain: '그냥 끝남', outside: '지도 밖' };
  for (const d of Q.deadEnds(m, all)) add(`막다른 끝(${WHY[d.why]})`, d.p[0], d.p[1], `${d.road.name}#${d.road.id}`);
  for (const h of Q.hairpins(all)) add('차선 파편(되접힘)', h.p[0], h.p[1], `${h.road.name}#${h.road.id}`);
  for (const f of Q.shortFourLane(all)) add('차선 없는 4차선 토막(6칸 미만)', f.p[0], f.p[1], `${f.road.name}#${f.road.id}`);
  for (const f of Q.endsAtFootbridge(m, all)) add('차도 끝이 보행 다리에 닿음', f.p[0], f.p[1], `${f.road.name}#${f.road.id}`);
  // 3) 건널목·옛 차도 칸
  const rast = new Uint8Array(N); for (const r of all) for (const k of rasterizeRoad({ ...r, halfWidth: r.halfWidth + 1 })) rast[k] = 1;
  const seen = new Uint8Array(N);
  const flood = (s, ok) => { const q = [s]; seen[s] = 1; for (let h = 0; h < q.length; h++) for (const d of [1, -1, NX, -NX]) { const j = q[h] + d; if (j >= 0 && j < N && !seen[j] && ok(j)) { seen[j] = 1; q.push(j); } } return q; };
  for (let k = 0; k < N; k++) if (!seen[k] && m.express[k] === EXX.CROSS) { const g = flood(k, (j) => m.express[j] === EXX.CROSS); if (!g.some((j) => rast[j])) add('도로 없는 건널목', (g[0] % NX) + 0.5 - HX, ((g[0] / NX) | 0) + 0.5 - HZ, `${g.length}칸`); }
  for (let k = 0; k < N; k++) if (!seen[k] && m.tile[k] === TT.ROAD && !m.roadClass[k] && m.express[k] === EXX.NONE && m.zone[k] !== 1) {
    const g = flood(k, (j) => m.tile[j] === TT.ROAD && !m.roadClass[j] && m.express[j] === EXX.NONE);
    if (!g.some((j) => [1, -1, NX, -NX].some((d) => m.roadClass[j + d]))) add('홀로 남은 옛 차도 칸', (g[0] % NX) + 0.5 - HX, ((g[0] / NX) | 0) + 0.5 - HZ, `${g.length}칸`);
  }
  // 4) 차도 ↔ 보행 다리
  seen.fill(0);
  for (let k = 0; k < N; k++) if (!seen[k] && m.tile[k] === TT.BRIDGE && m.bkind[k] === 2) {
    const g = flood(k, (j) => m.tile[j] === TT.BRIDGE && m.bkind[j] === 2), road = g.filter((j) => m.roadClass[j]).length;
    const c = [(g[0] % NX) + 0.5 - HX, ((g[0] / NX) | 0) + 0.5 - HZ];
    if (road) add('차도용 작은 다리', c[0], c[1], `${g.length}칸 중 차도 ${road}`);
  }
  // 5) 차선 없는 넓은 아스팔트
  const sm = smoothRoads(all), J = juncs(sm), inJ = (x, z) => J.some(([jx, jz, r]) => Math.hypot(x - jx, z - jz) <= r);
  const wide = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (baked.e[i] <= -1.8 && baked.lane[i] === LANE_CODE.none && !inJ((x + 0.5) / P - HX, (y + 0.5) / P - HZ)) wide[i] = 1; }
  const ws = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (wide[i] && !ws[i]) {
    const q = [i]; ws[i] = 1;
    for (let h = 0; h < q.length; h++) for (const d of [1, -1, W, -W]) { const j = q[h] + d; if (j >= 0 && j < W * H && wide[j] && !ws[j]) { ws[j] = 1; q.push(j); } }
    if (q.length >= 4 * P * P) { const c = q[q.length >> 1]; add('차선 없는 넓은 아스팔트', (c % W + 0.5) / P - HX, ((c / W) | 0) / P - HZ, `${(q.length / (P * P)).toFixed(0)}칸²`); }
  }
  const byKind = {}; for (const it of issues) byKind[it.kind] = (byKind[it.kind] || 0) + 1;
  console.log('\n유형별:', Object.entries(byKind).map(([k, v]) => `${k} ${v}`).join(' · '));
  // 문제가 많이 몰린 곳 (반경 8칸 안 문제 수)
  const spots = issues.map((it) => ({ ...it, n: issues.filter((o) => Math.hypot(o.x - it.x, o.z - it.z) <= 8).length })).sort((a, b) => b.n - a.n);
  const picked = []; for (const s of spots) { if (picked.length >= 5) break; if (picked.every((p) => Math.hypot(p.x - s.x, p.z - s.z) > 16)) picked.push(s); }
  for (const s of picked) console.log(`  (${s.x.toFixed(1)}, ${s.z.toFixed(1)}) 문제 ${s.n}개 · ${near([s.x, s.z])} · ${issues.filter((o) => Math.hypot(o.x - s.x, o.z - s.z) <= 8).map((o) => o.kind).join(', ')} → __game.warp(${s.x.toFixed(1)}, ${s.z.toFixed(1)})`);
  if (process.argv.includes('--list')) for (const it of issues) console.log(`    ${it.kind} (${it.x.toFixed(1)}, ${it.z.toFixed(1)}) ${it.what}`);
}
