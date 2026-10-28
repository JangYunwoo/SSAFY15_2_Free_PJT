// 농부의마켓 정사각형 광장 배치 (부지 기준 좌표, 배율 1.5 전 단위 · 북 = -z)
//  23×23 부지 (landmarkSites size [11.5, 11.5] · 가운데 섬 좌표 (62.5, -26.5)) = 모델 ±7.67 · 서쪽 면 가운데 입구(옮긴 내부순환로 쪽)
//  노점은 북 · 동 · 남 세 면 테두리를 따라 안쪽을 봄 (rot: 노점 앞이 +z 에서 몇 도 돌았는지) · 가운데는 분수 · 둘레 꽃 화단 · 한 바퀴 산책로
export const GYEONGDONG_MARKET_PLAN = Object.freeze({
  half: 7.67,
  bounds: Object.freeze({ x0: -7.67, x1: 7.67, z0: -7.67, z1: 7.67 }),
  fence: 7.38,
  entrance: Object.freeze({ x: -7.38, gate: 1.25 }), // 서쪽 면 · 문기둥 z ±gate
  // 과일 심부름 청과상 보리: 서버 좌표(54.475, -19.575)를 그대로 두고 청과 노점을 그 뒤(남서)에 둠
  fruitSeller: Object.freeze([(54.475 - 62.5) / 1.5, (-19.575 + 26.5) / 1.5]),
  stalls: Object.freeze([
    // 북쪽 면 셋: 고른 간격 (약재 노점 자리를 빼고 다시 맞춤) · 사이에 전구줄 기둥
    { id: 'flower', name: '꽃', x: -4.6, z: -6.85, rot: 0, awning: ['#8a6bc7', '#fff8ef'] },
    { id: 'vegetable', name: '채소', x: 0, z: -6.85, rot: 0, awning: ['#4eaa66', '#f7fff4'] },
    { id: 'dry', name: '건어물', x: 4.6, z: -6.85, rot: 0, awning: ['#5aa8d6', '#f5fbff'] },
    { id: 'ricecake', name: '떡', x: 6.85, z: -4.4, rot: -Math.PI / 2, awning: ['#d95b68', '#fff3ef'] },
    { id: 'fruit', name: '청과', x: -5.35, z: 6.85, rot: Math.PI, awning: ['#ed8a3d', '#fff1d6'] },
    { id: 'sundry', name: '잡화', x: -1.6, z: 6.85, rot: Math.PI, awning: ['#d4a137', '#fff7df'] },
  ]),
  // 입구 맞은편(동쪽 면) 안쪽: 자판기 둘 · 쓰레기통
  vending: Object.freeze([[6.9, -0.75, '#477eb8', '음료'], [6.9, 0.75, '#d36d49', '과자']]),
  trash: Object.freeze([6.95, 1.75]),
  // 남동 모서리 먹거리 구역: 남쪽 면 가판대 둘 + 파라솔 테이블 셋
  food: Object.freeze({
    carts: Object.freeze([['호떡', 2.35, '#d77438'], ['어묵', 5.05, '#4a91b8']]),
    tables: Object.freeze([[2.6, 4.85, '#e07b45'], [4.9, 4.95, '#5aa0c9'], [6.05, 3.2, '#e3b442']]),
  }),
  // 정중앙 흰 돌 분수 (수반 바깥 반지름 · 가장자리 높이)
  fountain: Object.freeze({ r: 1.73, rim: 0.34 }),
  // 테두리 전구줄 · 오방색 깃발 기둥 (노점 사이 · 모서리)
  poles: Object.freeze([
    [-7.15, -7.15], [-2.3, -7.15], [2.3, -7.15], [7.15, -7.15],
    [7.15, -2.6], [7.15, 2.6], [7.15, 7.15],
    [3.7, 7.15], [0, 7.15], [-3.14, 7.15], [-7.15, 7.15],
    [-7.15, 3.4], [-7.15, -3.4],
  ]),
  // 분수를 둘러싼 링 꽃 화단 (gyeongdongFlowerbed): 안쪽은 분수 받침돌(반지름 1.97)에 붙고 바깥은 낮은 돌 경계석
  //  네 구역 사이 십자 통로는 서쪽 입구 · 북 · 동 · 남 노점 쪽 · path = 통로 반폭 (폭 1.2 = 섬 1.8, 두 사람이 나란히)
  //  curb · grass = 경계석 · 잔디 테두리 폭 · lampR = 구역마다 바깥 대각선 가로등
  flowerbed: Object.freeze({ rIn: 1.97, rOut: 3.35, path: 0.6, curb: 0.12, grass: 0.1, lampR: 3.5 }),
  features: Object.freeze({ merchants: 6, foodCarts: 2, tables: 3, tableSeats: 9, vendingMachines: 2, stringBulbs: 78, flagColors: 5, fountainSeats: 8 }),
  // 화단 둘레를 한 바퀴 도는 산책로: 화단 바깥에서 이 반지름까지는 화단 가로등 말고 아무것도 두지 않음 (과일 심부름 과일 자리)
  clearRing: 4.0,
});
