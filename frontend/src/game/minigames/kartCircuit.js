import { CUSTOM_TRACK_ID, buildTrackFromDef, validateTrack } from './kartTracks.js';

// ============================================================
//  내가 그린 서킷 (순수 평면 수학 · DOM 없음)
//  - 손으로 그린 닫힌 선 → 꼬임(자기 교차) 검사 → 월드 크기로 맞춤 → 매끈한 중심선 → 기존 트랙 검증(validateTrack)
//  - f1 프로젝트(TrackLayout · ProceduralTrack · circuitInfo)에서 가져온 규칙
//      · 레이아웃은 "닫힌 중심선 점 + 폭"만으로 정의, 첫 점 = 출발선이고 출발선은 가장 긴 직선 가운데
//      · centripetal Catmull-Rom + 점 개수에 맞춘 arcLengthDivisions (점이 많으면 기본 200 은 너무 거칢)
//      · 접선 변화를 ±k 샘플로 보고 5칸 평균한 곡률 → 코너 구간 분류
//      · 서킷 카드: 길이 · 코너 수 · 가장 긴 직선 · 난이도 1~5 (입문/중급/고급) · 성격 태그
//  - 그린 방향이 곧 달리는 방향. 서버 카탈로그에 없는 트랙이라 기록·보상은 남기지 않음 (kartTracks.isCustomTrack)
// ============================================================

// 카트 트랙 폭: 초보 코스 도로·연석 그대로, 벽만 조금 안쪽 (그린 선끼리 덜 떨어져도 되게)
export const CUSTOM_SHAPE = Object.freeze({ halfRoad: 3, curb: 0.6, wall: 6, checkpoints: 8, laps: 3 });
export const CIRCUIT_LIMITS = Object.freeze({
  targetLength: 260, // m — 기존 세 코스(176 · 266 · 315m)의 가운데쯤
  minLength: 150,
  maxWidth: 140, maxDepth: 100, // 배경 잔디(240×180) 안에 나무 띠까지 들어가는 크기
  sampleSpacing: 0.42, // m — 기존 코스 샘플 간격(0.37~0.44m)
  ctrlSpacing: 6, // m — 매끈하게 만든 선을 다시 이 간격으로 찍어 Catmull-Rom 제어점으로 씀
  maxScaleUp: 1.6, // 검증에 걸리면 이만큼까지 키워 봄 (최대 크기 안에서)
});
const STRAIGHT_RADIUS = 25; // 이보다 완만하면 직선 (부스터 · 출발선 자리)
const CORNER_RADIUS = 14; // 이보다 급하면 코너 (f1 KERB_RADIUS 260m 를 카트 크기로)
const MIN_POINTS = 12;

const wrap = (i, n) => ((i % n) + n) % n;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const toPts = (list) => list.map((p) => (Array.isArray(p) ? { x: p[0], z: p[1] } : { x: p.x, z: p.z ?? p.y }));

export function polyLength(pts, closed = true) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
  return closed && pts.length > 1 ? L + dist(pts[pts.length - 1], pts[0]) : L;
}

// 닫힌(또는 열린) 선을 같은 간격으로 다시 찍음
export function resample(pts, spacing, closed = true) {
  const src = closed ? [...pts, pts[0]] : pts, L = polyLength(pts, closed);
  const n = Math.max(3, Math.round(L / spacing)), step = L / n, out = [{ x: src[0].x, z: src[0].z }];
  let seg = 0, acc = 0;
  for (let k = 1; k < (closed ? n : n + 1); k++) {
    const target = k * step;
    while (seg < src.length - 2 && acc + dist(src[seg], src[seg + 1]) < target) { acc += dist(src[seg], src[seg + 1]); seg++; }
    const a = src[seg], b = src[seg + 1], d = dist(a, b), u = d > 0 ? Math.min(1, (target - acc) / d) : 0;
    out.push({ x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u });
  }
  return out;
}

// 닫힌 선 다듬기 (이웃 평균 1:2:1 을 passes 번)
export function smoothClosed(pts, passes = 1) {
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    const n = cur.length;
    cur = cur.map((q, i) => { const a = cur[wrap(i - 1, n)], b = cur[wrap(i + 1, n)]; return { x: (a.x + 2 * q.x + b.x) / 4, z: (a.z + 2 * q.z + b.z) / 4 }; });
  }
  return cur;
}

function segmentHit(a, b, c, d) {
  const rx = b.x - a.x, rz = b.z - a.z, sx = d.x - c.x, sz = d.z - c.z, den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-12) return null;
  const qx = c.x - a.x, qz = c.z - a.z, t = (qx * sz - qz * sx) / den, u = (qx * rz - qz * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + rx * t, z: a.z + rz * t } : null;
}

