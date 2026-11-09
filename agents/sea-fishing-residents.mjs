const DEFAULT_RESIDENTS = 3;
const MAX_RESIDENTS = 6; // DB에 마련된 바다 낚시 전용 자리 수

export function seaFishingResidentCount(config = {}, envValue = undefined) {
  const raw = envValue ?? config.seaFishing?.residents ?? DEFAULT_RESIDENTS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_RESIDENTS;
  return Math.max(0, Math.min(MAX_RESIDENTS, Math.trunc(parsed)));
}

/** 낚시를 좋아하는 에이전트를 먼저, 나머지는 loginId 순으로 골라 재시작해도 같은 인원을 유지한다. */
export function seaFishingResidentLogins(cards, count = DEFAULT_RESIDENTS) {
  const wanted = Math.max(0, Math.trunc(Number(count) || 0));
  return new Set([...(cards ?? [])]
    .filter((card) => typeof card?.loginId === 'string' && card.loginId.length > 0)
    .sort((a, b) => {
      const fishingA = a.likes?.includes('fishing') ? 1 : 0;
      const fishingB = b.likes?.includes('fishing') ? 1 : 0;
      return fishingB - fishingA || a.loginId.localeCompare(b.loginId);
    })
    .slice(0, wanted)
    .map((card) => card.loginId));
}

/** 교대 스케줄보다 상주 역할을 우선하되, 관리자 enabled=false 정지는 runner가 별도로 존중한다. */
export function seaFishingDuty(duty, resident) {
  // 상주 역할은 자동 교대에서만 우선한다. 관리자가 모두 퇴근시키거나
  // 고정 출퇴근 시간 밖이면 다른 에이전트와 똑같이 퇴근한다.
  if (!resident || !duty || duty.mode !== 'auto') return duty;
  return { ...duty, onDuty: true, forced: true, reason: 'sea_fishing_resident' };
}
