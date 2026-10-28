// 앉았다 일어설 자리 고르기 — 섬 벤치·의자·분수 가장자리 (engine.standUp) 와 강의실 의자 (MulticampusInterior.standStudy) 가 같이 씀
//  1) 앉기 전 서 있던 자리  2) 의자 기준 바깥 (테이블이 딸리면 테이블 반대쪽 · 아니면 앞)  3) 왼쪽  4) 오른쪽
//  → free(x, z) 가 처음으로 참인 자리 (걸을 수 있고 다른 주민이 없는 곳 · 부르는 쪽이 정함)
export const STAND_STEP = 0.75;   // 자리 가운데에서 일어서는 곳까지 거리
export const STAND_SLIDE = 0.2;   // 일어설 때 미끄러지듯 옮겨 가는 시간 (초)
export const PERSON_CLEAR = 0.6;  // 다른 주민과 이만큼은 떨어져 섬 (몸 반지름 0.3 둘)

// 바깥 방향 (단위 벡터 [x, z]): 테이블이 있으면 테이블 중심 → 자리 · 없으면 앉아서 보는 쪽 (ry, +z 가 앞)
//  front: 일어서는 곳을 따로 정한 자리 (앞이 막힌 물가 · 벤치 끝) 는 자리 → 그곳 방향
export function seatAway(seat, ry, table = null, front = null) {
  if (front) {
    const dx = front[0] - seat[0], dz = front[1] - seat[1], l = Math.hypot(dx, dz);
    if (l > 1e-6) return [dx / l, dz / l];
  }
  if (table) {
    const dx = seat[0] - table[0], dz = seat[1] - table[1], l = Math.hypot(dx, dz);
    if (l > 1e-6) return [dx / l, dz / l];
  }
  return [Math.sin(ry), Math.cos(ry)];
}

// 앉아서 보는 방향 (yaw): 테이블이 딸린 자리는 테이블 중심 · 아니면 ry
export function seatYaw(seat, ry, table = null) {
  return table ? Math.atan2(table[0] - seat[0], table[1] - seat[1]) : ry;
}

// 일어설 후보 순서: 앉기 전 자리 → 바깥 (front 를 주면 그 자리) → 왼쪽 → 오른쪽 (바깥을 보고 섰을 때)
//  넷 다 막히면 (분수 가장자리 바깥 화분 · 옆은 분수 같은 곳) 바깥쪽 대각선 둘 → 더 먼 바깥
export function standCandidates({ seat, away, saved = null, front = null, step = STAND_STEP }) {
  const [ax, az] = away, [sx, sz] = seat, out = [], at = (f, l) => [sx + (ax * f + az * l) * step, sz + (az * f - ax * l) * step];
  if (saved) out.push([saved[0], saved[1]]);
  out.push(front ? [front[0], front[1]] : at(1, 0));
  out.push(at(0, 1), at(0, -1));
  out.push(at(Math.SQRT1_2, Math.SQRT1_2), at(Math.SQRT1_2, -Math.SQRT1_2), at(1.5, 0), at(2, 0));
  return out;
}

// 처음으로 빈 후보 · 다 막혔으면 바깥 자리 (테이블 · 벽 안쪽보다는 낫다)
export function pickStandSpot(options, free) {
  const list = standCandidates(options);
  return list.find(([x, z]) => free(x, z)) || list[options.saved ? 1 : 0];
}

// 일어서는 미끄러짐 한 프레임: 위치 [x, z] · 끝났으면 done (부드럽게 출발·도착)
export function slideStep(slide, dt) {
  slide.t = Math.min(STAND_SLIDE, slide.t + dt);
  const k = slide.t / STAND_SLIDE, e = k * k * (3 - 2 * k);
  return { x: slide.x0 + (slide.x1 - slide.x0) * e, z: slide.z0 + (slide.z1 - slide.z0) * e, done: k >= 1 };
}
