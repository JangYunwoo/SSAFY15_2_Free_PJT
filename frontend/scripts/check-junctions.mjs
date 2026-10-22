// 교차로 점검: 도로 끝이 한 점에서 만나지 않는 곳 · 아스팔트가 부푼 곳 · 물결치는 도로
//  node scripts/check-junctions.mjs [--json]
//  - 교차로 무리·부풂·물결·잇는 길 꺾임·막다른 끝 등 판정은 src/game/roadQuality.js (테스트와 같은 기준)
//  게임 콘솔에서 window.__game.warp(x, z) 로 가 볼 수 있게 좌표를 같이 찍음
import { LANDMARKS } from '../src/game/seoulMap.js';
import { HX, HZ, NX, NZ } from '../src/game/mapConst.js';
import { smoothRoads, bakeRoads } from '../src/game/roadNetwork.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };

const Q0 = await import('../src/game/roadQuality.js');
const roads = ROADS.roads;
// 교차로 무리·부풂·물결·잇는 길 꺾임: src/game/roadQuality.js (roads.json 을 만들 때·tests/roadQuality.test.js 와 같은 기준)
const clusters = Q0.junctionClusters(roads).map((k) => ({ ...k, excess: +Q0.bloatAt(roads, k.node).toFixed(1) }));
const bad = clusters.filter((k) => (k.misaligned && k.count >= 3) || k.excess > Q0.BLOAT_MAX);
const wavyList = Q0.wavy(roads), turns = Q0.linkTurns(roads);
const summary = { clusters: clusters.length, misaligned: clusters.filter((k) => k.misaligned).length, messy3plus: clusters.filter((k) => k.misaligned && k.count >= 3).length,
  bloated: clusters.filter((k) => k.excess > Q0.BLOAT_MAX).length, wavyRoads: wavyList.length, sharpLinks: turns.sharp.length, zigzagLinks: turns.zigzag.length };
const near = (p) => { let best = null; for (const L of LANDMARKS) { const d = Math.hypot(L.x - p[0], L.z - p[1]); if (!best || d < best.d) best = { d, id: L.id }; } return `${best.id} ${best.d.toFixed(0)}칸`; };
const top = bad.slice().sort((a, b) => b.excess + b.count - a.excess - a.count).slice(0, 5);
if (process.argv.includes('--json')) { console.log(JSON.stringify({ summary })); process.exit(0); }
console.log(`교차로 무리 ${summary.clusters} · 어긋남 ${summary.misaligned} · 끝 3개 이상 몰린 문제 교차로 ${summary.messy3plus} · 부풂(나란히 겹침 ${Q0.BLOAT_MAX}칸² 초과) ${summary.bloated} · 물결치는 도로 ${summary.wavyRoads} · 120° 넘게 꺾인 잇는 길 ${summary.sharpLinks} · 방향이 ${Q0.MAX_TURNS}번 넘게 바뀌는 잇는 길 ${summary.zigzagLinks}`);
for (const k of top) console.log(`  (${k.node[0].toFixed(1)}, ${k.node[1].toFixed(1)}) 끝 ${k.count}개 · 부풂 ${k.excess}칸² · ${k.misaligned ? '어긋남' : '한 점'} · ${near(k.node)} → __game.warp(${k.node[0].toFixed(1)}, ${k.node[1].toFixed(1)})`);
for (const w of wavyList.slice(0, 5)) console.log(`  물결: ${w.road.name}#${w.road.id} (${w.p[0].toFixed(1)}, ${w.p[1].toFixed(1)}) → __game.warp(${w.p[0].toFixed(1)}, ${w.p[1].toFixed(1)})`);
const P = 4, W = NX * P, H = NZ * P, baked = bakeRoads(smoothRoads(roads), W, H, P);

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
