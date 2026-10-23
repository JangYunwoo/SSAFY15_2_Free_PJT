import { CatmullRomCurve3, Vector3 } from 'three';
import { TRACK_SHAPE } from './kartConfig.js';

// ============================================================
//  카트 트랙 기하 (순수 평면 수학 · DOM 없음)
//  - 기존 CTRL · N=480 · 도로 폭 · 부스터 위치 그대로. Three.js 곡선은 샘플을 한 번 만들 때만 쓰고
//    그 뒤 질의는 전부 {x,z} 배열로 함 (Node 테스트에서 Vector3 없이 계산)
//  - 좌표: 앞 방향 = (sin h, cos h). 옆(normal) = (-t.z, t.x) — 렌더 리본과 같은 방향
// ============================================================

// 기능시험장 코스 느낌: 긴 직선 + 큰 곡선 + S자 구간 (반시계 방향)
export const CTRL = [[-26, -15], [0, -17], [24, -15], [31, -4], [27, 9], [14, 12], [7, 4], [-2, 11], [-11, 18], [-26, 15], [-33, 2]];
const START_NEAR = { x: -4, z: -16.8 }; // 출발선은 아래쪽 긴 직선 가운데
const WINDOW_BACK = 25, WINDOW_AHEAD = 40; // 지난 샘플 근처만 찾음 (트랙끼리 가까운 곳에서 건너뛰지 않게)
const GATE_WINDOW = 30; // gate 교차 때 카트의 추적 샘플이 gate 에서 이 안이어야 함 (순간이동 무효)

const wrap = (i, n) => ((i % n) + n) % n;

// def: 트랙 정의(kartTracks.js · shared/kart-tracks.json)의 중심선 제어점·출발 위치. 없으면 기존 초보 코스
//  arcDivisions: 곡선 길이표 해상도. 제어점이 많은 그린 서킷만 넘김 (기존 코스는 three 기본값 그대로 → 같은 중심선)
export function buildTrack(shape = TRACK_SHAPE, { ctrl = CTRL, startNear = START_NEAR, id = 'rookie', arcDivisions = null } = {}) {
  const N = shape.samples;
  const curve = new CatmullRomCurve3(ctrl.map(([x, z]) => new Vector3(x, 0, z)), true, 'centripetal');
  if (arcDivisions) curve.arcLengthDivisions = arcDivisions;
  const raw = curve.getSpacedPoints(N).slice(0, N).map((p) => ({ x: p.x, z: p.z }));
  let k0 = 0;
  raw.forEach((p, i) => { if (Math.hypot(p.x - startNear.x, p.z - startNear.z) < Math.hypot(raw[k0].x - startNear.x, raw[k0].z - startNear.z)) k0 = i; });
  const pts = raw.slice(k0).concat(raw.slice(0, k0));
  const tan = pts.map((p, i) => {
    const a = pts[wrap(i + 1, N)], b = pts[wrap(i - 1, N)], dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz);
    return { x: dx / d, z: dz / d };
  });
  const nrm = tan.map((t) => ({ x: -t.z, z: t.x }));
  const s = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) { const a = pts[i], b = pts[wrap(i + 1, N)]; s[i + 1] = s[i] + Math.hypot(b.x - a.x, b.z - a.z); }
  const len = s[N];
  // 샘플마다 접선 방향 변화 (부호 있음, rad) — 곡률 = dTheta / 간격
  const dTheta = tan.map((t, i) => { const u = tan[wrap(i + 1, N)]; return Math.atan2(t.x * u.z - t.z * u.x, t.x * u.x + t.z * u.z); });
  const track = { id, N, pts, tan, nrm, s, len, dTheta, shape };
  // 순서형 gate: finish(0번) + non-finish 8개를 고르게. gate 선분은 벽에서 벽까지
  const gateAt = (index, id) => {
    const p = pts[index], n = nrm[index], w = shape.wall;
    return { id, index, p, t: tan[index], a: { x: p.x - n.x * w, z: p.z - n.z * w }, b: { x: p.x + n.x * w, z: p.z + n.z * w } };
  };
  const C = shape.checkpoints;
  track.finish = gateAt(0, 'finish');
  track.gates = Array.from({ length: C }, (_, k) => gateAt(Math.round(((k + 1) * N) / (C + 1)), k));
  // ordered gate 의 arc 위치: [finish=0, g0..g7, finish=len]
  track.gateS = [0, ...track.gates.map((g) => s[g.index]), len];
  track.pads = shape.pads.map((index, id) => ({ id, index, p: pts[index] }));
  return track;
}

