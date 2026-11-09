// 관리자 보트 · 수족관 관측 표 (BoatAquariumPanel) — 순수 데이터 · 표 행 만들기
export const BOAT_AQUARIUM_STATS = [
  ['boatsDrawn', '만든 보트'],
  ['boatOwners', '보트를 만든 사람'],
  ['boatsLaunched', '지금 띄운 보트'],
  ['boatsAboard', '지금 보트에 탄 사람'],
  ['aquariumsPlaced', '놓인 수족관'],
  ['aquariumHomes', '수족관이 있는 집'],
  ['fishInAquariums', '수족관 물고기'],
];

export const BOAT_AQUARIUM_ACTION = {
  BOAT_SELECT: '보트 고르기',
  BOAT_LAUNCH: '보트 꺼내기',
  BOAT_BOARD: '탑승',
  BOAT_DISEMBARK: '하선',
  BOAT_RECALL: '회수',
  AQUARIUM_PUT: '물고기 넣기',
  AQUARIUM_TAKE: '물고기 꺼내기',
};

/** 서버 events24h → 표 행 (횟수 많은 순) */
export function eventRows(events = []) {
  return [...events]
    .map((e) => ({ ...e, count: Number(e.count) || 0, actionLabel: BOAT_AQUARIUM_ACTION[e.action] || e.action, outcomeLabel: e.outcome === 'DUPLICATE' ? '중복 요청' : '실패' }))
    .sort((a, b) => b.count - a.count);
}
