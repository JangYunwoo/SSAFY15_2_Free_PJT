// 서버가 고른 현재 교대 명단을 실행기 제한 안에 맞춘다.
// activeLogins 가 없는 예 서버에서는 예전처럼 카드 앞쪽부터 실행한다.
export function runnerRoster(cards, activeLogins, maxAgents, only = []) {
  const limit = Math.max(1, Number(maxAgents) || 1);
  const allowed = new Set(Array.isArray(only) ? only : []);
  const candidates = cards.filter((card) => !allowed.size || allowed.has(card.loginId));
  if (!Array.isArray(activeLogins)) return candidates.slice(0, limit);
  const byLogin = new Map(candidates.map((card) => [card.loginId, card]));
  const seen = new Set();
  const selected = activeLogins.filter((id) => {
    if (typeof id !== 'string' || seen.has(id)) return false;
    seen.add(id);
    return true;
  }).map((id) => byLogin.get(id)).filter(Boolean).slice(0, limit);
  // 모두 퇴근이어도 한 계정은 서버 명단을 계속 읽어야 다음 출근 명령을 받을 수 있다.
  return selected.length ? selected : candidates.slice(0, 1);
}

export function rosterPlan({ cards, activeLogins, runningLogins, maxAgents, only = [] }) {
  const desired = runnerRoster(cards, activeLogins, maxAgents, only);
  const wanted = new Set(desired.map((card) => card.loginId));
  const running = new Set(runningLogins);
  return {
    desired,
    start: desired.filter((card) => !running.has(card.loginId)),
    stop: [...running].filter((loginId) => !wanted.has(loginId)),
  };
}

// 실행 중인 행동은 끝내고 교대시키되, 이미 연결이 끝난 에이전트는 즉시 자리를 비운다.
export function applyRosterStops({ desired, stop }, byLogin, stopCard) {
  for (const card of desired) {
    const agent = byLogin.get(card.loginId);
    if (agent && !agent.stopped) agent.retiring = false;
  }
  for (const loginId of stop) {
    const agent = byLogin.get(loginId);
    if (!agent) continue;
    if (agent.stopped || !agent.online) stopCard(loginId);
    else agent.retire();
  }
}

export function singleFlight(fn) {
  let running = false;
  return async (...args) => {
    if (running) return false;
    running = true;
    try {
      await fn(...args);
      return true;
    } finally {
      running = false;
    }
  };
}

export async function loginForDuty(agent) {
  if (await agent.loggedIn()) return agent.onDuty !== false;
  await agent.login();
  const checked = await agent.checkDuty().catch(() => false);
  if (checked !== true) agent.onDuty = false;
  return agent.onDuty !== false;
}
