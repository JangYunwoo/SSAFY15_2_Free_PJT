export const MARKET_CAMERAS = [
  { id: 'close', label: '따라가기', description: '캐릭터를 따라가며 보기 (드래그로 돌리기 · 휠로 확대)' },
  { id: 'wide', label: '전체', description: '시장 전체를 한눈에 보기' },
  { id: 'adaptive', label: '층별', description: '1층은 가까이, 2층은 시장 전망 보기' },
];

export function marketCameraPose(mode, p, aspect = 1.8) {
  // 세로 화면에서도 전체 구도는 양옆 판매대가 잘리지 않도록 뒤로 물러난다.
  const fit = Math.max(1, 1.6 / Math.max(aspect, 0.35));
  if (mode === 'wide') return { position: [0, 28 * fit, 30 * fit], target: [0, 1, 0] };
  if (mode === 'adaptive' && p.y > 3.8) {
    // 뒤쪽 높은 시점에서 아래 판매장을 바라본다. 뒷벽 위로 시야를 확보한다.
    return { position: [p.x * 0.2, 25 * fit, -26 * fit], target: [0, 0.8, 0] };
  }
  return { position: [p.x, p.y + 9, p.z + 10], target: [p.x, p.y + 0.8, p.z - 1.5] };
}
