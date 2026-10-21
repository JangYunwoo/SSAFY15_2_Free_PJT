// ============================================================
//  시멘트 차량도로망 계획 (순수 데이터 — DOM/three 없이 동작, node --test 로 검사)
//  필수 앵커(다리 양끝·역 출구·랜드마크 출입구·구 중심·외곽) → 선로 입체교차 포털 → 후보 간선(k-최근접)
//  → 차수 제한 최소 신장 트리 → 커버리지 앵커 → 우회·막다른 길 보조 간선 → 칸 단위 A* 로 도로 타일
//  선로 예약대(railReserve)는 포털 개구부 말고는 절대 지나가지 않음
// ============================================================
import { NX, NZ, NX0, HX, HZ, T, WK, ZN, EX, RC, W, WORLD_SCALE } from './mapConst.js';
import { DIRS, gridPath, labelRegions } from './gridSearch.js';

export { DIRS, gridPath, labelRegions };

const N = NX * NZ;
// 추가된 동쪽 외해에는 도로가 없고, 강원 섬도 교통 계획 이후에 칠한다.
const ROAD_NX = Math.round(NX0 * WORLD_SCALE);
// 차선 1개 = 1칸(차 폭 0.75 + 여유). 동네길(LOCAL) 2차선 = 2칸, 큰길(ARTERIAL) 4차선 = 4칸
export const LANES = [0, 2, 4];                                                       // roadClass → 차선 수
export const HALF = [0, 0.95, 1.95];                                                  // roadClass → 반폭 (칸)
const NARROW_HALF = 0.5;  // 2칸 자리가 끝내 없을 때만 쓰는 1칸 길 (narrowEdges 로 셈, 지금 지도는 0개가 목표)
export const CAR_HALF = 0.5; // 차 한 대가 설 수 있는지 볼 때의 반폭 (차선 수와 무관)
export const ROAD_LIMITS = {
  maxAnchors: 96, maxCoverage: 48, kStart: 3, kMax: 6, maxDegree: 4, maxJunctions: 8,
  detourRatio: 1.6, deadEndRounds: 12, maxDeadEnd: 0.15, coverRadius: W(8), coverTarget: 0.95, // 거리(칸)는 섬 넓히기 배율만큼
  minPortals: 4, maxPortals: 8, portalGap: W(14), portalReselect: 3,
};
const ASTAR_W = 1.5;        // 도로 A* 휴리스틱 배수 (조금 욕심내서 빨리 찾음 · 결과는 여전히 결정적)
const REUSE = 0.6;            // 이미 깐 도로 위는 싸게 (갈래가 모여 교차로가 생김)
const COST = { grass: 1, sand: 4, path: 3, forest: 4, stream: 12, smallBridge: 2, hanBridge: 1 };
export const BIG_REGION = Math.round(300 * WORLD_SCALE ** 2);       // 이보다 작은 땅 조각(강가 자투리·선로와 해안 사이 틈)엔 앵커를 두지 않음
const TERMINAL = new Set(['door', 'station', 'edge']); // 차수 1이어도 되는 종점
const MAJOR = new Set(['bridge', 'gu', 'edge']);       // 간선도로(ARTERIAL)로 잇는 앵커

const tx = (k) => k % NX, tz = (k) => (k / NX) | 0;
const cx = (k) => tx(k) + 0.5 - HX, cz = (k) => tz(k) + 0.5 - HZ;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// ---------- 지천 다리 금지 칸: 기존 지형 계약 (scripts/check-terrain.mjs) ----------
//  청계천 흥인지문·광화문 구간, 창포원 옛 T자 다리 자리, 면허시험장 서쪽 물길은 물로 남겨야 함
const STREAM_KEEP = [[3, 34, -1, 1], [46, 49, -93, -89], [44, 47, -84, -83], [45, 47, -78, -77]]
  .map(([x0, x1, z0, z1]) => [Math.floor(W(x0)), Math.ceil(W(x1)), Math.floor(W(z0)), Math.ceil(W(z1))]); // 넓히기 전 좌표 → 넓힌 칸
export function streamGuard() {
  const out = new Uint8Array(N);
  for (const [x0, x1, z0, z1] of STREAM_KEEP) {
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) out[(z + HZ) * NX + (x + HX)] = 1;
  }
  return out;
}

// 도로를 깔 수 있는 칸의 비용 (Infinity = 금지)
export function roadBaseCost(m, reserve, guard = streamGuard()) {
  const c = new Float32Array(N);
  c.fill(Infinity);
  for (let z0 = 0; z0 < NZ; z0++) for (let x0 = 0; x0 < ROAD_NX; x0++) {
    const k = z0 * NX + x0;
    const t = m.tile[k], z = m.zone[k], ex = m.express[k];
    let v;
    if (reserve[k]) v = Infinity;
    else if (t === T.WATER) v = m.wk[k] === WK.STREAM && !guard[k] ? COST.stream : Infinity;
    else if (t === T.BRIDGE) v = m.bkind[k] === 1 ? COST.hanBridge : ex === EX.ROAD ? Infinity : COST.smallBridge;
    else if (z === ZN.LANDMARK || (z === ZN.PARK && t !== T.ROAD)) v = Infinity; // 공원 안은 다리 진입로만
    else if (ex === EX.ROAD) v = Infinity;
    else if (ex === EX.CROSS || t === T.ROAD) v = REUSE;
    else if (t === T.SAND) v = COST.sand;
    else if (t === T.PATH) v = COST.path;
    else if (z === ZN.FOREST) v = COST.forest;
    else v = COST.grass;
    c[k] = v;
  }
  return c;
}

