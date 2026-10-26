// 새 스티커를 붙일 자리: 지금 차종 옆면에 맞는(창 · 바퀴 · 범퍼 · 차체 밖으로 나가지 않는) 첫 자리
//  예전에는 늘 (0.5, 0.6) 에 붙였는데, 낮은 스포츠카에서는 그 자리가 차체 밖으로 반쯤 나가서
//  붙이자마자 "옮기거나 줄여 주세요" 경고가 뜨고 장착이 막혔다. 맞는 자리가 없으면 예전 자리 그대로
export const DEFAULT_SPOT = [0.5, 0.6];
export const SPOTS = [DEFAULT_SPOT, [0.5, 0.55], [0.5, 0.5], [0.45, 0.55], [0.55, 0.55], [0.5, 0.65], [0.4, 0.5], [0.6, 0.5], [0.5, 0.45]];

/** fits(doc) → 그 문서의 스티커가 모두 맞는지 (decalFit(...).ok). 새 스티커 하나만 따로 본다 (이미 안 맞는 스티커가 있어도 자리는 찾음) */
export function placeDecal(doc, decal, fits) {
  for (const [x, y] of SPOTS) {
    const d = { ...decal, x, y };
    if (fits({ ...doc, decals: [d] })) return d;
  }
  return { ...decal, x: DEFAULT_SPOT[0], y: DEFAULT_SPOT[1] };
}