// 꼬임 검사: 닫힌 선에서 이웃하지 않은 두 선분이 만나면 그 자리 { x, z, i, j }, 아니면 null
export function findSelfIntersection(pts) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[wrap(i + 1, n)];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // 닫는 선분과 첫 선분은 이웃
      const hit = segmentHit(a, b, pts[j], pts[wrap(j + 1, n)]);
      if (hit) return { ...hit, i, j };
    }
  }
  return null;
}

// 신발끈 공식 (부호 있음)
export function signedArea(pts) {
  let A = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[wrap(i + 1, pts.length)]; A += a.x * b.z - b.x * a.z; }
  return A / 2;
}

function bounds(pts) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  return { x0, x1, z0, z1, w: x1 - x0, h: z1 - z0 };
}

// ---------- 1단계: 그린 선 살펴보기 (화면 좌표 그대로) ----------
//  → { ok, loop(닫히고 같은 간격의 점), closeTol } 또는 { ok:false, code, message, hit? }
export function analyzeStroke(stroke) {
  const raw = toPts(stroke).filter((p, i, a) => i === 0 || dist(p, a[i - 1]) > 1e-6);
  if (raw.length < 2) return fail('short', '선을 길게 그려 한 바퀴 돌아오세요');
  const b = bounds(raw), diag = Math.hypot(b.w, b.h);
  if (!(diag > 0)) return fail('short', '선을 길게 그려 한 바퀴 돌아오세요');
  const spacing = diag / 120, closeTol = diag * 0.12;
  const line = resample(raw, spacing, false);
  if (line.length < MIN_POINTS) return fail('short', '선이 너무 짧아요. 한 바퀴를 크게 돌아 시작점으로 돌아오세요');
  // 끝 부분 25% 안에서 시작점과 가장 가까운 곳에서 자름 (시작점을 지나쳐 그린 꼬리는 버림)
  let cut = -1, best = Infinity;
  for (let i = Math.floor(line.length * 0.75); i < line.length; i++) { const d = dist(line[i], line[0]); if (d < best) { best = d; cut = i; } }
  if (best > closeTol) return fail('open', '시작점 가까이에서 끝내야 서킷이 이어져요', { hit: line[line.length - 1], start: line[0], closeTol });
  const loop = line.slice(0, Math.max(cut, MIN_POINTS));
  const hit = findSelfIntersection(loop);
  if (hit) return fail('crossed', '선이 꼬였어요. 서로 겹치지 않게 다시 그려 주세요', { hit });
  if (Math.abs(signedArea(loop)) < diag * diag * 0.03) return fail('flat', '너무 납작해요. 안쪽이 보이게 동그랗게 그려 주세요');
  return { ok: true, loop, closeTol, spacing };
}

function fail(code, message, extra = {}) { return { ok: false, code, message, ...extra }; }

// ---------- 2단계: 서킷 만들기 ----------
//  stroke: 화면 점 [[x,y]…] 또는 [{x,y}…] (y = 화면 아래 방향 = 월드 +z, 미니맵과 같은 방향)
//  → { ok, def, track, info, transform } 또는 { ok:false, code, message, hit?(화면 좌표) }
export function buildCircuit(stroke, { name = '나의 서킷' } = {}) {
  const a = analyzeStroke(stroke);
  if (!a.ok) return a;
  const lim = CIRCUIT_LIMITS, b = bounds(a.loop), perim = polyLength(a.loop);
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  const sMax = Math.min(lim.maxWidth / Math.max(b.w, 1e-9), lim.maxDepth / Math.max(b.h, 1e-9));
  let s0 = Math.min(lim.targetLength / perim, sMax);
  if (perim * s0 < lim.minLength) s0 = Math.min(lim.minLength / perim, sMax);
  let last = null;
  for (const grow of [1, 1.2, 1.4, lim.maxScaleUp]) {
    const scale = Math.min(s0 * grow, sMax);
    for (const passes of [3, 8]) {
      const transform = { cx, cz, scale };
      const r = tryBuild(a.loop, transform, passes, name);
      if (r.ok) return r;
      last = r;
    }
    if (s0 * grow >= sMax) break; // 더 키울 수 없음
  }
  // 걸린 자리를 화면 좌표로 돌려줌 (편집기가 빨갛게 표시)
  const hit = last?.where ? { x: last.where.x / last.transform.scale + cx, z: last.where.z / last.transform.scale + cz } : undefined;
  return fail(last?.code || 'invalid', last?.message || '이 모양으로는 서킷을 만들 수 없어요', { hit, problems: last?.problems || [] });
}

