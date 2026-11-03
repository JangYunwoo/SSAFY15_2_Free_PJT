// ============================================================
//  사진 → 동글서울풍 디자인 후보 보여 주기 (로드맵 10단계) — 화면 없이 도는 계산만
//  worker 후보의 metrics.style: 'toy' · 'racing' · 'future' (디자인) · 'analysis' (사진 색 그대로)
//  metrics.bodyClass / bodyClassGuess / bodyClassConfidence / bodyClassReason: 윤곽 비율로 읽은 차종 후보
// ============================================================
export const DESIGN_STYLES = ['toy', 'racing', 'future'];
export const STYLE_NOTE = { toy: '팔레트 색 · 무광 · 귀여운 스티커', racing: '선명한 색 · 유광 · 레이스 줄무늬', future: '펄 차체 · 네온 · 메탈릭' };
const CLASS_NAME = { OPEN: '오픈카', KEI: '경차', SEDAN: '세단', SUV: 'SUV', SPORTS: '스포츠카' };

/** 디자인 후보 · 사진 색 그대로 후보로 나누기 (순서 유지) */
export function splitCandidates(candidates = []) {
  return {
    designs: candidates.filter((c) => DESIGN_STYLES.includes(c.metrics?.style)),
    analysis: candidates.filter((c) => !DESIGN_STYLES.includes(c.metrics?.style)),
    fallback: !!candidates[0]?.metrics?.designFallback,
  };
}

/** 사진에서 읽은 차종 후보 한 줄 (확신이 낮으면 기본 차종과 이유) */
export function chassisHintText(metrics) {
  if (!metrics?.bodyClass) return '';
  const guess = CLASS_NAME[metrics.bodyClassGuess] ?? metrics.bodyClassGuess;
  const pct = Math.round((metrics.bodyClassConfidence ?? 0) * 100);
  if (metrics.bodyClassReason === 'low-confidence') return `사진 속 차는 ${guess} 같지만 확신이 낮아요 (${pct}%). 기본 차종(오픈카) 기준으로 만들었어요.`;
  if (metrics.bodyClassReason) return '사진에서 차 모양을 읽지 못해 기본 차종(오픈카) 기준으로 만들었어요.';
  return `사진 속 차는 ${CLASS_NAME[metrics.bodyClass]} 같아요 (확신 ${pct}%). 스티커는 그 차종에 맞춰 붙였어요.`;
}
