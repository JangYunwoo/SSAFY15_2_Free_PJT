import DATA from '../../../shared/road-race-courses.json' with { type: 'json' };
import { NX, HX, HZ, RC, EX, T } from './mapConst.js';
import { gridPath, isDrivableTile, surfaceKind } from './roadPlan.js';
import { groundMasks, surfacePassable } from './terrainSurface.js';
import { TRAVEL_SCALE, carSpeedLimit } from './movementSpeed.js';
import { ACTOR } from './seoulMap.js';


// ============================================================
//  서울섬 오픈월드 도로 레이스 코스 (16단계 · 순수 데이터)
//  - 코스 정의는 shared/road-race-courses.json (백엔드 RoadRaceCourses 가 같은 파일로 기록을 검증)
//  - 길은 새로 만들지 않는다: 지도에 이미 있는 칸(차도·광장·풀밭·모래)을 지도 길찾기(gridPath)로 이어
//    앵커 사이 경로를 고르고, 코스 테마별 칸 비용으로 "어떤 길을 타는지"만 정함
//      arterial 큰길·강변도로 · narrow 골목(2차선) · offroad 비포장(풀·모래) · mixed 섞임
//  - 결과: 중심선 꺾은선(월드 좌표) · 길이 · 체크포인트(마지막 = 결승) · 출발 자리
// ============================================================

export const COURSE_DATA_VERSION = DATA.version;
export const ROAD_RACE_RULES = Object.freeze({ ...DATA.rules });
export const COURSE_DEFS = Object.freeze(DATA.courses.map((c) => Object.freeze({ ...c })));
export const COURSE_IDS = Object.freeze(COURSE_DEFS.map((c) => c.id));
export const courseDef = (id) => COURSE_DEFS.find((c) => c.id === id) || null;

const K = (x, z) => Math.floor(z + HZ) * NX + Math.floor(x + HX);
const C = (k) => ({ x: (k % NX) + 0.5 - HX, z: Math.floor(k / NX) + 0.5 - HZ });

// 테마별 칸 비용 (낮을수록 그 길을 탐)
export function themeCost(map, plan, theme) {
  const road = (k) => plan.roadClass[k] > RC.NONE || map.express[k] !== EX.NONE;
  switch (theme) {
    case 'arterial': return (k) => (plan.roadClass[k] === RC.ARTERIAL || map.express[k] !== EX.NONE ? 1 : plan.roadClass[k] ? 2.5 : 8);
    case 'narrow': return (k) => (plan.roadClass[k] === RC.LOCAL ? 1 : road(k) ? 4 : 6);
    case 'offroad': return (k) => (surfaceKind(map, k) === 'offroad' ? 1 : 6);
    case 'plaza': return (k) => (surfaceKind(map, k) === 'plaza' ? 0.6 : road(k) ? 1 : 3); // 광장을 끼고 도는 도심
    default: return (k) => (road(k) ? 1 : 1.4);
  }
}

// 꺾은선 다듬기: 칸 중심 계단 → 이동 평균 (양 끝 고정) → 길이 step 마다 다시 찍기 (차 길 안내 carNavigation 도 씀)
export function smooth(pts, win = 3) {
  const out = pts.map((p, i) => {
    if (i < win || i >= pts.length - win) return { ...p };
    let x = 0, z = 0;
    for (let d = -win; d <= win; d++) { x += pts[i + d].x; z += pts[i + d].z; }
    return { x: x / (win * 2 + 1), z: z / (win * 2 + 1) };
  });
  return out;
}
export function resample(pts, step = 1) {
  const out = [{ ...pts[0], s: 0 }];
  let s = 0, carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.z - a.z);
    let d = step - carry;
    while (d <= L) { const u = d / L; out.push({ x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, s: s + d }); d += step; }
    carry = L - (d - step); s += L;
  }
  const last = pts[pts.length - 1];
  if (Math.hypot(last.x - out[out.length - 1].x, last.z - out[out.length - 1].z) > 1e-6) out.push({ ...last, s });
  return out;
}

const masks = new WeakMap();
const masksOf = (map) => { if (!masks.has(map)) masks.set(map, groundMasks(map)); return masks.get(map); };
const cache = new WeakMap();
/**
 * 코스 → { id, def, tiles, points[{x,z,s}], length, checkpoints[{i,x,z,s,r}], start{x,z,heading}, segments[m], surface{road,plaza,offroad} }
 *  같은 지도에서는 한 번만 계산 (지도 → 코스 id → 결과 캐시)
 */