function tryBuild(loop, transform, passes, name) {
  const lim = CIRCUIT_LIMITS, { cx, cz, scale } = transform;
  const world = loop.map((p) => ({ x: (p.x - cx) * scale, z: (p.z - cz) * scale }));
  const fine = smoothClosed(resample(world, 2), passes);
  const ctrlPts = resample(fine, lim.ctrlSpacing);
  if (findSelfIntersection(ctrlPts)) return { ok: false, transform, code: 'crossed', message: '다듬는 중에 선이 겹쳤어요. 길 사이를 조금 더 벌려 그려 주세요' };
  const len = polyLength(ctrlPts), samples = Math.round(len / lim.sampleSpacing / 10) * 10;
  const ctrl = ctrlPts.map((p) => [round(p.x), round(p.z)]);
  const base = { id: CUSTOM_TRACK_ID, name, tier: 'BEGINNER', ctrl, samples, ...CUSTOM_SHAPE, arcDivisions: ctrl.length * 10, pads: [] };
  // 출발선 = 가장 긴 직선 가운데 (f1 TrackLayout: "first point = start line, mid-straight")
  const draft = makeTrack({ ...base, startNear: ctrl[0] });
  const k0 = straightRuns(draft)[0]?.mid ?? minCurvatureIndex(draft);
  const startNear = [round(draft.pts[k0].x), round(draft.pts[k0].z)];
  const t1 = makeTrack({ ...base, startNear });
  const info = circuitInfo(t1);
  const def = { ...base, startNear, pads: padIndices(t1), tier: info.tier, duration: raceDuration(t1.len, CUSTOM_SHAPE.laps) };
  const track = makeTrack(def);
  const problems = validateTrack(track);
  if (problems.length) {
    const sep = problems.some((p) => p.startsWith('sections')), corner = problems.some((p) => p.startsWith('corner'));
    return {
      ok: false, transform, problems,
      code: sep ? 'tooClose' : corner ? 'tooSharp' : 'invalid',
      message: sep ? '도로끼리 너무 가까워요. 길 사이를 더 넓게 벌려 그려 주세요' : corner ? '너무 뾰족한 코너가 있어요. 조금 더 둥글게 그려 주세요' : '이 모양으로는 서킷을 만들 수 없어요',
      where: sep ? closestSections(track) : corner ? sharpestPoint(track) : null,
    };
  }
  return { ok: true, def, track, info: circuitInfo(track), transform };
}

const round = (v) => Math.round(v * 100) / 100;

const makeTrack = buildTrackFromDef;

// 곡률 (1/m, 부호 = 왼쪽 회전 +): ±k 샘플 접선 변화를 5칸 평균 (f1 ProceduralTrack.classifyCorners)
export function curvature(track) {
  const { N, tan } = track, ds = track.len / N, k = 3, raw = new Float64Array(N), out = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const a = tan[wrap(i - k, N)], b = tan[wrap(i + k, N)];
    raw[i] = Math.asin(Math.max(-1, Math.min(1, a.x * b.z - a.z * b.x))) / (2 * k * ds);
  }
  for (let i = 0; i < N; i++) { let s = 0; for (let j = -2; j <= 2; j++) s += raw[wrap(i + j, N)]; out[i] = s / 5; }
  return out;
}

// |곡률| 이 조건에 맞는 연속 구간들 (wrap) → [{ start, end, count, length, mid }] 긴 것부터
function runs(track, pred) {
  const { N } = track, ds = track.len / N, c = curvature(track), on = Array.from(c, (v) => pred(Math.abs(v)));
  if (on.every(Boolean)) return [{ start: 0, end: N - 1, count: N, length: track.len, mid: 0 }];
  let s0 = on.findIndex((v) => !v); // 꺼진 곳에서 시작해야 wrap 구간이 안 잘림
  const out = [];
  for (let k = 1, start = -1; k <= N; k++) {
    const i = wrap(s0 + k, N);
    if (on[i] && start < 0) start = i;
    if ((!on[i] || k === N) && start >= 0) {
      const end = on[i] ? i : wrap(i - 1, N), count = wrap(end - start, N) + 1;
      out.push({ start, end, count, length: count * ds, mid: wrap(start + Math.floor(count / 2), N) });
      start = -1;
    }
  }
  return out.sort((a, b) => b.count - a.count);
}
export const straightRuns = (track) => runs(track, (k) => k < 1 / STRAIGHT_RADIUS);
export const cornerRuns = (track) => runs(track, (k) => k > 1 / CORNER_RADIUS);

function minCurvatureIndex(track) {
  const c = curvature(track); let best = 0;
  for (let i = 1; i < c.length; i++) if (Math.abs(c[i]) < Math.abs(c[best])) best = i;
  return best;
}

