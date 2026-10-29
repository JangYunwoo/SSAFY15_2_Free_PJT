import { findTier, TIERS, type TierId } from './tiers';

/**
 * 레이싱 레벨로 차(클래스) 열기 — shared/racing-tiers.json tiers[].unlockLevel.
 *
 * 서버(RacingXpService.unlocked)가 정본: 레벨 ≥ unlockLevel · 랭크로 오른 티어(peak) · F1 성능 모델 보유(운영자 · 보상)면 열림.
 * 프로필 응답 xp.unlocked 가 있으면 그것을 쓰고, 없으면(예전 서버 · 손님) 레벨로만 판단한다. 출발 때 서버가 다시 막는다.
 */
export interface UnlockXp {
  level?: number;
  /** 서버가 판정한 지금 탈 수 있는 클래스. */
  unlocked?: string[] | null;
}

export interface UnlockContext {
  /** 랭크전 · 랭크방: 내 랭크 티어는 늘 탈 수 있음 (RP 로 오름). */
  rankTier?: TierId | null;
  /** 회원인데 프로필을 아직 못 받음 → 막지 않음 (서버가 확인). */
  unknown?: boolean;
}

export function unlockLevel(tier: TierId): number {
  return Math.max(1, findTier(tier).unlockLevel ?? 1);
}

export function isTierUnlocked(tier: TierId, xp: UnlockXp | null | undefined, ctx: UnlockContext = {}): boolean {
  if (ctx.unknown || ctx.rankTier === tier) return true;
  if (Array.isArray(xp?.unlocked)) return xp!.unlocked!.includes(tier);
  return (xp?.level ?? 1) >= unlockLevel(tier);
}

/** 잠긴 클래스 카드 한 줄. */
export function lockLabel(tier: TierId): string {
  return `🔒 레벨 ${unlockLevel(tier)} 필요`;
}

/** 잠긴 클래스를 골라 두었으면 열린 것 중 가장 높은 클래스로 (없으면 첫 클래스). */
export function fitUnlockedTier(tier: TierId, xp: UnlockXp | null | undefined, ctx: UnlockContext = {}): TierId {
  if (isTierUnlocked(tier, xp, ctx)) return tier;
  const open = TIERS.filter((t) => isTierUnlocked(t.id, xp, ctx));
  return (open[open.length - 1] ?? TIERS[0]).id;
}

/** 다음에 열리는 클래스 (레벨 기준, 다 열렸으면 null). */
export function nextUnlock(xp: UnlockXp | null | undefined): { tier: TierId; name: string; level: number } | null {
  const t = TIERS.find((x) => !isTierUnlocked(x.id, xp));
  return t ? { tier: t.id, name: t.name, level: unlockLevel(t.id) } : null;
}

/** 결과 응답 xp.unlocked (이 판으로 새로 열린 클래스) → 알림 글 (없으면 null). */
export function unlockNotice(tiers: readonly string[] | null | undefined): string | null {
  const names = (tiers ?? []).filter((t) => TIERS.some((x) => x.id === t)).map((t) => findTier(t).name);
  return names.length ? `🔓 새 차 해금: ${names.join(' · ')}` : null;
}
