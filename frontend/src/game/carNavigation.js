// ============================================================
//  차로 길 안내 · 자동 운전 (걷기 안내 navigation.js 의 차 버전)
//  - 길: 지도에 이미 있는 칸 중 차가 설 수 있는 칸(isDrivableTile + 실제 땅 판정)만 이어 찾는다
//    차도 · 강변도로를 먼저 타고(비용 1), 광장 1.5, 그 밖(풀밭 · 모래)은 4, 트램 선로는 +8. 다리도 건넌다
//    꺾은선 다듬기(pathLine.js smooth · resample) → 1m 간격 중심선 { x, z, s }
//  - 자동 운전: 앞 커브 반경에서 그 차가 돌 수
//    있는 속도까지만 내고, 막히면 잠깐 후진. 터보는 쓰지 않는다. 남은 거리에 맞춰 멈춤
//  - 차 성능(physics)은 그대로 쓴다. 자동 운전은 키(W/A/S/D)만 대신 누른다 → 벽 · 충돌 규칙은 손 운전과 같음
//  - 예외: F1 자동 운전은 straightRoute 일직선 (건물 · 바다 · 섬 모두 무시, car.js flyTo)
// ============================================================
import { NX, HX, HZ, RC, EX } from './mapConst.js';
import { gridPath, isDrivableTile, surfaceKind } from './roadPlan.js';
import { groundMasks, surfacePassable } from './terrainSurface.js';
import { F1_AUTO_BRAKE_MULTIPLIER, F1_AUTO_SPEED, TRAVEL_SCALE } from './movementSpeed.js';
import { ACTOR } from './seoulMap.js';
import { projectLine, resample, smooth } from './pathLine.js';

export const STRIDE = ACTOR * TRAVEL_SCALE;
// roadFallback: 목적지 근처(snap)에 차가 설 칸이 없으면 이 반경 안 가장 가까운 도로까지 차로 → 내려서 걷기 (1101 #14)
export const CAR_NAV = { snap: 6, arrive: 3, offRoute: 6, rerouteEvery: 1.5, stuckStop: 6, roadFallback: 30 };
/** 차 길 안내 화살표: 걷기보다 크고 간격이 넓다 (차 속도에서도 읽히게) */
export const CAR_GUIDE_ARROWS = Object.freeze({ scale: 1.8, spacing: 2.2 });

const K = (x, z) => Math.floor(z + HZ) * NX + Math.floor(x + HX);
const C = (k) => ({ x: (k % NX) + 0.5 - HX, z: Math.floor(k / NX) + 0.5 - HZ });
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const f1Straight = (points, index, headingError) => {
  if (Math.abs(headingError) > 0.035 || index + 32 >= points.length) return false;
  const direction = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
  const base = direction(points[index], points[index + 4]);
  for (let i = index + 4; i <= index + 28; i += 4) {
    if (Math.abs(wrap(direction(points[i], points[i + 4]) - base)) > 0.035) return false;
  }
  return true;
};
const masks = new WeakMap();
const masksOf = (map) => { if (!masks.has(map)) masks.set(map, groundMasks(map)); return masks.get(map); };

// 트램 선로 칸 (트램은 길을 막지 않아 차가 올라갈 수는 있지만, 선로를 따라 달리면 역 · 트램에 막힌다)
const rails = new WeakMap();
const railMaskOf = (map, plan) => {
  if (!rails.has(map)) { const m = new Uint8Array(map.tile.length); for (const k of plan.railTiles ?? []) m[k] = 1; rails.set(map, m); }
  return rails.get(map);
};
/** 차 길 칸 비용: 차도 · 강변도로 1 · 광장 1.5 · 그 밖 4 · 트램 선로는 +8 (건너기만 하고 따라가지 않게) */
export function driveCost(map, plan) {
  const rail = railMaskOf(map, plan);
  return (k) => (plan.roadClass[k] > RC.NONE || map.express[k] !== EX.NONE ? 1 : surfaceKind(map, k) === 'plaza' ? 1.5 : 4) + (rail[k] ? 8 : 0);
}

