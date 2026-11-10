export const learningSkew = (serverNow, receivedAt = Date.now()) => Date.parse(serverNow) - receivedAt;

export function learningRemaining(session, now) {
  if (!session || session.status !== 'STARTED') return 0;
  return Math.max(0, Date.parse(session.completesAt) - now);
}

export function durationLabel(minutes) {
  if (minutes < 60) return `${minutes}분`;
  return `${minutes / 60}시간`;
}

export function remainingLabel(ms) {
  if (ms <= 0) return '완료 확인 중';
  const total = Math.ceil(ms / 1000), h = Math.floor(total / 3600), m = Math.floor(total % 3600 / 60), s = total % 60;
  return h ? `${h}시간 ${m}분` : m ? `${m}분 ${s}초` : `${s}초`;
}

export function nextTitleRemaining(nextTitle) {
  return Number.isFinite(nextTitle?.remainingXp) ? Math.max(0, nextTitle.remainingXp) : null;
}

export function learningAchievement(result) {
  if (!result.claimedXp || !result.titleChanged) return null;
  return { title: result.title, incomeBonusPercent: result.incomeBonusPercent };
}
