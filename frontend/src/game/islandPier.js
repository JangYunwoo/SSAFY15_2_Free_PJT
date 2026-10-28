// 섬 선착장 배치 (순수 계산 — 강원 아일랜드 · 농장섬 · 노들섬이 같이 씀)
//  해안(shore)에서 dir(+1 남쪽 / −1 북쪽) 방향 바다로 3칸 뻗은 데크
export function islandPierLayout({ x, shore, dir }) {
  const deckEnd = shore + 3 * dir;
  return {
    deckEnd,
    rect: { x0: x - 0.85, x1: x + 0.85, z0: Math.min(shore - 0.5 * dir, deckEnd), z1: Math.max(shore - 0.5 * dir, deckEnd) },
    boatAt: [x, deckEnd + 2.0 * dir],
    stand: [x, deckEnd - 0.6 * dir],
    land: [x, shore - dir],
  };
}
