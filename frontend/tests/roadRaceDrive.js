// 도로 레이스 검증 운전 (16단계): 실제 서울섬 지도 + 실제 Car.update 로 코스를 끝까지 달림
//  가짜 world = 지도 땅 판정(surfacePassable) + 선로 기둥 충돌. 운전자는 코스 중심선을 따라가며
//  앞 커브 반경에서 그 차의 조향으로 돌 수 있는 속도까지만 내고(제동 거리 포함), 남으면 터보(Shift)
import { SeoulMap } from '../src/game/seoulMap.js';
import { groundMasks, surfacePassable } from '../src/game/terrainSurface.js';
import { railSupports } from '../src/game/railPlan.js';
import { Car, DEFAULT_TEMPLATE } from '../src/game/car.js';
import { ACTOR } from '../src/game/seoulMap.js';
import { TRAVEL_SCALE, carSpeedLimit } from '../src/game/movementSpeed.js';
import { buildCourse, projectCourse } from '../src/game/roadRaceCourse.js';
import { RoadRaceJudge } from '../src/game/roadRace.js';

export const STRIDE = ACTOR * TRAVEL_SCALE;
let shared = null;
export function seoul() {
  if (shared) return shared;
  const map = new SeoulMap();
  const { land, stream } = groundMasks(map);
  const { colliders } = railSupports(map.transport.railSamples);
  const clear = (x, z, r) => colliders.every((c) => Math.abs(x - c.x) > c.r + r + 1 || Math.abs(z - c.z) > c.r + r + 1 || Math.hypot(x - c.x, z - c.z) >= c.r + r);
  const world = { map, scene: { add() {} }, interactables: [], canDrive: (x, z, r = 0.12) => surfacePassable(map, land, stream, x, z, r, true) && clear(x, z, r), clearOfColliders: clear, groundY: () => 0, canWalk: () => true };
  shared = { map, world };
  return shared;
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const keysOf = (...k) => new Set(k);

// 이 코스를 이 physics 로 달린 기록. judge 가 경기 규칙(체크포인트·시간 제한)을 판정
// walls=false: 지도 노면(차도·광장·비포장)과 코스 굽이는 그대로, 벽·물가 충돌만 끔 → 차종 성능 비교(5단계 driveCourses 와 같은 방식)
export function driveCourse(courseId, physics, { fps = 30, maxTime = 400, judge: useJudge = true, log = null, walls = true } = {}) {
  const { map, world: real } = seoul(), course = buildCourse(map, courseId), P = physics, dt = 1 / fps;
  const world = walls ? real : { ...real, canDrive: () => true, clearOfColliders: () => true };
  const car = new Car(world, { template: { ...DEFAULT_TEMPLATE, physics: P } });
  car.sync = () => {};
  car.place(course.start.x, course.start.z, course.start.heading); car.enter();
  const judge = useJudge ? new RoadRaceJudge(course, { now: 0 }) : null;
  judge?.start({ x: car.pos.x, z: car.pos.z }, 0);
  let t = 0, idx = 0, stuck = 0, backT = 0, bumps = 0, events = [];
  const pts = course.points;
  while (t < maxTime) {
    const pr = projectCourse(course, car.pos, idx); idx = pr.index;
    if (!judge && pr.s >= course.length - 2) break;
    const vW = Math.abs(car.v) * STRIDE, look = 1.6 + vW * 0.22;
    const tgt = pts[Math.min(pts.length - 1, idx + Math.round(look))];
    const err = wrap(Math.atan2(tgt.x - car.pos.x, tgt.z - car.pos.z) - car.heading);
    // 앞 구간 반경 → 그 차가 돌 수 있는 속도 (제동 거리 포함)
    let allowed = Infinity;
    const brakeD = (car.v * car.v) / (2 * P.brake) * STRIDE + 8;
    for (let d = 2; d < brakeD && idx + d + 2 < pts.length; d += 1) {
      const a = pts[idx + d - 2], b = pts[idx + d], c = pts[idx + d + 2];
      const h1 = Math.atan2(b.x - a.x, b.z - a.z), h2 = Math.atan2(c.x - b.x, c.z - b.z), turn = Math.abs(wrap(h2 - h1));
      if (turn < 1e-3) continue;
      const R = Math.hypot(c.x - b.x, c.z - b.z) / turn, vmax = (R * P.steer) / STRIDE;
      allowed = Math.min(allowed, Math.sqrt(vmax * vmax + (2 * P.brake * Math.max(0, d - 2)) / STRIDE));
    }
    const surface = map.surfaceAt(car.pos.x, car.pos.z), cruise = carSpeedLimit(P, { surface }), turbo = course.def.turbo !== false; // 터보 금지 코스
    const keys = [];
    if (backT > 0) { // 벽에 막힘: 사람처럼 반대로 핸들을 꺾으며 잠깐 후진
      backT -= dt; keys.push('KeyS', err > 0 ? 'KeyD' : 'KeyA');
    } else {
      if (car.v > allowed + 0.4) keys.push('KeyS');
      else { keys.push('KeyW'); if (turbo && allowed > cruise * 1.05) keys.push('ShiftLeft'); }
      if (err > 0.04) keys.push('KeyA'); else if (err < -0.04) keys.push('KeyD');
    }
    const before = { x: car.pos.x, z: car.pos.z };
    car.update(dt, t, keysOf(...keys)); t += dt;
    log?.({ t, x: car.pos.x, z: car.pos.z, v: car.v, h: car.heading, err, allowed, idx, keys, dist: pr.dist });
    stuck = Math.hypot(car.pos.x - before.x, car.pos.z - before.z) < 0.01 ? stuck + dt : 0;
    if (stuck > 0.4 && backT <= 0) { backT = 0.7; bumps++; }
    if (stuck > 6) return { time: Infinity, stuck: true, s: pr.s, length: course.length, events };
    if (judge) {
      const evs = judge.update({ x: car.pos.x, z: car.pos.z }, dt, t);
      events.push(...evs);
      if (evs.some((e) => e.type === 'returned')) { const r = evs.find((e) => e.type === 'returned'); car.place(r.pose.x, r.pose.z, r.pose.heading); car.enter(); idx = r.pose.index; }
      if (judge.done) break;
    }
  }
  if (!judge) return { time: t, length: course.length, events };
  return { time: judge.result().finished ? judge.result().finishTime : Infinity, result: judge.result(), length: course.length, events };
}
