// 중랑 장미터널: 중랑천 동쪽 동부간선도로를 따라 약 50칸(실제 5km) · 가운데에서 장미공원 서쪽 출입구로 T자 (src/game/roseTunnelPlan.js 가 자리를 정하고 roseGarden.js 가 그림)
//  narrow: 이 상자 안 동부간선도로(중랑천 양쪽 상·하행)는 편도 1차선(2차선) — roadSource 가 원본 4차선을 줄임
export const ROSE_TUNNEL = Object.freeze({
  road: '동부간선도로',
  narrow: Object.freeze({ x: Object.freeze([74, 100]), z: Object.freeze([-80, -18]) }),
  z: Object.freeze([-80, -23]), // 터널이 도로를 따라 놓이는 구간 (북 → 남)
  gap: 0.55,  // 차도 끝에서 터널 기둥까지 (칸)
  half: 1.0,  // 터널 반폭 (기둥 사이 2칸)
  step: 1.1,  // 아치 간격 (칸)
  clear: 0.5, // 다른 길·부지에서 터널 기둥까지 이만큼은 띄움 (닿으면 그 자리는 비워 길이 지나감)
});
