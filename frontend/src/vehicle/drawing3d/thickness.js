// ============================================================
//  부풀린 몸 두께 배율 (꾸미기 모양 탭 − [값] +) · docs/1025todo리스트.md #2
//  - 0.3 ~ 1.5 배, 0.1 씩 한 단계. 저장 문서 thickness (없으면 1 = 예전 저장본 그대로)
//  - 앞뒤(부풀림) 두께는 배율 그대로, 좌우 몸 폭은 절반만큼(widthScale) — 그림이 너무 찌그러지지 않게
//  - 앞 + 옆 두 장은 같은 배율로 폭 · 단면 지수(sectionN: 두꺼울수록 꽉 찬 상자, 얇을수록 뾰족)
//  - 서버 DrawnVehicleRules.MIN_THICKNESS / MAX_THICKNESS 와 같은 범위
// ============================================================
export const THICKNESS = { min: 0.3, max: 1.5, step: 0.1, base: 1 };

const round1 = (v) => Math.round(v * 10) / 10;

/** 저장 · 계산에 쓸 두께: 범위 밖 · 숫자 아님 → 1 */
export function thicknessOf(v) {
  return Number.isFinite(v) && v >= THICKNESS.min - 1e-9 && v <= THICKNESS.max + 1e-9 ? round1(v) : THICKNESS.base;
}

/** 한 단계 위(+1) · 아래(−1). 끝에서는 그대로 */
export function stepThickness(v, dir) {
  return round1(Math.min(THICKNESS.max, Math.max(THICKNESS.min, thicknessOf(v) + Math.sign(dir) * THICKNESS.step)));
}

/** 좌우 몸 폭 배율 (0.65 ~ 1.25) */
export const widthScale = (t) => 1 + (thicknessOf(t) - 1) * 0.5;

/** 앞 + 옆 단면 지수 n 에 두께 배율을 먹임 (1.2 ~ 6) */
export const sectionN = (n, t) => Math.min(6, Math.max(1.2, n * thicknessOf(t)));