/**
 * from → to 차 길. { ok: true, points: [{ x, z, s }], length } 또는 { ok: false, reason: 'start' | 'goal' | 'noRoute' }
 *  칸 중심에서 반경 0.8(차 반 길이 + 여유)이 canDrive 로 비어 있어야 그 칸을 지난다
 *  start/goal: 근처(CAR_NAV.snap 칸) 에 차가 설 수 있는 칸이 없음
 */
export function buildDriveRoute(map, from, to, { snap = CAR_NAV.snap, goalSnap = snap, canDrive = null } = {}) {
  const plan = map.transport, { land, stream } = masksOf(map);
  // canDrive: 섬의 실제 차 이동 판정(world.canDrive — 건물 · 명소 · 소품 충돌까지). 없으면 지도 땅 판정만
  const ok = canDrive ?? ((x, z, r) => surfacePassable(map, land, stream, x, z, r, true));
  const valid = (k) => k >= 0 && k < map.tile.length && isDrivableTile(map, plan, k) && ok(C(k).x, C(k).z, 0.8);
  const near = ({ x, z }, snap) => {
    let best = null, bd = Infinity;
    for (let dz = -snap; dz <= snap; dz++) for (let dx = -snap; dx <= snap; dx++) {
      const d = dx * dx + dz * dz;
      if (d > snap * snap || d >= bd) continue;
      const k = K(x + dx, z + dz);
      if (valid(k)) { bd = d; best = k; }
    }
    return best;
  };
  if (!Number.isFinite(from?.x) || !Number.isFinite(to?.x)) return { ok: false, reason: 'goal' };
  const a = near(from, snap), b = near(to, goalSnap);
  if (a == null) return { ok: false, reason: 'start' };
  if (b == null) return { ok: false, reason: 'goal' };
  const tiles = a === b ? [a] : gridPath(valid, driveCost(map, plan), a, b);
  if (!tiles) return { ok: false, reason: 'noRoute' };
  const raw = [{ x: from.x, z: from.z }, ...tiles.map(C)];
  const sm = smooth(raw).map((p, i) => (ok(p.x, p.z, 0.75) ? p : raw[i])); // 다듬은 점이 물가로 나가면 칸 중심 그대로
  const points = resample(sm, 1);
  return { ok: true, points, length: points[points.length - 1].s };
}

/** 지금 자리가 길 어디쯤인지: { index, dist(길에서 떨어진 거리), s, remain } */
export function routeOn(route, pos, hint = null) {
  const pr = projectLine(route, pos, hint, 4, 40) ?? projectLine(route, pos);
  const length = route.points[route.points.length - 1].s;
  return { ...pr, remain: Math.max(0, length - pr.s) };
}

/**
 * 자동 운전 한 대 (상태: 길 위 위치 힌트 · 막힘 · 후진 시간).
 *  keys(car, dt) → 이번 프레임에 누를 키 Set (W/S/A/D). 도착하면 { done: true } 를 돌려준다
 *  car: { pos: { x, z }, heading, v, tpl: { physics } }
 */
