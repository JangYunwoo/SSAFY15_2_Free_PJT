/**
 * 레이싱 기능 플래그 (새 UX 를 예전 UX 로 되돌리는 스위치).
 *
 * unifiedFlow — 혼자 · 멀티 공통 흐름(모드 → 클래스 → 차 → 내 디자인 → 맵). 기본 켬.
 *   빌드에서 끄기: VITE_RACING_UNIFIED_FLOW=0 · 이 브라우저만: localStorage 'seoulisland.racing.flow' = 'legacy' | 'unified'
 *   · 주소 ?racingFlow=legacy | unified (localStorage 보다 먼저).
 */
export type RacingFlow = 'unified' | 'legacy';

export function racingFlow(env: Record<string, string | undefined> = import.meta.env ?? {}, search = globalThis.location?.search ?? '', stored = readStored()): RacingFlow {
  const url = new URLSearchParams(search).get('racingFlow');
  if (url === 'legacy' || url === 'unified') return url;
  if (stored === 'legacy' || stored === 'unified') return stored;
  return env.VITE_RACING_UNIFIED_FLOW === '0' ? 'legacy' : 'unified';
}

function readStored(): string | null {
  try {
    return globalThis.localStorage?.getItem('seoulisland.racing.flow') ?? null;
  } catch {
    return null;
  }
}
