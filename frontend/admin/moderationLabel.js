// 신고 증거의 "자동 판정" 글자. DB 의 옛 값(LAYA 모델 판정)은 그대로 두고 화면에서만 "자동 신고"로 보인다.
export function moderationLabel(moderation) {
  if (!moderation) return '';
  if (moderation.provider === 'PROFANITY') return '욕설 필터 · 로컬 사전 규칙';
  const p = Number(moderation.probability);
  return Number.isFinite(p) && moderation.probability !== null
    ? `자동 신고 · 옛 판정 점수 ${Math.round(p * 100)}%`
    : '자동 신고 · 규칙 판정';
}
