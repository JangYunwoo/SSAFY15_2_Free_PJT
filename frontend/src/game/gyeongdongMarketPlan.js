// 농부의마켓 정사각형 광장 배치 (부지 기준 좌표, 배율 1.5 전 단위 · 북 = -z)
//  16×16 부지 (landmarkSites size [8, 8] · 가운데 섬 좌표 (59, -30)) = 모델 ±5.33 · 서쪽 면 가운데 입구(도봉로 쪽)
//  2026-10-30 2차 지도: 남쪽으로 곧게 편 율곡로가 지나가며 23×23 → 16×16 (북쪽 · 서쪽 변 그대로) · 같은 요소를 칸만 줄여 다시 놓음
//   빠진 것: 먹거리 가판 하나(어묵) · 파라솔 테이블 둘(의자 여섯) · 자판기 하나(과자) · 전구줄 기둥 둘 · 과일나무 몇 그루 (모두 장식 · 노점 여섯은 그대로)
//   분수는 반지름 1.73 → 1.5 (꽃 화단 흙 폭을 남기려고) · 화단 · 산책로 고리도 같이 줄임
//  노점은 북 · 동 · 남 세 면 테두리를 따라 안쪽을 봄 (rot: 노점 앞이 +z 에서 몇 도 돌았는지) · 가운데는 분수 · 둘레 꽃 화단 · 한 바퀴 산책로
export const GYEONGDONG_MARKET_PLAN = Object.freeze({
  half: 5.33,
  bounds: Object.freeze({ x0: -5.33, x1: 5.33, z0: -5.33, z1: 5.33 }),
  fence: 5.04,
  entrance: Object.freeze({ x: -5.04, gate: 1.25 }), // 서쪽 면 · 문기둥 z ±gate
  // 과일 심부름 청과상 보리: 청과 노점 바로 앞 (서버 좌표 (53.6, -24.9) · V20261029200408__move_gyeongdong_market_square.sql)
  fruitSeller: Object.freeze([(53.6 - 59) / 1.5, (-24.9 + 30) / 1.5]),
  stalls: Object.freeze([
    // 북쪽 면 셋: 고른 간격 · 사이에 전구줄 기둥
    { id: 'flower', name: '꽃', x: -3.05, z: -4.51, rot: 0, awning: ['#8a6bc7', '#fff8ef'] },
    { id: 'vegetable', name: '채소', x: 0, z: -4.51, rot: 0, awning: ['#4eaa66', '#f7fff4'] },
    { id: 'dry', name: '건어물', x: 3.05, z: -4.51, rot: 0, awning: ['#5aa8d6', '#f5fbff'] },
    { id: 'ricecake', name: '떡', x: 4.51, z: -2.45, rot: -Math.PI / 2, awning: ['#d95b68', '#fff3ef'] },
    { id: 'fruit', name: '청과', x: -3.6, z: 4.51, rot: Math.PI, awning: ['#ed8a3d', '#fff1d6'] },
    { id: 'sundry', name: '잡화', x: -0.45, z: 4.51, rot: Math.PI, awning: ['#d4a137', '#fff7df'] },
  ]),
  // 입구 맞은편(동쪽 면) 안쪽: 자판기 · 쓰레기통 (떡 노점과 먹거리 사이)
  vending: Object.freeze([[4.56, -0.45, '#477eb8', '음료']]),
  trash: Object.freeze([4.62, 0.45]),
  // 남동 모서리 먹거리 구역: 남쪽 면 가판대 하나 + 파라솔 테이블 하나 (모서리 · 분수 둘레 산책로 밖)
  food: Object.freeze({
    carts: Object.freeze([['호떡', 1.9, '#d77438']]),
    tables: Object.freeze([[3.9, 3.5, '#e07b45']]),
  }),
  // 정중앙 흰 돌 분수 (수반 바깥 반지름 · 가장자리 높이)
  fountain: Object.freeze({ r: 1.5, rim: 0.34 }),
  // 테두리 전구줄 · 오방색 깃발 기둥 (노점 사이 · 모서리 · 서쪽 문 양옆)
  poles: Object.freeze([
    [-4.95, -4.95], [-1.52, -4.95], [1.52, -4.95], [4.95, -4.95],
    [4.95, 0.95], [4.95, 4.95],
    [0.94, 4.95], [-2.0, 4.95], [-4.95, 4.95],
    [-4.95, 2.3], [-4.95, -2.3],
  ]),
  // 분수를 둘러싼 링 꽃 화단 (gyeongdongFlowerbed): 안쪽은 분수 받침돌(반지름 1.74)에 붙고 바깥은 낮은 돌 경계석
  //  네 구역 사이 십자 통로는 서쪽 입구 · 북 · 동 · 남 노점 쪽 · path = 통로 반폭 (폭 1.2 = 섬 1.8, 두 사람이 나란히)
  //  curb · grass = 경계석 · 잔디 테두리 폭 · lampR = 구역마다 바깥 대각선 가로등
  flowerbed: Object.freeze({ rIn: 1.74, rOut: 2.84, path: 0.6, curb: 0.12, grass: 0.1, lampR: 3.0 }),
  features: Object.freeze({ merchants: 6, foodCarts: 1, tables: 1, tableSeats: 3, vendingMachines: 1, stringBulbs: 66, flagColors: 5, fountainSeats: 8 }),
  // 화단 둘레를 한 바퀴 도는 산책로: 화단 바깥에서 이 반지름까지는 화단 가로등 말고 아무것도 두지 않음 (과일 심부름 과일 자리)
  clearRing: 3.35,
});