// 부스터: 18m 넘는 직선의 40% 지점, 긴 직선부터 최대 3개. 출발 격자(출발선 ±15m)는 피함. 직선이 없으면 가장 곧은 곳 하나
export function padIndices(track) {
  const { N } = track, ds = track.len / N, near = Math.round(15 / ds), out = [];
  for (const r of straightRuns(track)) {
    if (out.length >= 3 || r.length < 18) break;
    const i = wrap(r.start + Math.floor(r.count * 0.4), N);
    if (Math.min(i, N - i) < near) continue;
    if (out.some((j) => Math.min(Math.abs(i - j), N - Math.abs(i - j)) < near * 2)) continue;
    out.push(i);
  }
  if (!out.length) {
    const c = curvature(track); let best = -1;
    for (let i = near; i < N - near; i++) if (best < 0 || Math.abs(c[i]) < Math.abs(c[best])) best = i;
    out.push(best);
  }
  return out.sort((a, b) => a - b);
}

// 제한 시간: 평균 13m/s 로 laps 바퀴 × 2.2배 여유, 10초 단위 (기존 150초 아래로는 안 내려감)
export function raceDuration(len, laps) { return Math.min(300, Math.max(150, Math.ceil((laps * len / 13) * 2.2 / 10) * 10)); }

// 서킷 카드 (f1 circuitInfo): 길이 · 코너 수 · 가장 긴 직선 · 가장 급한 반경 · 난이도 1~5 · 성격 · 태그
export function circuitInfo(track) {
  const corners = cornerRuns(track).filter((r) => r.length >= 2), straights = straightRuns(track);
  const longest = straights[0]?.length ?? 0, c = curvature(track);
  let maxK = 0; for (const v of c) maxK = Math.max(maxK, Math.abs(v));
  const minRadius = maxK > 0 ? 1 / maxK : Infinity, per100 = corners.length / (track.len / 100);
  const difficulty = Math.max(1, Math.min(5, 1 + (per100 > 1.6) + (per100 > 2.6) + (minRadius < 7) + (minRadius < 4.5)));
  const technical = per100 > 2.6, fast = !technical && longest / track.len > 0.22;
  const tier = technical ? 'TECHNICAL' : fast ? 'SPEED' : 'BEGINNER';
  const tags = [fast && '긴 직선', technical && '연속 코너', minRadius < 4.5 && '헤어핀', difficulty <= 2 && '입문 추천'].filter(Boolean);
  return {
    length: Math.round(track.len), corners: corners.length, longestStraight: Math.round(longest),
    minRadius: Math.round(minRadius * 10) / 10, difficulty, level: difficultyLevel(difficulty), tier,
    character: technical ? '쉴 틈 없는 테크니컬' : fast ? '직선이 시원한 고속 서킷' : '흐름이 고른 균형형',
    tags: tags.length ? tags : ['균형형'],
  };
}
export const difficultyLevel = (d) => (d <= 2 ? '입문' : d === 3 ? '중급' : '고급');

// 검증에 걸린 자리 (월드 좌표): 서로 다른 구간이 가장 가까운 곳의 가운데 · 가장 급한 곳
function closestSections(track) {
  const sh = track.shape; let best = Infinity, at = null;
  for (let i = 0; i < track.N; i += 2) for (let j = i + 2; j < track.N; j += 2) {
    const ds = Math.min(Math.abs(track.s[i] - track.s[j]), track.len - Math.abs(track.s[i] - track.s[j]));
    if (ds < sh.wall * 4) continue;
    const d = dist(track.pts[i], track.pts[j]);
    if (d < best) { best = d; at = { x: (track.pts[i].x + track.pts[j].x) / 2, z: (track.pts[i].z + track.pts[j].z) / 2 }; }
  }
  return at;
}
function sharpestPoint(track) {
  const c = curvature(track); let best = 0;
  for (let i = 1; i < c.length; i++) if (Math.abs(c[i]) > Math.abs(c[best])) best = i;
  return { ...track.pts[best] };
}

// ---------- 저장 형식 ----------
//  그린 선을 0~1 로 줄여 저장하고 불러올 때 buildCircuit 을 다시 돌림 (같은 입력 → 같은 서킷, 다시 검증)
export function normalizeStroke(stroke) {
  const pts = toPts(stroke), b = bounds(pts), k = Math.max(b.w, b.h) || 1;
  return pts.map((p) => [Math.round(((p.x - b.x0) / k) * 1e4) / 1e4, Math.round(((p.z - b.z0) / k) * 1e4) / 1e4]);
}
