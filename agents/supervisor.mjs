// 대규모 실행 (로드맵 10단계): 에이전트 하나를 따로 돌린다.
// 예외로 끝나면 그 에이전트만 다시 시작하고, 1시간에 limit 번 넘게 죽으면 cooldown 동안 쉰다.
// 한 에이전트의 문제가 다른 에이전트 · 실행기 전체를 멈추지 않는다 (상태 격리).

const HOUR_MS = 60 * 60_000;

export async function supervise(agent, delay = 0, {
  wait = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(), log = () => {},
  limit = 5, cooldownMs = 30 * 60_000, retryMs = 5000,
} = {}) {
  await wait(delay);
  const crashes = [];
  const who = agent.who ?? agent.card?.nickname ?? '?';
  while (!agent.stopped) {
    try {
      await agent.run();
      return 'stopped';
    } catch (e) {
      const t = now();
      crashes.push(t);
      while (crashes.length && t - crashes[0] > HOUR_MS) crashes.shift();
      log(who, `실행 중단: ${e.message} (최근 1시간 ${crashes.length}번)`);
      if (crashes.length >= limit) {
        log(who, `계속 죽어서 ${Math.round(cooldownMs / 60_000)}분 쉼 (다른 에이전트는 그대로)`);
        await wait(cooldownMs);
        crashes.length = 0;
      } else {
        await wait(retryMs);
      }
    }
  }
  return 'stopped';
}
