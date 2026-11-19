// Continuous activity: 출근한 주민은 쉬지 않는다 (자리 비움 💤 · 집에 가서 쉬기 · 개인 출퇴근 없음).
// 2026-11-19: config.continuousActivityAll=true 면 모든 주민 (교대 퇴근 · 관리자 퇴근 · 일시정지는 그대로).
// false 로 되돌리면 예전처럼 continuousActivityLogins 에 적힌 로그인 ID 만.
export function continuousActivityFor(card, config = {}) {
  if (config.continuousActivityAll === true) return true;
  return typeof card?.loginId === 'string'
    && Array.isArray(config.continuousActivityLogins)
    && config.continuousActivityLogins.includes(card.loginId);
}

export function continuousActivityAllowed(enabled, duty, paused = false) {
  return enabled === true && duty?.onDuty === true && !paused;
}

// Return a transition flag so the caller sends away:false only once.
export function clearAutomaticAway(agent, now) {
  const changed = agent.away === true;
  agent.away = false;
  agent.awayUntil = 0;
  agent.nextAwayAt = now;
  return changed;
}