export function buildCourse(map, idOrDef) {
  const def = typeof idOrDef === 'string' ? courseDef(idOrDef) : idOrDef;
  if (!def) throw new Error(`unknown road race course ${idOrDef}`);
  let byMap = cache.get(map);
  if (!byMap) cache.set(map, (byMap = new Map()));
  if (byMap.has(def.id) && byMap.get(def.id).def === def) return byMap.get(def.id);
  const plan = map.transport, cost = themeCost(map, plan, def.theme), tiles = [];
  const { land, stream } = masksOf(map);
  // 차가 실제로 설 수 있는 칸만: 지도 칸 판정(물·랜드마크·선로 예약) + 실제 이동 판정(물가·지천 둑 · 반경 0.5)
  const ok = (x, z, r) => surfacePassable(map, land, stream, x, z, r, true);
  // 다리는 기본으로 쓰지 않음 → 코스는 한쪽 강변 안에서
  //  def.bridges 코스(서울 일주)만 다리를 건넘(한강 다리 · 지천 작은 다리)
  const valid = (k) => (map.tile[k] !== T.BRIDGE || !!def.bridges) && isDrivableTile(map, plan, k) && ok(C(k).x, C(k).z, 0.8); // 반경 0.8 = 차 반 길이(0.65) + 여유
  // 앵커가 차가 설 수 없는 칸이면 가장 가까운(3칸 안) 설 수 있는 칸으로
  const snap = ([x, z]) => { let best = null, bd = Infinity; for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) { const k = K(x + dx, z + dz), d = dx * dx + dz * dz; if (d < bd && valid(k)) { bd = d; best = k; } } return best; };
  for (let i = 0; i < def.anchors.length - 1; i++) {
    const a = snap(def.anchors[i]), b = snap(def.anchors[i + 1]);
    const p = a != null && b != null ? gridPath(valid, cost, a, b) : null;
    if (!p) throw new Error(`road race ${def.id}: no route between anchor ${i} and ${i + 1}`);
    tiles.push(...(i ? p.slice(1) : p));
  }
  const raw = tiles.map(C), sm = smooth(raw).map((p, i) => (ok(p.x, p.z, 0.75) ? p : raw[i])); // 다듬은 점이 물가로 나가면 칸 중심 그대로
  const points = resample(sm, 1);
  const length = points[points.length - 1].s;
  const n = def.checkpoints, r = ROAD_RACE_RULES.checkpointRadius;
  const checkpoints = Array.from({ length: n }, (_, i) => {
    const s = (length * (i + 1)) / n, j = Math.min(points.length - 1, points.findIndex((p) => p.s >= s - 1e-9));
    return { i, x: points[j].x, z: points[j].z, s: points[j].s, index: j, r };
  });
  const segments = checkpoints.map((c, i) => c.s - (i ? checkpoints[i - 1].s : 0));
  const p0 = points[0], p1 = points[Math.min(points.length - 1, 3)];
  const surface = { road: 0, plaza: 0, offroad: 0 };
  for (const k of tiles) surface[surfaceKind(map, k)]++;
  for (const key of Object.keys(surface)) surface[key] /= tiles.length;
  const out = { id: def.id, def, tiles, points, length, checkpoints, segments, surface, start: { x: p0.x, z: p0.z, heading: Math.atan2(p1.x - p0.x, p1.z - p0.z) } };
  byMap.set(def.id, out);
  return out;
}

// ---------- 코스 주행 시간 예측 (1차원 랩 시뮬레이션) ----------
//  Car.update 와 같은 규칙을 코스 길이 방향으로만 적분: 노면별 상한(carSpeedLimit · 터보) · 가속(accel) · 제동(brake)
//  · 커브 상한(반경 R 에서 조향 steer 로 돌 수 있는 속도 = R·steer/stride). 벽·다른 차는 없음
//  차종 우세(직선 SPORTS · 골목 KEI · 비포장 SUV · 혼합 SEDAN)를 코스마다 같은 숫자로 보여 주는 기준 (테스트 · 출발 안내)
const NEAR = [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8], [0.57, 0.57], [-0.57, 0.57], [0.57, -0.57], [-0.57, -0.57]];
export function courseProfile(map, course, window = Number(globalThis.process?.env?.RRWIN || 8)) {
  const P = course.points, n = P.length;
  if (course.profile) return course.profile;
  const head = (i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)]; return Math.atan2(b.x - a.x, b.z - a.z); };
  const radius = new Float64Array(n), surface = new Array(n);
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - window), i1 = Math.min(n - 1, i + window);
    const turn = Math.abs(Math.atan2(Math.sin(head(i1) - head(i0)), Math.cos(head(i1) - head(i0))));
    radius[i] = turn > 1e-3 ? (P[i1].s - P[i0].s) / turn : Infinity;
    // 다듬은 선이 좁은 길 가장자리를 살짝 벗어나도 운전자는 길 위로 달림: 0.8칸 안에 포장 노면이 있으면 그 노면
    let sf = map.surfaceAt(P[i].x, P[i].z);
    if (sf === 'offroad') for (const [dx, dz] of NEAR) { const o = map.surfaceAt(P[i].x + dx, P[i].z + dz); if (o !== 'offroad') { sf = o; break; } }
    surface[i] = sf;
  }
  return (course.profile = { radius, surface });
}

