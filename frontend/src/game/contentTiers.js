// 콘텐츠 등급 (메인스토리.MD "콘텐츠 등급과 메인 스토리 해금 설계")
//  C급: 1차 메인(1~2단계) 완료 후 · B급: 2차 메인(3~4단계) 완료 후 · A급: 3차 메인(5~6단계) 완료 후
//  서버 backend/.../story/ContentTiers.java · game/GameCatalog.java 의 표와 같아야 한다.
//  잠금 판정은 서버 스냅샷(contentTiers · missionContent · contentTierGates)이 기준이고, 이 표는 코드 → 등급만 정한다.

export const TIER_ACT = { C: 1, B: 2, A: 3 };

const C_GAMES = ['fruit', 'fish', 'chicken', 'bug', 'locks', 'catchball', 'feed', 'karaoke', 'guide', 'parade', 'flight', 'fashion', 'claw', 'homerun', 'conductor', 'kpop', 'factory', 'garden', 'stairs'];
const B_GAMES = ['soccer', 'soccermulti', 'duckboat', 'duckboatmulti', 'kart'];
const A_GAMES = ['survival', 'survivalcoop', 'battleroyale'];

export const CONTENT_TIERS = Object.freeze({
  ...Object.fromEntries(C_GAMES.map((id) => [id, 'C'])),
  ...Object.fromEntries(B_GAMES.map((id) => [id, 'B'])),
  ...Object.fromEntries(A_GAMES.map((id) => [id, 'A'])),
  FISHING: 'C',
  FARMING: 'B',
  CASINO: 'B',
  RACING: 'A',
  COOP_BUILD: 'A',
});

/** 코드(게임 id · 콘텐츠 코드)의 등급. 등급 없는 스토리 축 콘텐츠는 null */
export function tierOf(code) { return CONTENT_TIERS[code] || null; }

/** "1차 메인 완료 후 C급 해금" */
export function tierLockMessage(tier) { return `${TIER_ACT[tier]}차 메인 완료 후 ${tier}급 해금`; }

/** 스냅샷 기준으로 이 등급이 열렸는가. 참가 전 · 등급 정보가 없는 옛 서버는 열림. */
export function tierUnlocked(snapshot, tier) {
  if (!snapshot?.enrolled) return true;
  const status = snapshot.contentTiers?.[tier];
  return !status || status.unlocked !== false;
}

/**
 * 잠겨 있으면 보여 줄 문구, 들어갈 수 있으면 null.
 * 게이트가 꺼져 있으면(contentTierGates=false) 예전처럼 막지 않는다. 지금 임무가 요구하는 콘텐츠(missionContent)는 예외.
 */
export function tierLock(snapshot, code) {
  const tier = tierOf(code);
  if (!tier || !snapshot?.contentTierGates || tierUnlocked(snapshot, tier)) return null;
  if (snapshot.missionContent?.includes(code)) return null;
  return snapshot.contentTiers?.[tier]?.lockMessage || tierLockMessage(tier);
}
