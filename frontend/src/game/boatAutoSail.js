// ============================================================
//  ⛴ 수상택시 자동 운항 — 물길(boatRoute.js) 위에서 조금 앞의 점을 골라 배의 목적지(taxi.goal)로 준다.
//  조종 · 충돌은 손 운전과 같다 (watertaxi.update · sailStep). 여기서는 어디를 볼지와 막혔는지만 정한다 (순수 함수).
// ============================================================
import { clearWater } from './boatRoute.js';

export const AUTO_LOOKAHEAD = 8;       // 길을 따라 이만큼 앞을 봄 (taxi.update 는 6 이상 떨어진 목적지면 힘을 다 씀)
export const AUTO_STUCK_SECONDS = 5;   // 이 시간 동안 남은 거리가 줄지 않으면 막힘
export const AUTO_STUCK_GAIN = 1;      // 이만큼은 줄어야 나아간 것으로 봄

export const AUTO_CLEARANCE = 0.6;     // 배 몸통(sailStep 은 가운데에서 0.42) 이 물가에 걸리지 않게 둘 여유

/** 물가에서 여유가 있는 물: 가운데와 앞뒤옆 r 이 모두 물 (물길을 강 가운데 쪽으로 · 자동 운항이 물가에 걸리지 않게) */
export const roomyWater = (canSail, r = AUTO_CLEARANCE) => (x, z) =>
  canSail(x, z) && canSail(x + r, z) && canSail(x - r, z) && canSail(x, z + r) && canSail(x, z - r);

/** 물길: 여유 있는 물로 먼저 찾고, 좁은 하천처럼 없으면 그냥 물로 */
export const roomyBoatRoute = (buildRoute, canSail, from, to) => buildRoute(roomyWater(canSail), from, to) || buildRoute(canSail, from, to);

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// 길 위에서 pos 와 가장 가까운 자리 { index, fraction }
function project(path, pos) {
  let best = Infinity, index = 0, fraction = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1], dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((pos.x - a.x) * dx + (pos.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(pos.x - a.x - t * dx, pos.z - a.z - t * dz);
    if (d < best) { best = d; index = i; fraction = t; }
  }
  return { index, fraction };
}

/**
 * 배가 지금 향할 점: 길을 따라 lookahead 앞까지, 배에서 물로만 곧게 닿는 가장 먼 점.
 *  끝에 가까우면 끝점 · 앞이 다 막혀 있으면 다음 꺾는 곳. 길이 없으면 null.
 * @param {(x:number, z:number)=>boolean} canSail world.boatNav
 * @param {{x:number,z:number}[]} path 물길 (처음 = 출발 · 끝 = 도착 선착장 배 대는 곳)
 */
export function boatAutoTarget(canSail, path, pos, lookahead = AUTO_LOOKAHEAD) {
  if (!path?.length) return null;
  if (path.length === 1) return { x: path[0].x, z: path[0].z };
  const { index, fraction } = project(path, pos);
  const a = path[index], b = path[index + 1];
  let cur = { x: a.x + (b.x - a.x) * fraction, z: a.z + (b.z - a.z) * fraction };
  let left = lookahead, seg = index + 1, best = null;
  // 1칸마다 길 위의 점을 보며, 배에서 곧게 물로만 닿는 동안 계속 앞으로
  while (left > 0 && seg < path.length) {
    const next = path[seg], d = dist(cur, next), step = Math.min(1, left, d);
    const p = d > 1e-9 ? { x: cur.x + (next.x - cur.x) * step / d, z: cur.z + (next.z - cur.z) * step / d } : { x: next.x, z: next.z };
    if (!clearWater(canSail, pos, p)) break;
    best = p; cur = p; left -= step;
    if (dist(cur, next) < 1e-6) seg++;
  }
  return best || { x: b.x, z: b.z };
}

/** 막힘 감시: 남은 거리가 AUTO_STUCK_SECONDS 동안 AUTO_STUCK_GAIN 만큼도 줄지 않으면 stuck */
export function createBoatAutoPilot() {
  let best = Infinity, waited = 0;
  return {
    reset() { best = Infinity; waited = 0; },
    // remaining: 도착 선착장까지 남은 물길 거리 → { stuck }
    tick(remaining, dt) {
      if (!Number.isFinite(remaining)) return { stuck: false };
      if (remaining < best - AUTO_STUCK_GAIN || best === Infinity) { best = remaining; waited = 0; return { stuck: false }; }
      waited += dt;
      return { stuck: waited >= AUTO_STUCK_SECONDS };
    },
  };
}
