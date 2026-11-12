// 중랑 장미터널: 중랑천 동쪽 동부간선도로를 따라 · 장미공원 서쪽 출입구를 가운데로 좌우 대칭 · 가운데에서 출입구로 T자 (src/game/roseTunnelPlan.js 가 자리를 정하고 roseGarden.js 가 그림)
//  narrow: 이 상자 안 동부간선도로(중랑천 양쪽 상·하행)는 편도 1차선(2차선) — roadSource 가 원본 4차선을 줄임
//  walk: 공원 밖 둘레 돌길 (네 출입구를 잇고 T자 가지와 만남) — 부지 가운데에서 ring 칸 · 반폭 half
export const ROSE_TUNNEL = Object.freeze({
  road: '동부간선도로',
  narrow: Object.freeze({ x: Object.freeze([74, 100]), z: Object.freeze([-80, -18]) }),
  z: Object.freeze([-80, -20]), // 터널을 찾는 구간 (북 → 남) · 실제 길이는 출입구에서 양쪽으로 같은 수만큼 (다른 길·부지에 닿기 전까지)
  gap: 1.2,   // 차도 끝에서 터널 기둥까지 · 잎·장미가 연석에 겹쳐 보이지 않게 잔디 여유 확보 (칸)
  half: 1.0,  // 터널 반폭 (기둥 사이 2칸)
  step: 0.8,  // 아치 간격 (칸)
  maxPairs: 24, // 출입구 양쪽 아치 쌍 수 상한 (건물 출입구 차도가 없어져 막아 주던 길이 사라져도 터널 길이는 그대로)
  clear: 0.5, // 다른 길·부지에서 터널 기둥까지 이만큼은 띄움
  walk: Object.freeze({ ring: 9.6, half: 0.6 }),
});
