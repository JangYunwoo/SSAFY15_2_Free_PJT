import { LINE2, STATIONS } from './subwayStations.js';

// ============================================================
//  지하철 2호선 (주요 역만): 승강장에서 E → 역 고르기 → 초록 순환열차를 타고 이동
//  STATIONS 순서는 실제 2호선 순환 방향(시청 → 왕십리 → 잠실 → 강남 → 신도림 → 홍대입구 → 시청)
//  역 자리는 교통 계획(map.transport.stationAnchors)이 선로와 함께 정함 → 승강장은 railway.js 가 세움
// ============================================================
export { LINE2, STATIONS };

export function buildSubway(world) {
  const plan = world.map.transport;
  world.stations = STATIONS.map((st) => {
    const a = plan.stationAnchors.find((s) => s.id === st.id);
    if (!a) throw new Error(`${st.name}역이 교통 계획에 없음`);
    // x, z = 승강장 가운데 · exit = 내리면 서는 곳(선로 반대쪽, 도로가 닿는 출구)
    return { ...st, x: a.platformX, z: a.platformZ, h: a.platformH || 0, exit: [a.exitX, a.exitZ], side: a.side, sample: a.sample };
  });
}
