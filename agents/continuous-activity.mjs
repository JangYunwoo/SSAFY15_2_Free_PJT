// Continuous activity is a login-ID policy, independent of AI mode and nickname.
export function continuousActivityFor(card, config = {}) {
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