// 한 점을 중심선에 연속 투영 → { index, seg, u, s, lateral, dist, tangent }
//  hint: 지난번 index (없으면 전체 검색)
export function project(track, pos, hint = null) {
  const { N, pts } = track;
  let best = 0, bd = Infinity;
  const scan = (j) => { const p = pts[j], d = (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2; if (d < bd) { bd = d; best = j; } };
  if (hint == null) for (let j = 0; j < N; j++) scan(j);
  else for (let d = -WINDOW_BACK; d <= WINDOW_AHEAD; d++) scan(wrap(hint + d, N));
  // 이웃 두 선분 중 더 가까운 쪽에 수직 투영
  let out = null;
  for (const seg of [wrap(best - 1, N), best]) {
    const a = pts[seg], b = pts[wrap(seg + 1, N)], ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez;
    const u = Math.max(0, Math.min(1, ((pos.x - a.x) * ex + (pos.z - a.z) * ez) / L2));
    const qx = a.x + ex * u, qz = a.z + ez * u, d2 = (pos.x - qx) ** 2 + (pos.z - qz) ** 2;
    if (!out || d2 < out.d2) out = { seg, u, qx, qz, d2, ex, ez, L: Math.sqrt(L2) };
  }
  const tx = out.ex / out.L, tz = out.ez / out.L;
  const lateral = (pos.x - out.qx) * -tz + (pos.z - out.qz) * tx;
  return { index: best, seg: out.seg, u: out.u, s: track.s[out.seg] + out.u * out.L, lateral, dist: Math.abs(lateral), tangent: { x: tx, z: tz }, point: { x: out.qx, z: out.qz } };
}

// 노면 (옆 거리)
export function surfaceAt(track, dist) {
  const sh = track.shape;
  return dist <= sh.halfRoad ? 'asphalt' : dist <= sh.halfRoad + sh.curb ? 'curb' : 'grass';
}
export const onTrack = (surface) => surface !== 'grass';

// 벽: 바깥 수학 경계. 넘었으면 { normal(트랙 안쪽), depth, limitPoint } 아니면 null
export function wallContact(track, pos, proj) {
  const w = track.shape.wall;
  if (proj.dist <= w) return null;
  const sgn = Math.sign(proj.lateral), nx = -proj.tangent.z * sgn, nz = proj.tangent.x * sgn;
  return { normal: { x: -nx, z: -nz }, depth: proj.dist - w, limit: { x: proj.point.x + nx * w, z: proj.point.z + nz * w } };
}

// gate 교차: prev→cur 선분이 gate 선분과 만나면 진행 방향(+1)·역방향(-1), 아니면 0
export function gateCrossing(gate, prev, cur, kartIndex = null, N = TRACK_SHAPE.samples) {
  const d1x = cur.x - prev.x, d1z = cur.z - prev.z, d2x = gate.b.x - gate.a.x, d2z = gate.b.z - gate.a.z;
  const den = d1x * d2z - d1z * d2x;
  if (Math.abs(den) < 1e-12) return 0;
  const ox = gate.a.x - prev.x, oz = gate.a.z - prev.z;
  const t = (ox * d2z - oz * d2x) / den, u = (ox * d1z - oz * d1x) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return 0;
  if (kartIndex != null) { // 추적 샘플이 gate 근처가 아니면 무효 (멀리서 순간이동하듯 넘어온 것)
    const di = Math.abs(wrap(kartIndex - gate.index + N / 2, N) - N / 2);
    if (di > GATE_WINDOW) return 0;
  }
  const dir = d1x * gate.t.x + d1z * gate.t.z;
  return dir > 0 ? 1 : dir < 0 ? -1 : 0;
}

// 앞쪽 arc 거리 (wrap)
export function sampleAhead(track, s, ahead) {
  const L = track.len, target = (((s + ahead) % L) + L) % L;
  // s 배열 이진 탐색
  let lo = 0, hi = track.N;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (track.s[m] <= target) lo = m; else hi = m; }
  const u = (target - track.s[lo]) / (track.s[lo + 1] - track.s[lo]);
  const a = track.pts[lo], b = track.pts[wrap(lo + 1, track.N)], t = track.tan[lo], t2 = track.tan[wrap(lo + 1, track.N)];
  const tx = t.x + (t2.x - t.x) * u, tz = t.z + (t2.z - t.z) * u, tl = Math.hypot(tx, tz);
  return { index: lo, x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, tangent: { x: tx / tl, z: tz / tl } };
}