export function createAutoDriver(route) {
  let idx = 0, stuck = 0, backT = 0, last = null, stuckTotal = 0;
  return {
    get index() { return idx; },
    step(car, dt) {
      const P = car.tpl.physics, pts = route.points, f1Auto = car.tpl?.realModel === 'f1';
      const brake = P.brake * (f1Auto ? F1_AUTO_BRAKE_MULTIPLIER : 1);
      const steer = P.steer;
      const pr = routeOn(route, car.pos, idx); idx = pr.index;
      if (pr.remain <= CAR_NAV.arrive) return { keys: new Set(Math.abs(car.v) > 0.3 ? ['KeyS'] : []), done: true, remain: pr.remain, dist: pr.dist };
      const vW = Math.abs(car.v) * STRIDE, look = 1.6 + vW * 0.22;
      const tgt = pts[Math.min(pts.length - 1, idx + Math.round(look))];
      const err = wrap(Math.atan2(tgt.x - car.pos.x, tgt.z - car.pos.z) - car.heading);
      const straight = f1Auto && f1Straight(pts, idx, err);
      // 앞 구간 반경 → 그 차가 돌 수 있는 속도 (제동 거리 포함) · 끝에서는 남은 거리 안에 멈출 속도
      let allowed = Math.sqrt((2 * brake * Math.max(0, pr.remain - CAR_NAV.arrive + 0.5)) / STRIDE);
      const brakeD = (car.v * car.v) / (2 * brake) * STRIDE + 8;
      for (let d = 2; d < brakeD && idx + d + 2 < pts.length; d += 1) {
        const a = pts[idx + d - 2], b = pts[idx + d], c = pts[idx + d + 2];
        const turn = Math.abs(wrap(Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z)));
        if (turn < 1e-3) continue;
        const R = Math.hypot(c.x - b.x, c.z - b.z) / turn, vmax = (R * steer) / STRIDE;
        allowed = Math.min(allowed, Math.sqrt(vmax * vmax + (2 * brake * Math.max(0, d - 2)) / STRIDE));
      }
      const keys = new Set();
      if (backT > 0) { backT -= dt; keys.add('KeyS'); keys.add(err > 0 ? 'KeyD' : 'KeyA'); } // 막힘: 반대로 꺾으며 잠깐 후진
      else {
        keys.add(car.v > allowed + 0.4 || (f1Auto && !straight && car.v > P.maxSpeed + 0.4) ? 'KeyS' : 'KeyW');
        if (f1Auto && keys.has('KeyW')) keys.add('ShiftLeft');
        if (f1Auto && ((keys.has('KeyW') && straight) || keys.has('KeyS'))) keys.add(F1_AUTO_SPEED);
        if (err > 0.04) keys.add('KeyA'); else if (err < -0.04) keys.add('KeyD');
      }
      if (last) {
        const moved = Math.hypot(car.pos.x - last.x, car.pos.z - last.z);
        stuck = moved < 0.01 ? stuck + dt : 0;
        if (stuck > 0.4 && backT <= 0) { backT = 0.7; stuck = 0; }
        stuckTotal = moved < 0.02 ? stuckTotal + dt : Math.max(0, stuckTotal - dt * 0.5);
      }
      last = { x: car.pos.x, z: car.pos.z };
      return { keys, done: false, remain: pr.remain, dist: pr.dist, stuck: stuckTotal > CAR_NAV.stuckStop };
    },
  };
}

/** 일직선 길 (F1 자동 운전): 지금 자리 → 목적지, 1m 간격 { x, z, s } · 막는 것 없음 */
export function straightRoute(pos, place) {
  const points = resample([{ x: pos.x, z: pos.z }, { x: place.x, z: place.z }]);
  return { ok: true, points, length: points[points.length - 1].s };
}

/** 차 길 안내 (걷기 createNavigator 와 같은 모양): start · reroute · stop · current
 *  straight: true 면 차도 대신 straightRoute (다시 찾기도 일직선) */
export function createCarNavigator({ route, draw, clear }) {
  let current = null;
  const find = (pos, place, straight) => (straight ? straightRoute(pos, place) : route(pos, place));
  return {
    get current() { return current; },
    start(pos, place, { straight = false } = {}) {
      let r = find(pos, place, straight), partial = false;
      // 차로 못 가는 목적지(근처에 차가 설 칸이 없음): 가장 가까운 도로까지 차로, 거기서 내려서 걷기 (1101 #14)
      if (!r.ok && r.reason === 'goal' && !straight) {
        const road = route(pos, place, { goalSnap: CAR_NAV.roadFallback });
        if (road.ok) { r = road; partial = true; }
      }
      if (!r.ok) return r;
      current = { mode: 'car', place, straight, partial, points: r.points, path: r.points, length: r.length, automatic: false, rerouteT: 0, driver: createAutoDriver(r) };
      draw(r.points);
      return { ok: true, navigation: current };
    },
    reroute(pos) {
      if (!current) return null;
      const r = current.partial ? route(pos, current.place, { goalSnap: CAR_NAV.roadFallback }) : find(pos, current.place, current.straight);
      if (!r.ok) return null;
      Object.assign(current, { points: r.points, path: r.points, length: r.length, rerouteT: 0, driver: createAutoDriver(r) });
      draw(r.points);
      return r.points;
    },
    stop() { if (current) { current = null; clear(); } },
  };
}

/** 남은 시간(초) 대강: 그 차 평소 속도의 70% 로 */
export const driveSeconds = (remain, physics) => Math.max(1, Math.ceil(remain / (Math.max(1, physics?.maxSpeed ?? 10) * 0.7 * STRIDE)));