export function predictTime(map, course, physics, { stride = ACTOR * TRAVEL_SCALE, speedLimit = (p, surface) => carSpeedLimit(p, { turbo: course.def.turbo !== false, surface }), dt = 1 / 60 } = {}) {
  const { radius, surface } = courseProfile(map, course), P = course.points, n = P.length;
  // 커브 상한 → 뒤에서부터 제동 거리로 퍼뜨림
  const allowed = new Float64Array(n);
  for (let i = 0; i < n; i++) allowed[i] = Math.min(speedLimit(physics, surface[i]), (radius[i] * physics.steer) / stride);
  for (let i = n - 2; i >= 0; i--) allowed[i] = Math.min(allowed[i], Math.sqrt(allowed[i + 1] ** 2 + (2 * physics.brake * (P[i + 1].s - P[i].s)) / stride));
  let s = 0, v = 0, t = 0, i = 0;
  while (i < n - 1 && t < 3600) {
    while (i < n - 1 && P[i + 1].s <= s) i++;
    const maxV = speedLimit(physics, surface[i]), cap = allowed[i];
    if (v > cap) v = Math.max(cap, v - physics.brake * dt);
    else v += (Math.min(maxV, cap) - v) * Math.min(1, dt * (v < maxV ? physics.accel : 3));
    s += Math.max(0.05, v) * stride * dt; t += dt;
  }
  return t;
}

// 꺾은선 위 가장 가까운 점 (hint 주변만 찾음 → 코스끼리 가까워도 건너뛰지 않음)
export function projectCourse(course, pos, hint = null, back = 12, ahead = 30) {
  const P = course.points, n = P.length;
  let lo = 0, hi = n - 2;
  if (hint != null) { lo = Math.max(0, hint - back); hi = Math.min(n - 2, hint + ahead); }
  let best = null;
  for (let i = lo; i <= hi; i++) {
    const a = P[i], b = P[i + 1], ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1e-9;
    const u = Math.max(0, Math.min(1, ((pos.x - a.x) * ex + (pos.z - a.z) * ez) / L2));
    const qx = a.x + ex * u, qz = a.z + ez * u, d = Math.hypot(pos.x - qx, pos.z - qz);
    if (!best || d < best.dist) best = { index: i, dist: d, s: a.s + (b.s - a.s) * u, x: qx, z: qz };
  }
  return best;
}

// 길이 s 자리의 점 · 진행 방향 (points 는 s 오름차순 → 이진 탐색)
export function pointAt(course, s) {
  const P = course.points, n = P.length;
  if (s <= 0) return { x: P[0].x, z: P[0].z, heading: course.start.heading };
  let lo = 0, hi = n - 1;
  if (s >= P[hi].s) lo = hi - 1;
  else while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].s <= s) lo = m; else hi = m; }
  const a = P[lo], b = P[lo + 1], L = b.s - a.s || 1e-9, u = Math.max(0, Math.min(1, (s - a.s) / L));
  return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, heading: Math.atan2(b.x - a.x, b.z - a.z) };
}

// 길 안내 점선: 지금 위치 → 다음 체크포인트까지 코스 중심선(= 차도)을 따라 찍는 점들 + 그 뒤 조금(다음 다음 방향 미리 보기)
//  위치는 '지난 체크포인트 ~ 다음 체크포인트' 구간 안에서만 찾음 → 코스가 가까이 지나가도 엉뚱한 구간에 붙지 않음
//  flow(0~1) 만큼 점을 앞으로 밀면 점선이 흐르는 것처럼 보임
export function guidePath(course, pos, next, { spacing = 2, after = 24, flow = 0, look = 7 } = {}) {
  const cps = course.checkpoints;
  if (next == null || next >= cps.length) return null;
  const c = cps[next], lo = next > 0 ? cps[next - 1].index : 0;
  const pr = projectCourse(course, pos, lo, 0, Math.max(1, c.index - lo));
  const s0 = Math.min(pr.s, c.s), end = Math.min(course.length, c.s + (next < cps.length - 1 ? after : 0));
  const dashes = [];
  for (let s = (Math.floor(s0 / spacing) + 1 + flow) * spacing; s < end; s += spacing) dashes.push({ ...pointAt(course, s), s, beyond: s > c.s });
  return { s: s0, remain: Math.max(0, c.s - s0), dist: pr.dist, dashes, look: pointAt(course, Math.min(c.s, s0 + look)), checkpoint: c };
}
