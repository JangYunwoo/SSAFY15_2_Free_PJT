// ============================================================
//  🔐 오래 켜 둬도 로그인이 안 풀리게 (hotfix/keep-session)
//  섬 통신은 웹소켓이라 서버 로그인 세션의 "마지막 사용 시각"이 늘지 않음 → 로그인한 동안 몇 분마다 keepalive
//  탭이 숨어 있다 돌아오면 (브라우저가 타이머를 늦췄을 수 있어) 바로 한 번 더
// ============================================================
export const KEEPALIVE_MS = 10 * 60 * 1000;

/**
 * active() 가 true 인 동안 every 마다 ping(). 이전 ping 이 끝나기 전엔 겹쳐 부르지 않음. → 끄는 함수
 * ping 실패(네트워크 · 401)는 삼킴: 401 은 api/v1.js 가 로그인 만료 화면을 띄움
 */
export function startKeepAlive({ active, ping, every = KEEPALIVE_MS, now = () => Date.now(), timers = globalThis, doc = globalThis.document }) {
  let last = now(), busy = false;
  const beat = async (force = false) => {
    if (busy || !active()) return;
    if (!force && now() - last < every) return;
    busy = true; last = now();
    try { await ping(); } catch { /* 다음 차례에 다시 */ } finally { busy = false; }
  };
  const id = timers.setInterval(() => { void beat(); }, Math.min(every, 60_000));
  const onVisible = () => { if (doc?.visibilityState === 'visible' && now() - last > every / 2) void beat(true); };
  doc?.addEventListener?.('visibilitychange', onVisible);
  return () => { timers.clearInterval(id); doc?.removeEventListener?.('visibilitychange', onVisible); };
}
