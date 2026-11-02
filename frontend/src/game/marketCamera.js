export const MARKET_CAMERAS = [
  { id: 'close', label: '따라가기', description: '캐릭터를 따라가며 보기 (드래그로 돌리기 · 휠로 확대)' },
  { id: 'wide', label: '전체', description: '시장 전체를 한눈에 보기' },
];

export function marketCameraPose(mode, p, aspect = 1.8) {
  // 한 층 작은 홀 (22 × 18m) 전체를 입구 쪽 위에서 담는다. 세로 화면은 더 멀리.
  const fit = Math.max(1, 1.6 / Math.max(aspect, 0.35));
  if (mode === 'wide') return { position: [0, 21 * fit, 22 * fit], target: [0, 0.5, -0.6] };
  return { position: [p.x, p.y + 9, p.z + 10], target: [p.x, p.y + 0.8, p.z - 1.5] };
}