// 노드 → 중심선 점 (칸 좌표): 칸 남동 모서리 (짝수 칸 폭이 칸 경계에 걸치게) · 1칸 비상 길만 칸 가운데
//  중앙선이 칸 경계에 놓여서 2차선은 칸 하나씩, 4차선은 칸 둘씩 한 방향
const nodePoint = (k, narrow) => { const o = narrow ? 0.5 : 1; return [tx(k) + o, tz(k) + o]; };
// 노드 칸 k 에서 도로가 차지하는 정사각 블록 (칸 오프셋 lo..hi): LOCAL 2×2, ARTERIAL 4×4
export const BLOCK = [null, [0, 1], [-1, 2]];
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const u = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - ax - dx * u, pz - az - dz * u);
}
// 중심선 polyline 에서 타일 중심까지 최단거리가 반폭 이하인 칸만 도로 (렌더·안전 마스크와 같은 공식)
export function rasterize(path, cls, narrow = false) {
  if (!narrow && cls === RC.LOCAL && unitSteps(path)) return blockUnion(path);
  const hw = narrow ? NARROW_HALF : HALF[cls], out = new Set();
  const pts = path.map((k) => nodePoint(k, narrow));
  const segs = pts.length === 1 ? [[pts[0], pts[0]]] : pts.slice(1).map((p, i) => [pts[i], p]);
  for (const [[ax, az], [bx, bz]] of segs) {
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - hw - 1)), x1 = Math.min(NX - 1, Math.ceil(Math.max(ax, bx) + hw));
    const z0 = Math.max(0, Math.floor(Math.min(az, bz) - hw - 1)), z1 = Math.min(NZ - 1, Math.ceil(Math.max(az, bz) + hw));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (segDist(x + 0.5, z + 0.5, ax, az, bx, bz) <= hw + 1e-9) out.add(z * NX + x);
  }
  return Int32Array.from([...out].sort((a, b) => a - b));
}
// 2차선(반폭 0.95, 중심선이 칸 모서리)에서 한 칸씩 걷는 길은 노드마다 2×2 블록을 합친 것과 같음 (모서리 원·대각선 띠가 이웃 블록 안에 들어감)
const unitSteps = (path) => { for (let i = 1; i < path.length; i++) if (Math.abs(tx(path[i]) - tx(path[i - 1])) > 1 || Math.abs(tz(path[i]) - tz(path[i - 1])) > 1) return false; return true; };
function blockUnion(path) {
  const out = new Set();
  for (const k of path) { const x = tx(k), z = tz(k); for (let dz = 0; dz <= 1; dz++) for (let dx = 0; dx <= 1; dx++) if (x + dx < NX && z + dz < NZ) out.add(k + dz * NX + dx); }
  return Int32Array.from([...out].sort((a, b) => a - b));
}
// 대각선 한 걸음 → 가로 한 칸 + 세로 한 칸 (1칸 폭 도로가 끊김 없이 4방향으로 이어짐 · gridPath 의 대각선 규칙이 두 칸 다 통과 가능함을 보장)
export const staircase = (path) => {
  const out = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if (tx(a) !== tx(b) && tz(a) !== tz(b)) out.push(tz(a) * NX + tx(b));
    out.push(b);
  }
  return out;
};
const pathLength = (path) => { let L = 0; for (let i = 1; i < path.length; i++) L += tx(path[i]) !== tx(path[i - 1]) && tz(path[i]) !== tz(path[i - 1]) ? Math.SQRT2 : 1; return L; };

// 가까운 칸부터 (거리, z, x) 순서로 훑는 오프셋
const RING = (() => { const out = []; const R = Math.ceil(W(16)); for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dz * dz <= R * R) out.push([dx, dz, Math.hypot(dx, dz)]); return out.sort((a, b) => a[2] - b[2] || a[1] - b[1] || a[0] - b[0]); })();
function snapTile(x, z, ok, maxR = W(16)) {
  const bx = Math.floor(x + HX), bz = Math.floor(z + HZ);
  for (const [dx, dz, d] of RING) {
    if (d > maxR) break;
    const nx = bx + dx, nz = bz + dz;
    if (nx < 0 || nz < 0 || nx >= NX || nz >= NZ) continue;
    if (ok(nz * NX + nx)) return nz * NX + nx;
  }
  return -1;
}

// 선분이 한강·바다 물(다리 포함)을 지나는지 → 강 건너 잇기는 한강 다리 고정 간선만
const waterMemo = new WeakMap(); // 앵커 쌍 → 한강·바다를 건너는지 (같은 계획 안에서만 재사용)
function crossesBigWater(m, a, b) {
  if (a.id !== undefined && b.id !== undefined) {
    let memo = waterMemo.get(m); if (!memo) waterMemo.set(m, (memo = new Map()));
    const kk = a.id < b.id ? a.id * 4096 + b.id : b.id * 4096 + a.id;
    if (!memo.has(kk)) memo.set(kk, crossesBigWaterRaw(m, a, b));
    return memo.get(kk);
  }
  return crossesBigWaterRaw(m, a, b);
}
function crossesBigWaterRaw(m, a, b) {
  const steps = Math.ceil(dist(a, b) / 0.5), ax = a.x + HX, az = a.z + HZ, dx = b.x - a.x, dz = b.z - a.z;
  for (let j = 1; j < steps; j++) {
    const u = j / steps, x = Math.floor(ax + dx * u), z = Math.floor(az + dz * u);
    if (x < 0 || z < 0 || x >= NX || z >= NZ) return true;
    const w = m.wk[z * NX + x];
    if (w === WK.HAN || w === WK.OUT) return true;
  }
  return false;
}
function segCross(a, b, c, d) {
  const r = [b.x - a.x, b.z - a.z], s = [d.x - c.x, d.z - c.z], den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null;
  const u = ((c.x - a.x) * s[1] - (c.z - a.z) * s[0]) / den, v = ((c.x - a.x) * r[1] - (c.z - a.z) * r[0]) / den;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? u : null;
}

class DSU {
  constructor(n) { this.p = Array.from({ length: n }, (_, i) => i); }
  grow(n) { while (this.p.length < n) this.p.push(this.p.length); }
  find(a) { while (this.p[a] !== a) { this.p[a] = this.p[this.p[a]]; a = this.p[a]; } return a; }
  join(a, b) { a = this.find(a); b = this.find(b); if (a === b) return false; if (a < b) this.p[b] = a; else this.p[a] = b; return true; }
}

export class RoadPlanError extends Error {
  constructor(msg, metrics, blame) { super(`도로 계획 실패: ${msg}${metrics ? ` · ${JSON.stringify(metrics)}` : ''}`); this.metrics = metrics; this.blame = blame; }
}