// s 에서 [from, to] m 앞까지 접선 방향 변화 합 (부호 있음·절대값)
export function headingChange(track, s, from, to) {
  const a = sampleAhead(track, s, from).index, b = sampleAhead(track, s, to).index, N = track.N;
  let signed = 0, abs = 0;
  for (let i = a; i !== b; i = wrap(i + 1, N)) { signed += track.dTheta[i]; abs += Math.abs(track.dTheta[i]); }
  return { signed, abs };
}

// 마지막 유효 gate 의 안전 복귀 자리 후보 (뒤쪽으로 순서대로) → [{x,z,heading,index}]
//  gateRef: track.finish 또는 track.gates[k]
export function respawnPoses(track, gateRef, candidates) {
  return candidates.map(([back, side]) => {
    const q = sampleAhead(track, track.s[gateRef.index], -1.5 + back);
    const nx = -q.tangent.z, nz = q.tangent.x;
    return { x: q.x + nx * side, z: q.z + nz * side, heading: Math.atan2(q.tangent.x, q.tangent.z), index: q.index };
  });
}

// 출발 격자 (출발선 뒤 2×2) — 기존 배치와 같음
export function gridPoses(track, count = 4) {
  return Array.from({ length: count }, (_, i) => {
    const back = 3 + Math.floor(i / 2) * 3.2, side = (i % 2 ? 1 : -1) * 1.4;
    const q = sampleAhead(track, 0, -back), nx = -q.tangent.z, nz = q.tangent.x;
    return { x: q.x + nx * side, z: q.z + nz * side, heading: Math.atan2(q.tangent.x, q.tangent.z), index: q.index };
  });
}

// 시험용 곧은 길 (같은 질의 함수가 그대로 동작) — 직선 가속·노면·드리프트·벽 fixture 에 씀
//  z 축을 따라 length m · 양 끝은 이어 붙이지 않음 (가운데에서만 씀)
export function buildStraight(length = 600, shape = TRACK_SHAPE) {
  const N = Math.round(length / 0.5), step = length / N;
  const pts = Array.from({ length: N }, (_, i) => ({ x: 0, z: -length / 2 + i * step }));
  const tan = pts.map(() => ({ x: 0, z: 1 })), nrm = tan.map((t) => ({ x: -t.z, z: t.x }));
  const s = new Float64Array(N + 1); for (let i = 0; i <= N; i++) s[i] = i * step;
  const sh = { ...shape, pads: [] };
  return { N, pts, tan, nrm, s, len: length, dTheta: new Array(N).fill(0), shape: sh, pads: [], gates: [], finish: null, gateS: [] };
}
