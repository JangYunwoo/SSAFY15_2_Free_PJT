// ============================================================
//  이동 수단 고르기: 걷기 · 연습차(노란 경차) · 지하철(2호선)
//
//  유저처럼: 가까우면 걷고, 멀면 차를 타고, 아주 멀고 역이 양쪽에 가까우면 지하철을 탄다.
//  - 차: 면허 연습차 (서버 { t:rental, on }) — 사지 않아도 누구나 탈 수 있는 기본 차. 속도는 차 물리 기본값과 같다
//  - 지하철: 역 출구까지 걸어가 승강장에서 잠깐 기다렸다가 내릴 역 출구로 옮겨 간다 (서버 { t:warp, why:'subway' },
//    브라우저의 역 이동과 같은 알림). 역 자리는 agents/data/tramstops.json (tools/bake-tramstops.mjs)
// ============================================================

export const CAR_MIN = 35;        // 이보다 멀면 차를 생각한다 (월드 m)
export const SUBWAY_MIN = 90;     // 이보다 멀면 지하철을 생각한다
export const STATION_NEAR = 40;   // 출발 · 도착 쪽 역이 이 안에 있어야 지하철
export const OWNER_CAR_MIN = 18;  // 내 차가 있으면 이보다 멀면 차
export const OWNER_CAR_CHANCE = 0.95;

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function nearestStation(stations, p) {
  let best = null, bd = Infinity;
  for (const s of stations || []) { const d = dist(s.exit ?? s, p); if (d < bd) { bd = d; best = s; } }
  return best ? { station: best, d: bd } : null;
}

/**
 * 가는 길 계획. 돌려주는 값: { mode: 'walk' } · { mode: 'car' } · { mode: 'subway', from, to }
 * habits: { carChance, subwayChance } (walkHabits). rng: 0~1 난수
 */
export function planTrip(stations, from, to, { rng = Math.random, habits = {}, canDrive = true, ownCar = false } = {}) {
  const d = dist(from, to);
  // 내 차가 있으면 지하철보다 먼저, 조금만 멀어도 거의 늘 내 차 (2026-11-16: 차 있는 에이전트는 차를 많이 탄다)
  if (canDrive && ownCar && d >= OWNER_CAR_MIN && rng() < Math.max(habits.carChance ?? 0.4, OWNER_CAR_CHANCE)) return { mode: 'car' };
  if (d >= SUBWAY_MIN && (stations || []).length >= 2 && rng() < (habits.subwayChance ?? 0.6)) {
    const a = nearestStation(stations, from), b = nearestStation(stations, to);
    if (a && b && a.station.id !== b.station.id && a.d <= STATION_NEAR && b.d <= STATION_NEAR && a.d + b.d < d * 0.7) {
      return { mode: 'subway', from: a.station, to: b.station };
    }
  }
  // 차는 산 차가 있을 때만 (2026-11-12: 연습차를 택시처럼 타고 다니지 않게). 못 산 에이전트는 걷는다
  if (canDrive && d >= CAR_MIN && rng() < (habits.carChance ?? 0.4)) return { mode: 'car' };
  return { mode: 'walk' };
}