// ============================================================
//  planRoads: 지도(m)를 바꾸지 않고 도로 계획만 돌려줌 (transportPlan.js 가 지도에 칠함)
//  rail = { reserve, samples, baseTop, stations:[{ sample }], ... }
// ============================================================
export function planRoads(m, rail, { banPortals = new Set() } = {}) {
  const phaseMs = {}; let lapT = performance.now();
  const lap = (name) => { const t = performance.now(); phaseMs[name] = +(t - lapT).toFixed(1); lapT = t; };
  const L = ROAD_LIMITS;
  const cost = Float32Array.from(rail.cost ?? roadBaseCost(m, rail.reserve));
  const fin = (k) => cost[k] < Infinity;
  const regions = rail.regions ?? labelRegions(fin);
  const regionOf = (k) => regions.label[k];
  const bigRegion = (k) => regionOf(k) >= 0 && regions.size[regionOf(k)] >= BIG_REGION;
  const anchorOk = (k) => fin(k) && m.tile[k] !== T.WATER && m.tile[k] !== T.BRIDGE && bigRegion(k);
  const roadClass = new Uint8Array(N), portalMask = new Uint8Array(N), allowed = new Uint8Array(N);
  const anchors = [], edges = [];
  const counts = { required: 0, portal: 0, junction: 0, cover: 0 };

  // ---------- 1) 필수 앵커 ----------
  const addAnchor = (type, k, { force = false, name = '' } = {}) => {
    if (k < 0) throw new RoadPlanError(`${type} ${name} 앵커 자리를 못 찾음`);
    const a = { id: anchors.length, k, x: cx(k), z: cz(k), type, types: [type], name, region: regionOf(k) };
    if (!force) {
      const twin = anchors.find((b) => b.region === a.region && dist(a, b) < 2.5 && !['bridge', 'portal', 'skyway'].includes(b.type));
      if (twin) { twin.types.push(type); return twin; }
    }
    anchors.push(a);
    return a;
  };
  const isTerminal = (a) => a.types.some((t) => TERMINAL.has(t)) && !a.types.some((t) => t === 'bridge' || t === 'portal' || t === 'skyway');
  const fixed = (a, b, cls, tiles, kind) => {
    const e = { id: edges.length, a: a.id, b: b.id, cls, tiles: Int32Array.from(tiles), len: dist(a, b), fixed: kind };
    edges.push(e);
    return e;
  };
  // 한강 다리 양끝: 상판 끝에서 가운데 줄을 따라 진입로가 끊기지 않는 데까지 (지천·강변도로에서 멈춤)
  for (const b of m.bridgeInfo) {
    const col = Math.floor(b.x0 + HX) + 2, ends = [], laid = new Set(b.tiles); // 4차선 블록(-1..2)이 인도 안쪽 4칸에 맞는 줄
    for (const [z0, dir] of [[Math.floor(b.z0 + HZ), -1], [Math.floor(b.z1 + HZ) - 1, 1]]) {
      let last = -1;
      for (let z = z0, s = 0; s < W(24) && z >= 0 && z < NZ; z += dir, s++) {
        const k = z * NX + col;
        if (m.tile[k] === T.BRIDGE && m.bkind[k] === 1) continue;
        if (!laid.has(k) || !anchorOk(k)) break;
        last = k;
      }
      ends.push(last);
    }
    const n = addAnchor('bridge', ends[0], { force: true, name: b.name }), s = addAnchor('bridge', ends[1], { force: true, name: b.name });
    fixed(n, s, RC.ARTERIAL, b.tiles.filter((k) => m.tile[k] !== T.WATER && tz(k) >= tz(n.k) && tz(k) <= tz(s.k)), 'bridge');
  }
  if (m.skywayTiles?.length) {
    const ends = [m.skywayTiles[0], m.skywayTiles.at(-1)].map((k) => snapTile(cx(k), cz(k), (j) => m.skywayTiles.includes(j) && bigRegion(j)));
    if (ends.every((k) => k >= 0)) fixed(addAnchor('skyway', ends[0], { force: true }), addAnchor('skyway', ends[1], { force: true }), RC.LOCAL, m.skywayTiles, 'skyway');
  }
  for (const st of rail.stations) addAnchor('station', snapTile(st.exitX, st.exitZ, anchorOk, 4), { name: st.id });
  for (const d of m.doors) addAnchor('door', snapTile(d.x, d.z, anchorOk), { name: d.id });
  m.guCenters.forEach(([x, z], gi) => {
    const k = snapTile(x, z, (j) => anchorOk(j) && m.gu[j] === gi);
    if (k >= 0 && !anchors.some((b) => Math.hypot(b.x - cx(k), b.z - cz(k)) < W(8))) addAnchor('gu', k, { name: `gu${gi}` }); // 구 중심은 커버리지 힌트: 가까운 앵커가 있으면 생략
  });
  // 실제 육지 북·남·동·서 끝 (거주 가능 칸 중)
  const habitable = habitableMask(m);
  let ext = [-1, -1, -1, -1];
  for (let k = 0; k < N; k++) {
    if (!habitable[k] || !anchorOk(k)) continue;
    const x = tx(k), z = tz(k);
    if (ext[0] < 0) ext = [k, k, k, k];
    if (z < tz(ext[0])) ext[0] = k;
    if (z > tz(ext[1])) ext[1] = k;
    if (x > tx(ext[2])) ext[2] = k;
    if (x < tx(ext[3])) ext[3] = k;
  }
  const edgeAnchors = ext.map((k, i) => addAnchor('edge', k, { name: 'NSEW'[i] }));
  counts.required = anchors.length;
  if (counts.required > L.maxAnchors) throw new RoadPlanError(`필수 앵커 ${counts.required}개 (최대 ${L.maxAnchors})`);

  lap('anchors');
  // ---------- 2) 입체교차 포털 ----------
  const portals = selectPortals(m, rail, { cost, regions, bigRegion, anchors, banPortals });
  for (const p of portals) {
    for (const k of p.opening) portalMask[k] = 1;
    for (const k of p.line) allowed[k] = 1;
    const a = addAnchor('portal', p.ends[0], { force: true }), b = addAnchor('portal', p.ends[1], { force: true });
    p.edge = fixed(a, b, RC.LOCAL, p.line, 'portal');
    p.edge.portalSample = p.sample;
  }
  counts.portal = portals.length * 2;
  const sideOf = (a) => anchors.filter((b) => b.region === a.region);

  lap('portals');
  // ---------- 3) 후보 간선 (유클리드 k-최근접, 같은 땅 조각 · 한강/바다 안 건넘) ----------
  const cand = new Map(), key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const addCand = (a, b) => { const k = key(a.id, b.id); if (!cand.has(k)) cand.set(k, { a: Math.min(a.id, b.id), b: Math.max(a.id, b.id), w: dist(a, b) }); };
  // 가까운 순서로 k개 (한강·바다를 건너는 짝은 건너뜀). 물 검사는 필요한 만큼만
  const near = (a, list, k = Infinity) => {
    const out = [];
    const order = list.filter((x) => x.id !== a.id).map((x) => [(x.x - a.x) ** 2 + (x.z - a.z) ** 2, x.id, x]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    for (const [, , b] of order) {
      if (out.length >= k) break;
      if (!crossesBigWater(m, a, b)) out.push(b);
    }
    return out;
  };
  const fixedConnected = () => { const d = new DSU(anchors.length); for (const e of edges) d.join(e.a, e.b); return d; };
  let k = L.kStart;
  for (;; k++) {
    for (const a of anchors) for (const b of near(a, sideOf(a), k)) addCand(a, b);
    const d = fixedConnected();
    for (const c of cand.values()) d.join(c.a, c.b);
    if (anchors.every((a) => d.find(a.id) === d.find(0)) || k >= L.kMax) break;
  }
  // 그래도 갈라지면 성분 사이 가장 짧은 실행 가능 간선
  {
    const d = fixedConnected();
    for (const c of cand.values()) d.join(c.a, c.b);
    const extra = [];
    for (const a of anchors) for (const b of sideOf(a)) if (a.id < b.id && d.find(a.id) !== d.find(b.id) && !crossesBigWater(m, a, b)) extra.push({ a: a.id, b: b.id, w: dist(a, b) });
    extra.sort((p, q) => p.w - q.w || p.a - q.a || p.b - q.b);
    for (const c of extra) if (d.join(c.a, c.b)) addCand(anchors[c.a], anchors[c.b]);
    if (!anchors.every((a) => d.find(a.id) === d.find(0))) throw new RoadPlanError('후보 간선 그래프가 갈라짐 (포털 부족)', { portals: portals.length, k });
  }

  lap('candidates');
  // ---------- 4) 차수 제한 Kruskal (+ 갈라지면 junction 앵커로 간선 나누기) ----------
  const deg = () => { const d = new Array(anchors.length).fill(0); for (const e of edges) { d[e.a]++; d[e.b]++; } return d; };
  const tree = [];
  {
    const d = fixedConnected(), dg = deg();
    const sorted = [...cand.values()].sort((p, q) => p.w - q.w || p.a - q.a || p.b - q.b);
    const skipped = [];
    for (const c of sorted) {
      if (d.find(c.a) === d.find(c.b)) continue;
      if (dg[c.a] >= L.maxDegree || dg[c.b] >= L.maxDegree) { skipped.push(c); continue; }
      d.join(c.a, c.b); dg[c.a]++; dg[c.b]++; tree.push({ ...c });
    }
    for (let j = 0; !anchors.every((a) => d.find(a.id) === d.find(0)); j++) {
      if (j >= L.maxJunctions) throw new RoadPlanError('junction 8개로도 연결 안 됨');
      const c = skipped.find((s) => d.find(s.a) !== d.find(s.b));
      const u = dg[c.a] >= L.maxDegree ? c.a : c.b, v = u === c.a ? c.b : c.a;
      const split = tree.filter((t) => t.a === u || t.b === u).sort((p, q) => q.w - p.w || p.a - q.a || p.b - q.b)[0];
      const w = split.a === u ? split.b : split.a;
      const mid = { x: (anchors[u].x + anchors[w].x) / 2, z: (anchors[u].z + anchors[w].z) / 2 };
      const J = addAnchor('junction', snapTile(mid.x, mid.z, (q) => anchorOk(q) && regionOf(q) === anchors[u].region), { force: true });
      d.p.push(J.id); dg.push(0); counts.junction++;
      tree.splice(tree.indexOf(split), 1);
      for (const [p, q] of [[u, J.id], [J.id, w], [J.id, v]]) { tree.push({ a: Math.min(p, q), b: Math.max(p, q), w: dist(anchors[p], anchors[q]) }); d.join(p, q); }
      dg[J.id] = 3;
    }
  }

  lap('mst');
  // ---------- 5) 칸 A* 로 도로 깔기 ----------
  const okL = (q) => fin(q) || allowed[q] === 1;
  const costL = (q) => (allowed[q] ? REUSE : cost[q]);
  const wetL = (q) => m.tile[q] === T.WATER;
  // 노드 칸의 블록(BLOCK[cls]) 전체가 깔 수 있어야 함 · 비용은 블록 안 최댓값 · 블록에 물이 있으면 대각선 금지
  //  블록 가능 여부는 미리 계산해 두고, 칸이 금지로 바뀔 때(지천 다리 금지)만 그 주변을 다시 계산함
  const blockOf = (cls) => {
    const [lo, hi] = BLOCK[cls], offs = [];
    for (let dz = lo; dz <= hi; dz++) for (let dx = lo; dx <= hi; dx++) offs.push(dz * NX + dx);
    const D = Int32Array.from(offs), ok = new Uint8Array(N), wet = new Uint8Array(N);
    const calc = (q) => {
      const x = tx(q), z = tz(q);
      if (x + lo < 0 || z + lo < 0 || x + hi >= NX || z + hi >= NZ) { ok[q] = 0; return; }
      let v = 1, w = 0;
      for (let i = 0; i < D.length; i++) { const j = q + D[i]; if (!okL(j)) v = 0; if (m.tile[j] === T.WATER) w = 1; }
      ok[q] = v; wet[q] = w;
    };
    // 처음 계산: 칸 가능 여부를 한 번 표로 만들고, 2×2 는 네 칸, 4×4 는 2×2 네 개로 (16칸을 다 보지 않음)
    const base = cls === RC.LOCAL ? null : BL[RC.LOCAL];
    for (let z = 0; z < NZ; z++) for (let x = 0; x < ROAD_NX; x++) {
      const q = z * NX + x;
      if (x + lo < 0 || z + lo < 0 || x + hi >= NX || z + hi >= NZ) continue;
      if (!base) {
        const a = OK[q], b = OK[q + 1], c = OK[q + NX], d = OK[q + NX + 1];
        ok[q] = a & b & c & d; wet[q] = WET[q] | WET[q + 1] | WET[q + NX] | WET[q + NX + 1];
      } else {
        const p0 = q - NX - 1, p1 = q - NX + 1, p2 = q + NX - 1, p3 = q + NX + 1;
        ok[q] = base.ok[p0] & base.ok[p1] & base.ok[p2] & base.ok[p3]; wet[q] = base.wetA[p0] | base.wetA[p1] | base.wetA[p2] | base.wetA[p3];
      }
    }
    const costAt = (q) => { let c = 0; for (let i = 0; i < D.length; i++) { const v = costL(q + D[i]); if (v > c) c = v; } return c; };
    // 2×2 블록 비용은 표로 들고 있다가 칸 비용이 바뀔 때(도로를 깔 때·금지할 때) 그 칸을 품은 블록만 고침
    const bc = cls === RC.LOCAL ? new Float32Array(N) : null;
    if (bc) for (let z = 0; z < NZ; z++) for (let x = 0; x < ROAD_NX; x++) {
      const q = z * NX + x;
      if (ok[q]) bc[q] = costAt(q);
    }
    return {
      ok, wetA: wet,
      valid: (q) => ok[q] === 1,
      cost: bc ? (q) => bc[q] : costAt,
      costTouch: (j) => { if (!bc) return; for (let i = 0; i < D.length; i++) { const q = j - D[i]; if (q >= 0 && q < N && ok[q]) bc[q] = costAt(q); } },
      wet: (q) => wet[q] === 1,
      // 칸 j 가 금지로 바뀜 → j 를 블록에 품는 노드 칸만 다시
      touch: (j) => { for (let i = 0; i < D.length; i++) { const q = j - D[i]; if (q >= 0 && q < N) calc(q); } },
    };
  };
  const OK = new Uint8Array(N), WET = new Uint8Array(N);
  for (let z = 0; z < NZ; z++) for (let x = 0; x < ROAD_NX; x++) {
    const q = z * NX + x;
    OK[q] = okL(q) ? 1 : 0;
    WET[q] = m.tile[q] === T.WATER ? 1 : 0;
  }
  const BL = {};
  BL[RC.LOCAL] = blockOf(RC.LOCAL); BL[RC.ARTERIAL] = blockOf(RC.ARTERIAL);
  let narrowEdges = 0;
  const lay = (e) => {
    for (const q of e.tiles) {
      if (!fin(q) && !allowed[q]) throw new RoadPlanError(`도로 칸이 금지 칸을 지남 (${cx(q)}, ${cz(q)})`);
      if (roadClass[q] < e.cls) roadClass[q] = e.cls;
      if (cost[q] > REUSE) { cost[q] = REUSE; BL[RC.LOCAL].costTouch(q); }
    }
  };
  const classOf = (a, b) => (a.types.some((t) => MAJOR.has(t)) && b.types.some((t) => MAJOR.has(t))) || (dist(a, b) >= W(18) && ![a, b].some((x) => x.types.some((t) => t === 'door' || t === 'station' || t === 'cover')))
    ? RC.ARTERIAL : RC.LOCAL;
  const build = (ai, bi, want = classOf(anchors[ai], anchors[bi])) => {
    const a = anchors[ai], b = anchors[bi];
    if (a.region !== b.region) return null;
    let cls = want, path = null, narrow = false;
    // 끝점(출입구·역 출구 옆)은 블록이 다 비지 않아도 칸 하나만 깔 수 있으면 됨 → 넓은 길이 문 앞까지 와서 좁아짐
    const tryCls = (c) => { const B = BL[c]; return gridPath((q) => (q === a.k || q === b.k ? okL(q) : B.valid(q)), (q) => (q === a.k || q === b.k ? costL(q) : B.cost(q)), a.k, b.k, { weight: ASTAR_W, wet: B.wet }); };
    // 4차선 → 2차선 → (자리가 정말 없을 때만) 1칸 길
    if (cls === RC.ARTERIAL) path = tryCls(RC.ARTERIAL);
    if (!path) { cls = RC.LOCAL; path = tryCls(RC.LOCAL); }
    if (!path) { narrow = true; path = gridPath(okL, costL, a.k, b.k, { weight: ASTAR_W, wet: wetL }); }
    if (!path) throw new RoadPlanError(`A* 실패 ${a.type}#${a.id} → ${b.type}#${b.id}`);
    const tiles = rasterize(narrow ? staircase(path) : path, cls, narrow).filter((q) => okL(q)); // 끝점 블록에서 못 까는 칸만 빠짐
    return { id: -1, a: ai, b: bi, cls, narrow, path, tiles, len: pathLength(path) };
  };
  // 지천 다리: 도로가 새로 덮는 물 칸은 SeoulMap.pruneDeadEndBridges 와 같은 규칙(양쪽 둑)을 지금 바로 검사
  //  한쪽 둑에만 닿는 칸(물가를 스치는 넓은 도로 · 물길 끝 근처 건너기)은 금지 칸으로 바꾸고 그 간선만 다시 A*
  const roadWater = new Uint8Array(N);
  const small = (q) => roadWater[q] === 1 || (m.tile[q] === T.BRIDGE && m.bkind[q] === 2);
  const wetNow = (q) => m.tile[q] === T.WATER && !roadWater[q];
  const bankCount = (comp) => {
    let minX = NX, maxX = 0, minZ = NZ, maxZ = 0;
    const shore = new Set(), inComp = new Set(comp);
    for (const q of comp) {
      minX = Math.min(minX, tx(q)); maxX = Math.max(maxX, tx(q)); minZ = Math.min(minZ, tz(q)); maxZ = Math.max(maxZ, tz(q));
      for (let i = 0; i < 4; i++) {
        const x = tx(q) + DIRS[i][0], z = tz(q) + DIRS[i][1];
        if (x < 0 || z < 0 || x >= NX || z >= NZ) continue;
        const j = z * NX + x;
        if (!inComp.has(j) && !small(j) && !wetNow(j)) shore.add(j);
      }
    }
    const visited = new Set(), within = (x, z) => x >= minX - 3 && x <= maxX + 3 && z >= minZ - 3 && z <= maxZ + 3;
    let banks = 0;
    for (const first of shore) {
      if (visited.has(first)) continue;
      if (++banks >= 2) break;
      const queue = [first]; visited.add(first);
      for (let h = 0; h < queue.length; h++) {
        for (let i = 0; i < 4; i++) {
          const x = tx(queue[h]) + DIRS[i][0], z = tz(queue[h]) + DIRS[i][1];
          if (x < 0 || z < 0 || x >= NX || z >= NZ || !within(x, z)) continue;
          const j = z * NX + x;
          if (visited.has(j) || wetNow(j) || small(j) || m.tile[j] === T.BRIDGE) continue;
          visited.add(j); queue.push(j);
        }
      }
    }
    return banks;
  };
  const wetTry = (tiles) => {
    const fresh = [...tiles].filter(wetNow);
    if (!fresh.length) return [];
    for (const q of fresh) roadWater[q] = 1;
    const bad = [], seen = new Set();
    for (const q of fresh) {
      if (seen.has(q)) continue;
      const comp = [q]; seen.add(q);
      for (let h = 0; h < comp.length; h++) for (let i = 0; i < 4; i++) {
        const x = tx(comp[h]) + DIRS[i][0], z = tz(comp[h]) + DIRS[i][1];
        if (x < 0 || z < 0 || x >= NX || z >= NZ) continue;
        const j = z * NX + x;
        if (!seen.has(j) && small(j)) { seen.add(j); comp.push(j); }
      }
      if (bankCount(comp) < 2) for (const c of comp) if (roadWater[c] && fresh.includes(c)) bad.push(c);
    }
    if (bad.length) for (const q of fresh) roadWater[q] = 0;
    return bad;
  };
  let bannedWater = 0;
  const commit = (e) => {
    for (let tries = 0; ; tries++) {
      const bad = wetTry(e.tiles);
      if (!bad.length) break;
      if (tries >= 4) throw new RoadPlanError(`지천 다리가 한쪽 둑에만 닿음 (${cx(bad[0])}, ${cz(bad[0])})`);
      for (const q of bad) { cost[q] = Infinity; bannedWater++; BL[RC.LOCAL].touch(q); BL[RC.ARTERIAL].touch(q); BL[RC.LOCAL].costTouch(q); }
      e = build(e.a, e.b);
    }
    e.id = edges.length; edges.push(e); lay(e); if (e.narrow) narrowEdges++; return e;
  };
  for (const e of edges) {
    const bad = wetTry(e.tiles);
    if (bad.length) throw new RoadPlanError(`${e.fixed} 간선의 지천 다리가 한쪽 둑에만 닿음 (${cx(bad[0])}, ${cz(bad[0])})`, null, e.portalSample);
    lay(e);
  }
  tree.sort((p, q) => (classOf(anchors[q.a], anchors[q.b]) - classOf(anchors[p.a], anchors[p.b])) || p.w - q.w || p.a - q.a || p.b - q.b);
  for (const t of tree) commit(build(t.a, t.b));

  lap('tree');
  // ---------- 6) 커버리지: 도로에서 가장 먼 거주 가능 칸을 앵커로 (8칸 안 95%) ----------
  const far = new Int32Array(N).fill(1e9), q = new Int32Array(N);
  let covered = 0;
  const relax = (seeds) => {
    let qn = 0, h = 0;
    for (const s of seeds) if (far[s] > 0) { if (habitable[s] && far[s] > L.coverRadius) covered++; far[s] = 0; q[qn++] = s; }
    while (h < qn) {
      const k2 = q[h++], x = tx(k2), z = tz(k2), d2 = far[k2] + 1;
      for (let i = 0; i < 4; i++) {
        if ((i === 0 && x === NX - 1) || (i === 1 && x === 0) || (i === 2 && z === NZ - 1) || (i === 3 && z === 0)) continue;
        const j = k2 + (i === 0 ? 1 : i === 1 ? -1 : i === 2 ? NX : -NX);
        if (far[j] > d2) { if (habitable[j] && far[j] > L.coverRadius && d2 <= L.coverRadius) covered++; far[j] = d2; q[qn++] = j; }
      }
    }
  };
  const roadTiles = () => { const out = []; for (let k2 = 0; k2 < N; k2++) if (roadClass[k2]) out.push(k2); return out; };
  relax(roadTiles());
  const habitableCount = habitable.reduce((s, v) => s + v, 0);
  const coverage = () => covered / habitableCount;
  const spots = []; for (let k2 = 0; k2 < N; k2++) if (habitable[k2] && anchorOk(k2)) spots.push(k2);
  while (coverage() < L.coverTarget && counts.cover < L.maxCoverage) {
    let best = -1;
    for (const k2 of spots) if (best < 0 || far[k2] > far[best]) best = k2;
    if (best < 0 || far[best] <= L.coverRadius) break;
    const a = addAnchor('cover', best, { force: true }); counts.cover++;
    for (const b of near(a, sideOf(a), 2)) { const e = commit(build(a.id, b.id)); relax(e.tiles); cand.set(key(a.id, b.id), { a: Math.min(a.id, b.id), b: Math.max(a.id, b.id), w: dist(a, b) }); }
  }
  for (const a of anchors) for (const b of near(a, sideOf(a), k)) addCand(a, b);

  lap('coverage');
  // ---------- 7) 우회 줄이기: 그래프 거리 / 직선거리 > 1.6 인 후보 쌍에 보조 간선 ----------
  //  앵커 사이 그래프 거리는 Floyd 한 번 + 간선을 더할 때마다 O(n²) 갱신
  const n = anchors.length, D = new Float64Array(n * n).fill(Infinity);
  for (let i = 0; i < n; i++) D[i * n + i] = 0;
  for (const e of edges) { const w = Math.min(D[e.a * n + e.b], e.len); D[e.a * n + e.b] = D[e.b * n + e.a] = w; }
  for (let c = 0; c < n; c++) for (let i = 0; i < n; i++) {
    const dic = D[i * n + c]; if (dic === Infinity) continue;
    for (let j = 0; j < n; j++) { const v = dic + D[c * n + j]; if (v < D[i * n + j]) D[i * n + j] = v; }
  }
  const du = new Float64Array(n), dv = new Float64Array(n);
  const linkD = (u, v, w) => {
    for (let i = 0; i < n; i++) { du[i] = D[i * n + u]; dv[i] = D[i * n + v]; }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const via = Math.min(du[i] + w + dv[j], dv[i] + w + du[j]);
      if (via < D[i * n + j]) D[i * n + j] = via;
    }
  };
  const add = (e) => { commit(e); has.add(key(e.a, e.b)); relax(e.tiles); linkD(e.a, e.b, e.len); };
  const has = new Set(edges.map((e) => key(e.a, e.b)));
  const rejected = new Set();
  let detourAdded = 0;
  const pairs = [...cand.values()].filter((c) => anchors[c.a].region === anchors[c.b].region);
  for (let it = 0; it < 80; it++) {
    let worst = null;
    for (const c of pairs) {
      const kk = key(c.a, c.b);
      if (has.has(kk) || rejected.has(kk)) continue;
      const ratio = D[c.a * n + c.b] / Math.max(1, c.w);
      if (!worst || ratio > worst.ratio || (ratio === worst.ratio && (c.a < worst.a || (c.a === worst.a && c.b < worst.b)))) worst = { ...c, ratio };
    }
    if (!worst || worst.ratio <= L.detourRatio) break;
    const e = build(worst.a, worst.b), dg = deg();
    if (e.len / Math.max(1, worst.w) > L.detourRatio || dg[worst.a] >= 6 || dg[worst.b] >= 6) { rejected.add(key(worst.a, worst.b)); continue; }
    add(e); detourAdded++;
  }

  lap('detour');
  // ---------- 8) 막다른 정점: 비종점 차수 1 → 보조 간선으로 순환에 편입 ----------
  const deadEnds = () => { const d2 = deg(); return anchors.filter((a) => d2[a.id] <= 1 && !isTerminal(a)); };
  for (let round = 0; round < L.deadEndRounds && deadEnds().length; round++) {
    for (const v of deadEnds()) {
      const opts = near(v, sideOf(v)).filter((b) => !has.has(key(v.id, b.id)) && !rejected.has(key(v.id, b.id))).slice(0, 6)
        .map((b) => ({ b, ratio: D[v.id * n + b.id] / Math.max(1, dist(v, b)) })).sort((p, q2) => q2.ratio - p.ratio || p.b.id - q2.b.id);
      for (const o of opts) {
        const e = build(v.id, o.b.id);
        if (e.len / Math.max(1, dist(v, o.b)) > 2.2) { rejected.add(key(v.id, o.b.id)); continue; }
        add(e); break;
      }
    }
  }

  lap('deadEnds');
  // ---------- 결과 ----------
  const d2 = deg(), dead = deadEnds();
  const metrics = {
    anchorCount: anchors.length, requiredAnchors: counts.required, portalAnchors: counts.portal, junctions: counts.junction, coverageAnchors: counts.cover,
    candidateK: k, detourEdges: detourAdded, narrowEdges, bannedStreamTiles: bannedWater, edgeCount: edges.length,
    habitableCoveragePct: +(coverage() * 100).toFixed(2), deadEndCount: dead.length, deadEndRatio: +(dead.length / anchors.length).toFixed(4),
    maxDegree: Math.max(...d2),
    phaseMs,
  };
  if (coverage() < L.coverTarget) throw new RoadPlanError('거주 가능 육지 95%를 도로 8칸 안에 못 넣음', metrics);
  if (dead.length / anchors.length > L.maxDeadEnd) throw new RoadPlanError('막다른 정점 비율이 15%를 넘음', metrics);
  if (edgeAnchors.some((a) => !a)) throw new RoadPlanError('외곽 앵커 없음', metrics);
  return { roadClass, portalMask, portals, anchors, edges, habitable, coverField: far, metrics, isTerminal };
}

