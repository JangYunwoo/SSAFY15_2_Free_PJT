// 서버 ContentTiers.java와 같은 C/B/A 분류를 유지한다. 잠금 판단은 서버 스냅샷이 기준이다.
export const TIER_ACT = { C: 0, B: 5, A: 6 };

const C_GAMES = ['fruit', 'fish', 'chicken', 'bug', 'locks', 'catchball', 'feed', 'karaoke', 'guide', 'parade', 'flight', 'fashion', 'claw', 'homerun', 'conductor', 'kpop', 'factory', 'garden', 'stairs'];
const B_GAMES = ['soccer', 'soccermulti', 'duckboat', 'duckboatmulti', 'kart'];
const A_GAMES = ['survival', 'survivalcoop', 'battleroyale', 'construction'];

export const CONTENT_TIERS = Object.freeze({
  ...Object.fromEntries(C_GAMES.map((id) => [id, 'C'])),
  ...Object.fromEntries(B_GAMES.map((id) => [id, 'B'])),
  ...Object.fromEntries(A_GAMES.map((id) => [id, 'A'])),
  FISHING: 'C', FARMING: 'B', CASINO: 'B', RACING: 'A', COOP_BUILD: 'A',
});

// 잠긴 콘텐츠가 어느 이야기와 주민에게 이어지는지 한곳에서 관리한다.
const guide = (chapter, resident, reason, guideKind = 'minigame') => ({ chapter, resident, reason, guideKind });
export const CONTENT_GUIDES = Object.freeze({
  soccer: guide(5, '레미', '팀 스포츠를 배우면 열려요.'),
  soccermulti: guide(5, '레미', '팀 스포츠를 배우면 열려요.'),
  duckboat: guide(5, '레미', '팀 스포츠를 배우면 열려요.'),
  duckboatmulti: guide(5, '레미', '팀 스포츠를 배우면 열려요.'),
  kart: guide(5, '레미', '새로운 놀이를 배우면 열려요.'),
  FARMING: guide(5, '레미', '서울 생활의 다음 장을 배우면 열려요.', 'farming'),
  CASINO: guide(5, '레미', '서울 생활의 다음 장을 배우면 열려요.', 'casino'),
  survival: guide(6, '김싸피', '마지막 이야기를 마치면 열려요.'),
  survivalcoop: guide(6, '김싸피', '마지막 이야기를 마치면 열려요.'),
  battleroyale: guide(6, '김싸피', '마지막 이야기를 마치면 열려요.'),
  RACING: guide(6, '김싸피', '마지막 이야기를 마치면 열려요.', 'car_dealer'),
  COOP_BUILD: guide(6, '김싸피', '마지막 이야기를 마치면 열려요.'),
});

export function tierOf(code) { return CONTENT_TIERS[code] || null; }

export function tierLockMessage(tier, code = null) {
  if (tier === 'C') return null;
  const g = CONTENT_GUIDES[code] || (tier === 'B'
    ? guide(5, '레미', '다음 이야기를 배우면 열려요.')
    : guide(6, '김싸피', '마지막 이야기를 마치면 열려요.'));
  return `${g.chapter}장에서 ${g.resident}에게 ${g.reason}`;
}

export function tierUnlocked(snapshot, tier) {
  if (tier === 'C' || !snapshot?.enrolled) return true;
  const status = snapshot.contentTiers?.[tier];
  return !status || status.unlocked !== false;
}

export function tierLock(snapshot, code) {
  const tier = tierOf(code);
  if (!tier || tier === 'C' || !snapshot?.contentTierGates || tierUnlocked(snapshot, tier)) return null;
  if (snapshot.missionContent?.includes(code)) return null;
  return tierLockMessage(tier, code);
}

export function tasteAccess(snapshot, code) {
  const lock = tierLock(snapshot, code);
  if (!lock) return null;
  const g = CONTENT_GUIDES[code] || {};
  const supported = snapshot?.tasteContent?.includes(code) === true;
  const tasted = snapshot?.tastedToday?.includes(code) === true;
  return {
    code, guideKind: g.guideKind || 'minigame', supported, tasted,
    message: tasted
      ? `오늘 맛보기는 끝! ${g.resident || '주민'}에게 배우면 언제든 할 수 있어요.`
      : supported
        ? `${lock} 오늘은 맛보기 한 판 할 수 있어요! (보상 · 랭킹 없음)`
        : lock,
    resultMessage: `재밌었어요? ${g.chapter || '다음'}장에서 ${g.resident || '주민'}을 만나면 냥도 벌 수 있어요`,
  };
}