// 거주 가능 육지: 물·다리·모래·숲·랜드마크 보호구역·강변 자동차전용도로를 뺀 육지
export function habitableMask(m) {
  const out = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    const t = m.tile[k], z = m.zone[k];
    if (t === T.WATER || t === T.BRIDGE || t === T.SAND) continue;
    if (z === ZN.FOREST || z === ZN.LANDMARK || z === ZN.PARK || m.express[k] !== EX.NONE) continue;
    out[k] = 1;
  }
  return out;
}

// ============================================================
//  입체교차 포털 고르기: 선로 안팎을 잇는 수요가 큰 곧은 구간에서, 도로는 거의 직각으로 지면 통과
// ============================================================
export function selectPortals(m, rail, { cost, regions, bigRegion, anchors, banPortals = new Set() }) {
  const L = ROAD_LIMITS, { samples, baseTop, stationSamples, reserve, rampSamples, step } = rail;
  const n = samples.length, R = rampSamples;
  const fin = (k) => cost[k] < Infinity;
  const regionOf = (k) => regions.label[k];
  // 수요: 앵커 k-최근접 쌍 중 선로 반대편끼리 → 그 직선이 선로를 지나는 샘플 주변
  const demand = new Float64Array(n);
  const seen = new Set();
  for (const a of anchors) {
    const others = [];
    const order = anchors.filter((x) => x.id !== a.id).map((x) => [(x.x - a.x) ** 2 + (x.z - a.z) ** 2, x.id, x]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    for (const [, , b] of order) { if (others.length >= 4) break; if (!crossesBigWater(m, a, b)) others.push(b); }
    for (const b of others) {
      const kk = a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`;
      if (seen.has(kk) || a.region === b.region) continue;
      seen.add(kk);
      for (let i = 0; i < n; i++) {
        const u = segCross(a, b, samples[i], samples[(i + 1) % n]);
        if (u === null) continue;
        for (let d = -24; d <= 24; d++) demand[(i + d + n) % n] += 1 - Math.abs(d) / 25;
      }
    }
  }
  const turn = (i) => { let s = 0; for (let d = -R; d < R; d++) { const a = samples[(i + d + n) % n], b = samples[(i + d + 1 + n) % n]; s += Math.abs(Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz)); } return (s * 180) / Math.PI; };
  const cyc = (a, b) => { const d = Math.abs(a - b) % n; return Math.min(d, n - d); };
  const groundOk = (k) => m.tile[k] !== T.WATER && m.tile[k] !== T.BRIDGE && m.zone[k] !== ZN.LANDMARK && m.zone[k] !== ZN.PARK && m.express[k] === EX.NONE;
  const candidates = (maxTurn, stationGap) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      if (banPortals.has(i)) continue;
      const s = samples[i], nx = -s.tz, nz = s.tx;
      // 도로 방향: 선로 법선에 가장 가까운 8방향
      let best = null;
      for (const [dx, dz] of DIRS) { const l = Math.hypot(dx, dz), dot = Math.abs((dx * nx + dz * nz) / l); if (!best || dot > best.dot + 1e-9) best = { dx, dz, l, dot }; }
      const sin = best.dot, angle = (Math.asin(Math.min(1, sin)) * 180) / Math.PI;
      if (angle < 60) continue;
      const [ctx, ctz] = m.t(s.x, s.z), c = m.i(ctx, ctz);
      const half = Math.ceil((2 + HALF[RC.LOCAL] + 1) / sin); // 개구부 도로 방향 반길이 (world)
      const stepsOut = Math.ceil((half + 1) / best.l);
      const line = [], opening = [], centers = [];
      let ok = true;
      for (let j = -stepsOut; j <= stepsOut && ok; j++) {
        const x = ctx + j * best.dx, z = ctz + j * best.dz;
        if (!m.inb(x, z) || !m.inb(x, z - best.dz)) { ok = false; break; }
        centers.push(m.i(x, z));
        // 대각선 도로는 계단처럼 옆 칸을 하나 끼워 4방향으로 이어지게 (1칸 폭 도로가 모서리로만 닿지 않게)
        const steps = best.dx && best.dz && j > -stepsOut ? [[m.i(x, z - best.dz), j - 0.5], [m.i(x, z), j]] : [[m.i(x, z), j]];
        for (const [k, along] of steps) {
          if (reserve[k] ? !groundOk(k) || Math.abs(along) * best.l > half : !fin(k)) ok = false;
          line.push(k);
        }
      }
      if (!ok) continue;
      // 2차선으로 넓힘: 가운데 줄(계단 칸)을 칸 모서리 중심선으로 다시 칠함. 예약대 칸은 지면이어야 하고 개구부 안, 밖은 깔 수 있는 칸
      const ends = [line[0], line.at(-1)];
      const wide = rasterize(centers, RC.LOCAL); // 계단 칸 말고 곧은 중심 칸으로 (대각선 띠가 개구부 밖으로 안 나가게)
      const ux0 = best.dx / best.l, uz0 = best.dz / best.l;
      for (const k of wide) {
        const along = ((tx(k) + 0.5) - (ctx + 0.5)) * ux0 + ((tz(k) + 0.5) - (ctz + 0.5)) * uz0;
        if (reserve[k] ? !groundOk(k) || Math.abs(along) > half : !fin(k)) { ok = false; break; }
      }
      if (!ok) continue;
      line.length = 0; line.push(...wide);
      if (ends.some((k) => reserve[k] || !bigRegion(k)) || regionOf(ends[0]) === regionOf(ends[1])) continue;
      // 개구부: 도로 방향 |along| ≤ half, 법선 방향 |normal| ≤ 반폭+0.5 인 예약대 칸
      const ux = best.dx / best.l, uz = best.dz / best.l, ccx = ctx + 0.5, ccz = ctz + 0.5;
      for (let dz = -half - 1; dz <= half + 1; dz++) for (let dx = -half - 1; dx <= half + 1; dx++) {
        const x = ctx + dx, z = ctz + dz;
        if (!m.inb(x, z)) continue;
        const k = m.i(x, z), px = x + 0.5 - ccx, pz = z + 0.5 - ccz;
        if (!reserve[k] || Math.abs(px * ux + pz * uz) > half || Math.abs(-px * uz + pz * ux) > HALF[RC.LOCAL] + 1 + 1e-9) continue;
        if (!groundOk(k)) { ok = false; break; }
        opening.push(k);
      }
      if (!ok) continue;
      // 고가 평탄부: 도로 중심선에서 2.4 안의 샘플 → 그 앞뒤 R 샘플 비탈
      let P = 0;
      while (P < 40) {
        const a = samples[(i + P + 1) % n], b = samples[(i - P - 1 + n) % n];
        const lineD = (p) => Math.abs(-(p.x - (ccx - HX)) * uz + (p.z - (ccz - HZ)) * ux);
        if (lineD(a) >= 2.4 && lineD(b) >= 2.4) break;
        P++;
      }
      const span = P + R;
      let clean = true;
      for (let d = -span - R; d <= span + R && clean; d++) {
        const j = (i + d + n) % n;
        if (baseTop[j] > 0) clean = false;
        if (Math.abs(d) <= span) { const [x, z] = m.t(samples[j].x, samples[j].z), k = m.i(x, z); if (m.tile[k] === T.WATER || m.zone[k] === ZN.LANDMARK) clean = false; }
      }
      if (!clean) continue;
      if (stationSamples.some((st) => cyc(i, st) < span + stationGap)) continue;
      const tr = turn(i);
      if (tr > maxTurn) continue;
      out.push({ sample: i, tile: c, x: s.x, z: s.z, line, opening, ends, angleDeg: +angle.toFixed(1), plateau: P, turn: tr, demand: demand[i], regions: ends.map(regionOf) });
    }
    return out.sort((p, q) => q.demand - p.demand || p.turn - q.turn || tz(p.tile) - tz(q.tile) || tx(p.tile) - tx(q.tile));
  };
  const picked = [], gapOk = (c) => picked.every((p) => Math.hypot(p.x - c.x, p.z - c.z) >= L.portalGap);
  const anchorRegions = [...new Set(anchors.map((a) => a.region))].sort((a, b) => a - b);
  const d = new DSU(regions.size.length);
  const pick = (list) => {
    // 먼저 갈라진 땅 조각(선로 안·밖, 한강 남·북)을 잇는 포털부터, 그다음 수요 순
    for (const c of list) {
      if (picked.length >= L.maxPortals) break;
      if (d.find(c.regions[0]) !== d.find(c.regions[1]) && gapOk(c)) { picked.push(c); d.join(c.regions[0], c.regions[1]); }
    }
    for (const c of list) {
      if (picked.length >= L.maxPortals) break;
      if (!picked.includes(c) && gapOk(c)) picked.push(c);
    }
  };
  pick(candidates(12, 12));
  if (picked.length < L.minPortals || anchorRegions.some((r) => d.find(r) !== d.find(anchorRegions[0]))) pick(candidates(20, 6)); // 한 단계만 완화 (수요 낮은 역·급커브)
  if (picked.length < L.minPortals) throw new RoadPlanError(`입체교차 후보가 ${picked.length}곳뿐 (4곳 이상 필요)`);
  if (anchorRegions.some((r) => d.find(r) !== d.find(anchorRegions[0]))) throw new RoadPlanError('포털로도 선로 안팎이 다 이어지지 않음', { portals: picked.length });
  return picked.sort((p, q) => p.sample - q.sample);
}

// ---------- 차량 판정 (렌더와 무관) ----------
// 차 정상 속도 칸: 시멘트 도로(roadClass) · 광장 · 다리 · 강변도로. 황토 보행로(T.PATH)는 비포장 속도
export function isRoadSpeedTile(m, k) {
  if (k < 0 || k >= N) return false;
  const t = m.tile[k];
  return (m.roadClass?.[k] ?? 0) > RC.NONE || t === T.PLAZA || t === T.BRIDGE || m.express[k] !== EX.NONE;
}
// 차가 칸 k 에 반폭 halfWidth 로 설 수 있는지: 물·랜드마크·선로 예약(포털 개구부 제외)을 반폭+0.25 안에서 검사
export function isDrivableTile(m, plan, k, halfWidth = CAR_HALF) {
  const r = halfWidth + 0.25, x0 = tx(k), z0 = tz(k), R = Math.ceil(r);
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    if (Math.hypot(dx, dz) > r) continue;
    const x = x0 + dx, z = z0 + dz;
    if (x < 0 || z < 0 || x >= NX || z >= NZ) return false;
    const j = z * NX + x, t = m.tile[j];
    if (t === T.WATER) return false;
    if (m.zone[j] === ZN.LANDMARK || (m.zone[j] === ZN.PARK && t !== T.ROAD)) return false;
    if (plan.railReserve[j] && !plan.portalMask[j]) return false;
  }
  return true;
}
// 같은 8방향/대각선 규칙으로 연결성만 검사 → 칸 경로 또는 null. roadsOnly 면 시멘트 도로 칸만
export function findDriveRoute(m, plan, startK, goalK, { roadsOnly = false, halfWidth = CAR_HALF } = {}) {
  const valid = (k) => (k === startK || k === goalK || !roadsOnly || plan.roadClass[k] > RC.NONE) && isDrivableTile(m, plan, k, halfWidth);
  return gridPath(valid, () => 1, startK, goalK);
}
